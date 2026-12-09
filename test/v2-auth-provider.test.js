import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { unlinkSync } from 'node:fs'
import { SessionStore } from '../lib/auth/token.js'
import { createGlobalAuthGate } from '../lib/auth/gate.js'
import {
  bindConnectionAuth,
  takeOverConnectionAuth,
  patchHttpServerWithVirtualizer,
} from '../lib/bridge/compat.js'
import {
  ADMISSION_HEADER_NAME,
  generateGatewaySecret,
  setGatewaySecret,
  clearGatewaySecret,
  generateAdmissionSecret,
  setAdmissionSecret,
  clearAdmissionSecret,
} from '../lib/gateway/secret.js'
import { applyDirectoryPickerBrowsePatch } from '../lib/bridge/directory-picker.js'

/**
 * 模拟 DSH 0.2.3-alpha.4+ 新版 HostConnectionService：
 * 仅提供 connection.authentication.register(provider) 与 createPeer()，
 * 不再包含旧版 browserAuth / requestRejection / authorizeIndex / authorizeConnect / trustedHosts。
 */
function createV2Connection() {
  const providers = new Set()
  const peers = []

  return {
    providers,
    peers,
    createPeer(options) {
      const controller = new AbortController()
      const peer = {
        principal: options.principal,
        signal: controller.signal,
        disposed: false,
        dispose() {
          peer.disposed = true
          controller.abort()
        },
      }
      peers.push(peer)
      return peer
    },
    authentication: {
      register(provider) {
        providers.add(provider)
        return () => {
          providers.delete(provider)
        }
      },
      authenticate(request) {
        for (const p of providers) {
          const peer = p.authenticate(request)
          if (peer && !peer.signal.aborted) return { peer }
        }
        return { rejection: 401 }
      },
    },
  }
}

function createMockServer() {
  const server = new EventEmitter()
  server.listeners = EventEmitter.prototype.listeners.bind(server)
  server.removeAllListeners = EventEmitter.prototype.removeAllListeners.bind(server)
  return server
}

