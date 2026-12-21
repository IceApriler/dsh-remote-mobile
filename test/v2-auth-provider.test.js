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
  mountIndexInjections,
  detectNativeResponsiveUi,
} from '../lib/bridge/compat.js'
import { StyleSnippetStore } from '../lib/styles/style-snippets.js'
import { detectServerMode } from '../lib/gateway/detector.js'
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

    // 3. Fetch Headers 携带本插件有效会话 Cookie（无内部头）→ 授予该设备专属 owner Peer
    const { code } = store.generateShortCode()
    const verifyRes = store.verify(code, 'iPhone Safari', '192.168.1.50')
    assert.equal(verifyRes.success, true)
    const cookieHeaders = new Headers({ cookie: `dsh_mobile_token=${verifyRes.token}` })
    const res3 = conn.authentication.authenticate({ headers: cookieHeaders, method: 'GET', url: 'http://127.0.0.1:3080/' })
    assert.ok(res3.peer)
    assert.equal(res3.peer.principal.kind, 'owner')
    assert.notEqual(res3.peer, conn.peers[0]) // 设备拥有独立于 loopback 的专属 Peer

    // 4. 未认证请求 → 拒绝 401
    const res4 = conn.authentication.authenticate({ headers: new Headers(), method: 'GET', url: 'http://127.0.0.1:3080/' })
    assert.equal(res4.rejection, 401)

    // 清理后 provider 注销且所有 peer dispose
    conn.__dsh_rm_auth_dispose__()
    assert.equal(conn.providers.size, 0)
    assert.equal(conn.peers[0].disposed, true)
    assert.equal(res3.peer.disposed, true)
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
    const lanBypassAdmission = conn.authentication.authenticate({ headers: lastForwardedReq.headers })
    assert.ok(lanBypassAdmission.peer)
    assert.equal(lanBypassAdmission.peer.principal.kind, 'owner')
    assert.notEqual(lanBypassAdmission.peer, conn.peers[0]) // LAN 免密使用独立网段 Peer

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

  await t.test('按设备独立 Peer：单设备注销与关闭免密直连时立即 dispose 对应 Peer，不波及本机及其他设备', () => {
    const store = createStore({ allowTailscale: true, allowLan: true })
    const conn = createV2Connection()
    const fakeServer = {}
    const admissionSecret = generateAdmissionSecret()
    setAdmissionSecret(fakeServer, admissionSecret)

    takeOverConnectionAuth(conn, store, { server: fakeServer })
    const loopbackPeer = conn.peers[0]

    // 1. 两台手机分别认证，各自获得独立 Peer
    const code1 = store.generateShortCode().code
    const dev1 = store.verify(code1, 'iPhone 15', '192.168.1.101')
    const code2 = store.generateShortCode().code
    const dev2 = store.verify(code2, 'Android Pixel', '192.168.1.102')

    const peer1 = conn.authentication.authenticate({
      headers: new Headers({ cookie: `dsh_mobile_token=${dev1.token}` }),
    }).peer
    const peer2 = conn.authentication.authenticate({
      headers: new Headers({ cookie: `dsh_mobile_token=${dev2.token}` }),
    }).peer
    assert.ok(peer1 && peer2)
    assert.notEqual(peer1, peer2)
    assert.notEqual(peer1, loopbackPeer)

    // 2. 注销手机 1 → 手机 1 的 Peer 立即 dispose（强踢 WS），手机 2 与本机 Peer 保持存活
    store.revokeDevice(dev1.token)
    assert.equal(peer1.disposed, true)
    assert.equal(peer1.signal.aborted, true)
    assert.equal(peer2.disposed, false)
    assert.equal(loopbackPeer.disposed, false)

    // 3. 免密直连：Tailscale 与 LAN 各自获得独立 Peer；关闭 Tailscale 免密仅销毁 Tailscale Peer
    const tsPeer = conn.authentication.authenticate({
      headers: new Headers({
        [ADMISSION_HEADER_NAME]: admissionSecret,
        'x-dsh-real-ip': '100.88.1.2',
      }),
    }).peer
    const lanPeer = conn.authentication.authenticate({
      headers: new Headers({
        [ADMISSION_HEADER_NAME]: admissionSecret,
        'x-dsh-real-ip': '192.168.1.200',
      }),
    }).peer
    assert.ok(tsPeer && lanPeer)
    assert.notEqual(tsPeer, lanPeer)

    store.updateOptions({ allowTailscale: false })
    assert.equal(tsPeer.disposed, true)
    assert.equal(lanPeer.disposed, false)
    assert.equal(loopbackPeer.disposed, false)

    // 4. 一键注销全部设备 → 剩余设备 Peer 全部释放，本机 Peer 保持存活
    store.revokeAllSessions()
    assert.equal(peer2.disposed, true)
    assert.equal(loopbackPeer.disposed, false)

    conn.__dsh_rm_auth_dispose__()
  })

  await t.test('mountIndexInjections：webserver/index-inject 与 tapIndex 协同执行时不产生双重注入', () => {
    const styleStore = new StyleSnippetStore()
    let registeredTap = null
    let indexInjectHandler = null
    const mockCtx = {
      webServer: {
        tapIndex(fn) { registeredTap = fn },
      },
      on(event, handler) {
        if (event === 'webserver/index-inject') indexInjectHandler = handler
      },
    }

    mountIndexInjections(mockCtx, styleStore)
    assert.ok(typeof indexInjectHandler === 'function')
    assert.ok(typeof registeredTap === 'function')

    const table = []
    indexInjectHandler(table)
    assert.ok(table.length >= 6)
    assert.ok(table.every((row) => row.kind === 'html' && row.placement === 'head' && typeof row.html === 'string'))

    // 模拟 DSH renderIndex：先拼装 index-inject 的 head 片段，再运行 tapIndex
    const rawHtml = '<!DOCTYPE html><html><head><title>DSH</title></head><body></body></html>'
    const afterTable = rawHtml.replace('<head>', `<head>${table.map((r) => r.html).join('')}`)
    const finalHtml = registeredTap(afterTable)

    assert.equal((finalHtml.match(/id="dsh-remote-mobile-style-snippets"/g) || []).length, 1)
    assert.equal((finalHtml.match(/id="dsh-crypto-polyfill"/g) || []).length, 1)
    assert.equal((finalHtml.match(/id="dsh-clipboard-polyfill"/g) || []).length, 1)
    assert.equal((finalHtml.match(/id="dsh-draggable-nav"/g) || []).length, 1)
    assert.equal((finalHtml.match(/id="dsh-mobile-dismiss"/g) || []).length, 1)
    assert.equal((finalHtml.match(/id="dsh-force-desktop-suppression"/g) || []).length, 1)
  })

  await t.test('detectServerMode 优先读取动态监听端口并在原生 HTTPS 底座下自动回退 direct', () => {
    // 1. --port 0 动态端口场景：config.port=0，公开 getter port=45123
    const dynRes = detectServerMode({
      webServer: {
        host: '127.0.0.1',
        port: 45123,
        protocol: 'http:',
        config: { host: '127.0.0.1', port: 0 },
      },
    }, 'proxy')
    assert.equal(dynRes.mode, 'proxy')
    assert.equal(dynRes.corePort, 45123)
    assert.equal(dynRes.coreProtocol, 'http:')

    // 2. 底座启用原生 TLS (https:)：自动回退 direct，避免 HTTP 代理转发 HTTPS 报 502
    const tlsRes = detectServerMode({
      webServer: {
        host: '127.0.0.1',
        port: 3080,
        protocol: 'https:',
      },
    }, 'proxy')
    assert.equal(tlsRes.mode, 'direct')
    assert.equal(tlsRes.coreProtocol, 'https:')
  })

  await t.test('Cordis 严格注入 Proxy：直接访问 connection.authentication 抛错时仍可通过 ctx.get/双服务 inject 成功注册', () => {
    const store = createStore()
    const rawConn = createV2Connection()
    // 模拟 Cordis 严格 Proxy：直接访问 connection.authentication 抛 without inject
    const strictConnProxy = new Proxy(rawConn, {
      get(target, prop, receiver) {
        if (prop === 'authentication') {
          throw new Error('cannot get property "connection.authentication" without inject')
        }
        return Reflect.get(target, prop, receiver)
      },
    })

    const ctx = {
      get(name) {
        if (name === 'connection') return strictConnProxy
        if (name === 'connection.authentication') return rawConn.authentication
        return undefined
      },
      on() { return () => {} },
      inject() { return () => {} },
    }

    const binding = bindConnectionAuth(ctx, store)
    assert.equal(binding.isAttached(), true)
    assert.equal(rawConn.__dsh_rm_auth_mode__, 'provider')
    assert.equal(rawConn.providers.size, 1)
    binding.dispose()
    assert.equal(rawConn.providers.size, 0)
  })

  await t.test('原生响应式探测 (detectNativeResponsiveUi)：新版自动跳过 preset-sidebar 与抽屉脚本，旧版完全不受影响', () => {
    // 1. 新版 DSH（存在未禁用的 @deepseek-ai/dsh-client-ui-responsive）
    const v2Ctx = {
      get(name) {
        if (name !== 'loader') return undefined
        return {
          entries: () => [
            { id: 'ui-sidebar', disabled: false, options: { name: '@deepseek-ai/dsh-client-ui-sidebar' } },
            { id: 'ui-responsive', disabled: false, options: { name: '@deepseek-ai/dsh-client-ui-responsive' } },
          ],
        }
      },
    }
    assert.equal(detectNativeResponsiveUi(v2Ctx), true)

    // 2. 禁用态或旧版 DSH（无 ui-responsive）
    const disabledCtx = {
      get(name) {
        if (name !== 'loader') return undefined
        return {
          entries: () => [
            { id: 'ui-responsive', disabled: true, options: { name: '@deepseek-ai/dsh-client-ui-responsive' } },
          ],
        }
      },
    }
    assert.equal(detectNativeResponsiveUi(disabledCtx), false)
    assert.equal(detectNativeResponsiveUi({ get: () => undefined }), false)

    // 3. 命中新版时：StyleSnippetStore 跳过 preset-sidebar，保留 preset-settings 与 preset-main
    const tmpStyleFile = `${tmpdir()}/dsh-v2-style-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
    tmpFiles.push(tmpStyleFile)
    const styleStore = new StyleSnippetStore(tmpStyleFile)
    styleStore.setNativeResponsiveUi(true)

    const list = styleStore.list('zh')
    const sidebarItem = list.find((s) => s.id === 'preset-sidebar')
    const mainItem = list.find((s) => s.id === 'preset-main')
    assert.equal(sidebarItem?.supersededByNative, true)
    assert.equal(mainItem?.supersededByNative, undefined)

    const css = styleStore.collectCss()
    assert.ok(!css.includes('(preset-sidebar)'))
    assert.ok(css.includes('(preset-settings)'))
    assert.ok(css.includes('(preset-main)'))

    // 4. HTML 注入层跳过旧版抽屉脚本（dsh-draggable-nav / dsh-mobile-dismiss），保留 Polyfill 与其余样式
    let registeredTap = null
    let indexInjectHandler = null
    mountIndexInjections({
      webServer: { tapIndex(fn) { registeredTap = fn } },
      on(event, handler) { if (event === 'webserver/index-inject') indexInjectHandler = handler },
    }, styleStore)

    const table = []
    indexInjectHandler(table)
    const tableHtml = table.map((r) => r.html).join('')
    assert.ok(tableHtml.includes('id="dsh-remote-mobile-style-snippets"'))
    assert.ok(tableHtml.includes('id="dsh-crypto-polyfill"'))
    assert.ok(!tableHtml.includes('id="dsh-draggable-nav"'))
    assert.ok(!tableHtml.includes('id="dsh-mobile-dismiss"'))

    const tapped = registeredTap('<!DOCTYPE html><html><head><title>DSH</title></head><body></body></html>')
    assert.ok(tapped.includes('id="dsh-remote-mobile-style-snippets"'))
    assert.ok(!tapped.includes('id="dsh-draggable-nav"'))
    assert.ok(!tapped.includes('id="dsh-mobile-dismiss"'))
  })

  await t.test('Issue #18：本机请求携带 dsh-desktop-session 时让出认领权给 Desktop 提供者，两种注册顺序行为一致', () => {
    const desktopSecret = 'valid-desktop-secret-token'

    const runScenario = (registerGatewayFirst) => {
      const store = createStore({ allowLan: true })
      const conn = createV2Connection()
      const fakeServer = {}
      const admissionSecret = generateAdmissionSecret()
      setAdmissionSecret(fakeServer, admissionSecret)

      const desktopPeer = conn.createPeer({ principal: { kind: 'owner' } })
      const registerDesktop = () => {
        conn.authentication.register({
          authenticate: (req) => {
            const rawCookie = req.headers instanceof Headers ? req.headers.get('cookie') : req.headers?.cookie
            if (typeof rawCookie !== 'string') return undefined
            const matched = rawCookie
              .split(';')
              .map((p) => p.trim())
              .filter((p) => p.startsWith('dsh-desktop-session='))
            if (matched.length === 1 && matched[0] === `dsh-desktop-session=${desktopSecret}`) {
              return desktopPeer
            }
            return undefined
          },
        })
      }

      if (registerGatewayFirst) {
        takeOverConnectionAuth(conn, store, { server: fakeServer })
        registerDesktop()
      } else {
        registerDesktop()
        takeOverConnectionAuth(conn, store, { server: fakeServer })
      }

      // 1. 有效 Desktop 会话：原始请求（带内部放行头）与二次仅 Cookie 校验均选中同一个 desktopPeer
      const validReq = {
        headers: {
          [ADMISSION_HEADER_NAME]: admissionSecret,
          'x-dsh-real-ip': '127.0.0.1',
          cookie: `dsh-desktop-session=${desktopSecret}`,
        },
      }
      const validCookieOnlyReq = {
        headers: { cookie: `dsh-desktop-session=${desktopSecret}` },
      }
      const firstAdmit = conn.authentication.authenticate(validReq)
      const secondAdmit = conn.authentication.authenticate(validCookieOnlyReq)
      assert.equal(firstAdmit.peer, desktopPeer)
      assert.equal(secondAdmit.peer, desktopPeer)
      assert.equal(firstAdmit.peer, secondAdmit.peer)

      // 2. 无效 Desktop 会话：即使带本机放行头，网关也让出认领，由 Desktop 拒绝返回 401
      const invalidReq = {
        headers: {
          [ADMISSION_HEADER_NAME]: admissionSecret,
          'x-dsh-real-ip': '127.0.0.1',
          cookie: 'dsh-desktop-session=forged-or-invalid',
        },
      }
      assert.equal(conn.authentication.authenticate(invalidReq).rejection, 401)

      // 3. 普通本机浏览器请求（不带 dsh-desktop-session，或仅有相似子串 Cookie 名）→ 正常由网关本机 Peer 放行
      const plainLoopback = conn.authentication.authenticate({
        headers: {
          [ADMISSION_HEADER_NAME]: admissionSecret,
          'x-dsh-real-ip': '127.0.0.1',
          cookie: 'my-dsh-desktop-session=1',
        },
      })
      assert.ok(plainLoopback.peer)
      assert.notEqual(plainLoopback.peer, desktopPeer)

      // 4. 远程已配对设备与外部免密设备不受影响
      const { code } = store.generateShortCode()
      const paired = store.verify(code, 'iPhone', '192.168.1.66')
      const remotePaired = conn.authentication.authenticate({
        headers: {
          [ADMISSION_HEADER_NAME]: admissionSecret,
          'x-dsh-real-ip': '192.168.1.66',
          cookie: `dsh_mobile_token=${paired.token}; dsh-desktop-session=ignored`,
        },
      })
      assert.ok(remotePaired.peer)
      assert.notEqual(remotePaired.peer, desktopPeer)

      const lanBypass = conn.authentication.authenticate({
        headers: {
          [ADMISSION_HEADER_NAME]: admissionSecret,
          'x-dsh-real-ip': '192.168.1.88',
          cookie: 'dsh-desktop-session=ignored',
        },
      })
      assert.ok(lanBypass.peer)
      assert.notEqual(lanBypass.peer, desktopPeer)

      conn.__dsh_rm_auth_dispose__()
    }

    runScenario(true)
    runScenario(false)
  })
})