test('DSH 0.2.3-alpha.4+ 新版 connection.authentication 适配测试', async (t) => {
  const tmpFiles = []
  const createStore = (opts = {}) => {
    const file = `${tmpdir()}/dsh-v2-auth-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
    tmpFiles.push(file)
    return new SessionStore({ devicesFile: file, allowLan: false, allowTailscale: false, ...opts })
  }

  t.after(() => {
    for (const f of tmpFiles) {
      try { unlinkSync(f) } catch {}
    }
    clearGatewaySecret()
    clearAdmissionSecret()
  })

  await t.test('新版 connection 自动注册 AuthenticationProvider，兼容 Fetch Headers（无 socket）', () => {
    const store = createStore()
    const conn = createV2Connection()
    const fakeServer = {}
    const admissionSecret = generateAdmissionSecret()
    setAdmissionSecret(fakeServer, admissionSecret)

    takeOverConnectionAuth(conn, store, { server: fakeServer })
    assert.equal(conn.__dsh_rm_auth_takeover__, true)
    assert.equal(conn.__dsh_rm_auth_mode__, 'provider')
    assert.equal(conn.providers.size, 1)
    assert.equal(conn.peers.length, 1)
    assert.equal(conn.peers[0].principal.kind, 'owner')

    // 1. Fetch Headers 携带合法内部放行凭证 → 授予 owner Peer（模拟 remote-connection.readRoot）
    const admittedHeaders = new Headers({ [ADMISSION_HEADER_NAME]: admissionSecret })
    const res1 = conn.authentication.authenticate({ headers: admittedHeaders, method: 'GET', url: 'http://127.0.0.1:3080/' })
    assert.equal(res1.peer, conn.peers[0])

    // 2. Fetch Headers 携带伪造凭证 → 拒绝 401
    const forgedHeaders = new Headers({ [ADMISSION_HEADER_NAME]: 'forged-secret' })
    const res2 = conn.authentication.authenticate({ headers: forgedHeaders, method: 'GET', url: 'http://127.0.0.1:3080/' })
    assert.equal(res2.rejection, 401)

    // 3. Fetch Headers 携带本插件有效会话 Cookie（无内部头）→ 授予 owner Peer
    const { code } = store.generateShortCode()
    const verifyRes = store.verify(code, 'iPhone Safari', '192.168.1.50')
    assert.equal(verifyRes.success, true)
    const cookieHeaders = new Headers({ cookie: `dsh_mobile_token=${verifyRes.token}` })
    const res3 = conn.authentication.authenticate({ headers: cookieHeaders, method: 'GET', url: 'http://127.0.0.1:3080/' })
    assert.equal(res3.peer, conn.peers[0])

    // 4. 未认证请求 → 拒绝 401
    const res4 = conn.authentication.authenticate({ headers: new Headers(), method: 'GET', url: 'http://127.0.0.1:3080/' })
    assert.equal(res4.rejection, 401)

    // 清理后 provider 注销且 peer dispose
    conn.__dsh_rm_auth_dispose__()
    assert.equal(conn.providers.size, 0)
    assert.equal(conn.peers[0].disposed, true)
    assert.equal(conn.__dsh_rm_auth_takeover__, undefined)
  })

  await t.test('底座入口剥离外部伪造凭证，区分网关 public 路径与已认证请求，并覆盖 WS Upgrade', () => {
    const store = createStore({ trustedHosts: ['192.168.1.10'] })
    const gate = createGlobalAuthGate(store)
    const server = createMockServer()
    const conn = createV2Connection()

    const gwSecret = generateGatewaySecret()
    const admissionSecret = generateAdmissionSecret()
    setGatewaySecret(server, gwSecret)
    setAdmissionSecret(server, admissionSecret)

    let lastForwardedReq = null
    server.on('request', (req, res) => {
      lastForwardedReq = req
      res.end('ok')
    })

    patchHttpServerWithVirtualizer(server, gate, store)
    takeOverConnectionAuth(conn, store, { server })

    const createRes = () => ({
      headersSent: false,
      writeHead() {},
      end() {},
      getHeader() { return '' },
      removeHeader() {},
    })

    // 场景 A：外部未认证客户端访问 /auth 并伪造 x-dsh-rm-admitted → 剥离伪造头，不授予 owner Peer
    lastForwardedReq = null
    server.emit('request', {
      method: 'GET',
      url: '/auth',
      headers: {
        host: '192.168.1.10:3080',
        [ADMISSION_HEADER_NAME]: admissionSecret,
      },
      socket: { remoteAddress: '192.168.1.99' },
    }, createRes())
    assert.ok(lastForwardedReq)
    assert.equal(lastForwardedReq.headers[ADMISSION_HEADER_NAME], undefined)
    assert.equal(conn.authentication.authenticate({ headers: lastForwardedReq.headers }).rejection, 401)

    // 场景 B：受信网关转发未登录的 public 请求（无 admissionSecret）→ 不授予 owner Peer
    lastForwardedReq = null
    server.emit('request', {
      method: 'GET',
      url: '/auth',
      headers: {
        host: '127.0.0.1:3080',
        'x-dsh-gateway-secret': gwSecret,
        'x-dsh-real-ip': '192.168.1.99',
      },
      socket: { remoteAddress: '127.0.0.1' },
    }, createRes())
    assert.ok(lastForwardedReq)
    assert.equal(lastForwardedReq.headers[ADMISSION_HEADER_NAME], undefined)
    assert.equal(conn.authentication.authenticate({ headers: lastForwardedReq.headers }).rejection, 401)

    // 场景 C：受信网关转发已认证请求（同时带 gatewaySecret 与 admissionSecret）→ 保留放行凭证，授予 owner Peer
    lastForwardedReq = null
    server.emit('request', {
      method: 'GET',
      url: '/',
      headers: {
        host: '127.0.0.1:3080',
        'x-dsh-gateway-secret': gwSecret,
        [ADMISSION_HEADER_NAME]: admissionSecret,
        'x-dsh-real-ip': '192.168.1.88',
      },
      socket: { remoteAddress: '127.0.0.1' },
    }, createRes())
    assert.ok(lastForwardedReq)
    assert.equal(lastForwardedReq.headers[ADMISSION_HEADER_NAME], admissionSecret)
    assert.equal(conn.authentication.authenticate({ headers: lastForwardedReq.headers }).peer, conn.peers[0])

    // 场景 D：本机回环直连 3080 → 门禁 loopback 注入放行凭证，授予 owner Peer
    lastForwardedReq = null
    server.emit('request', {
      method: 'GET',
      url: '/',
      headers: { host: '127.0.0.1:3080' },
      socket: { remoteAddress: '127.0.0.1' },
    }, createRes())
    assert.ok(lastForwardedReq)
    assert.equal(lastForwardedReq.headers[ADMISSION_HEADER_NAME], admissionSecret)
    assert.equal(conn.authentication.authenticate({ headers: lastForwardedReq.headers }).peer, conn.peers[0])

    // 场景 E：WS Upgrade — 外部伪造头被剥离且拒绝；受信网关合法升级放行
    const forgedUpgradeReq = {
      method: 'GET',
      url: '/api/remote.mux',
      headers: {
        upgrade: 'websocket',
        host: '192.168.1.10:3080',
        [ADMISSION_HEADER_NAME]: admissionSecret,
      },
      socket: { remoteAddress: '192.168.1.99' },
    }
    server.emit('upgrade', forgedUpgradeReq)
    assert.equal(forgedUpgradeReq.headers[ADMISSION_HEADER_NAME], undefined)
    assert.equal(conn.authentication.authenticate({ headers: forgedUpgradeReq.headers }).rejection, 401)

    const gwUpgradeReq = {
      method: 'GET',
      url: '/api/remote.mux',
      headers: {
        upgrade: 'websocket',
        host: '127.0.0.1:3080',
        'x-dsh-gateway-secret': gwSecret,
        [ADMISSION_HEADER_NAME]: admissionSecret,
      },
      socket: { remoteAddress: '127.0.0.1' },
    }
    server.emit('upgrade', gwUpgradeReq)
    assert.equal(gwUpgradeReq.headers[ADMISSION_HEADER_NAME], admissionSecret)
    assert.equal(conn.authentication.authenticate({ headers: gwUpgradeReq.headers }).peer, conn.peers[0])

    conn.__dsh_rm_auth_dispose__()
  })

  await t.test('bindConnectionAuth 热重载 dispose 时释放旧 provider 与 Peer，允许重新注册', () => {
    const store = createStore()
    const conn = createV2Connection()
    const ctx = {
      get(name) { return name === 'connection' ? conn : undefined },
      on() { return () => {} },
      inject() { return () => {} },
    }

    const binding1 = bindConnectionAuth(ctx, store)
    assert.equal(binding1.isAttached(), true)
    assert.equal(conn.providers.size, 1)

    binding1.dispose()
    assert.equal(conn.providers.size, 0)
    assert.equal(conn.peers[0].disposed, true)

    // 模拟插件热重载再次绑定同一 connection 实例
    const binding2 = bindConnectionAuth(ctx, store)
    assert.equal(binding2.isAttached(), true)
    assert.equal(conn.providers.size, 1)
    assert.equal(conn.peers.length, 2)
    binding2.dispose()
  })

  await t.test('目录选择器补丁支持 skipUiBrowse，避免与 DSH 0.2.3+ 内置 ui-directory-picker-browse 重复', () => {
    const { content, changed } = applyDirectoryPickerBrowsePatch('', { skipUiBrowse: true })
    assert.equal(changed, true)
    assert.ok(content.includes('id: directory-picker'))
    assert.ok(content.includes('disabled: true'))
    assert.ok(content.includes('id: directory-picker-browse'))
    assert.ok(!content.includes('ui-directory-picker-browse'))

    // 幂等再次应用不重复写入
    const second = applyDirectoryPickerBrowsePatch(content, { skipUiBrowse: true })
    assert.equal(second.changed, false)
  })
})
