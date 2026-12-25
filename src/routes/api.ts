import type { IncomingMessage, ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import { AUTH_COOKIE_NAME, readGlobalLocale, type SessionStore } from '../auth/token.js'
import { getLocalTailscaleIp, getLocalLanIp, getAllNetworkIps, getClientIp, isTailscaleIp, isLanIp } from '../auth/tailscale.js'
import { getPublicKeyPem, decryptWithPrivateKey, validateSecretStrength, RSA_KEY_FILE } from '../auth/crypto.js'
import { getLoginPageHtml } from './login-page.js'
import { DEFAULT_STYLE_FILE, type StyleSnippetStore } from '../styles/style-snippets.js'
import { getPairingBridgeState } from '../bridge/compat.js'
import { isLocalOperatorRequest } from '../auth/local-operator.js'
import {
  getDirectoryPickerStatus,
  enableDirectoryPickerBrowse,
  disableDirectoryPickerBrowse,
} from '../bridge/directory-picker.js'
import { resolveRedirectPath } from '../auth/prefix.js'
import { isLocalBindHostAvailable } from '../gateway/server.js'

function jsonResponse(res: ServerResponse, status: number, data: any) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  })
  res.end(JSON.stringify(data))
}

function getRealClientIp(req: IncomingMessage): string {
  const real = req.headers['x-dsh-real-ip']
  if (typeof real === 'string' && real) return real
  return getClientIp(req)
}

function parseJsonBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk: any) => {
      body += chunk
      if (body.length > 1e5) req.destroy()
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'))
      } catch {
        resolve({})
      }
    })
    req.on('error', () => resolve({}))
  })
}

/**
 * DSH 0.2.1+ WebServer 的路由契约：`kind` 决定注册到 exact 还是 prefixes 表。
 * 当前所有接口都是字面路径，因此统一使用 exact；`method` 保留给旧宿主兼容。
 */
export interface WebRoute {
  kind: 'exact' | 'prefix'
  /** 旧版 DSH 使用；DSH 0.2.1+ 的 WebServer 不按 method 分派。 */
  method?: 'GET' | 'POST'
  /** DSH 0.2.3+ WebServer 路由准入策略；缺省由 registerWebRoutes 统一声明为 anonymous，由插件门禁自行鉴权。 */
  auth?: 'anonymous' | 'required' | 'deny'
  path: string
  handler: (req: IncomingMessage, res: ServerResponse) => unknown
}

export interface CreateRoutesOptions {
  /** 测试环境注入的自定义 cordis.patch.yml 路径（避免污染宿主配置） */
  patchFilePath?: string
  /** 手动触发安全接入代理重新启动/绑定的回调（用于 EADDRNOTAVAIL / EADDRINUSE 恢复） */
  retryGateway?: () => Promise<{ ok: boolean; error?: string; errorCode?: string | null }>
}

export function createRoutes(
  store: SessionStore,
  styleStore?: StyleSnippetStore,
  routeOptions?: CreateRoutesOptions
): WebRoute[] {
  return [
    // 0. RSA 公钥获取接口 (RSA-OAEP-SHA256)
    {
      kind: 'exact',
      method: 'GET',
      path: '/api/remote-mobile/public-key',
      handler: async (_req: IncomingMessage, res: ServerResponse) => {
        jsonResponse(res, 200, {
          success: true,
          publicKey: getPublicKeyPem(),
          algorithm: 'RSA-OAEP-SHA256',
        })
      },
    },

    // 1. 状态查询接口 (返回 Tailscale IP、局域网 LAN IP 与 IP 防暴破安全统计)
    {
      kind: 'exact',
      method: 'GET',
      path: '/api/remote-mobile/status',
      handler: async (_req: IncomingMessage, res: ServerResponse) => {
        const opts = store.getOptions()
        const preferredLanInterface = opts.preferredLanInterface || ''
        const tsIp = getLocalTailscaleIp()
        const lanIp = getLocalLanIp(preferredLanInterface)
        const ips = getAllNetworkIps(preferredLanInterface)
        const sessionStats = store.getSessionsList()
        const ipSecurityStats = store.getIpSecurityStats()
        const bridgeState = getPairingBridgeState()
        // 仅本机操作者可见当前有效配对码（CLI `dsh-remote-mobile code` 用来窥视而不刷新）
        const activeCode = isLocalOperatorRequest(_req) ? store.getActiveShortCode() : null

        jsonResponse(res, 200, {
          success: true,
          pairingCode: activeCode,
          locale: readGlobalLocale(),
          tailscaleIp: tsIp,
          lanIp,
          preferredLanInterface,
          networkIps: ips,
          allowTailscale: opts.allowTailscale,
          allowLan: opts.allowLan,
          hasSecret: Boolean(opts.secretHash || opts.secret),
          maxVisitsPerMinute: opts.maxVisitsPerMinute,
          maxFailedAttempts: opts.maxFailedAttempts,
          lockDurationMs: opts.lockDurationMs,
          devicesCount: sessionStats.count,
          devices: sessionStats.devices,
          ipSecurityStats,
          persistPath: store.persistPath,
          rsaKeyPath: RSA_KEY_FILE,
          styleSnippetsPath: styleStore ? styleStore.persistPath : DEFAULT_STYLE_FILE,
          publicKey: getPublicKeyPem(),
          // 与其他远程接入类插件共存的裁决结果（设置页据此展示警示横幅与修复信息）
          pairingBridgeMode: bridgeState.mode,
          pairingBridgeConflict: bridgeState.conflictWith || '',
          pairingBridgeConflictId: bridgeState.conflictEntryId || '',
          // 目录选择器（移动端添加工作区/选择文件夹）状态与补丁信息
          directoryPicker: getDirectoryPickerStatus(routeOptions?.patchFilePath),
          // 安全接入代理运行状态
          proxy: {
            ...store.getGatewayStatus(),
            activePort: store.getActivePort(),
            configuredMode: opts.mode,
            proxyPort: opts.proxyPort || 3081,
            proxyHost: opts.proxyHost || '0.0.0.0',
            trustedHosts: opts.trustedHosts,
          },
        })
      },
    },

    // 2. 生成 6 位短期配对码
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/generate-code',
      handler: async (_req: IncomingMessage, res: ServerResponse) => {
        const info = store.generateShortCode()
        jsonResponse(res, 200, {
          success: true,
          code: info.code,
          expiresAt: info.expiresAt,
        })
      },
    },

    // 3. 手机端验证与换取长效 Cookie (支持 RSA-OAEP 密文解密 + 防暴力破解 429 拦截)
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/verify',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const body = await parseJsonBody(req)
        let credential = ''

        if (body.encryptedCredential) {
          const decrypted = decryptWithPrivateKey(body.encryptedCredential)
          credential = (decrypted || body.credential || '').trim()
        } else if (body.credential) {
          credential = String(body.credential).trim()
        }

        const ua = req.headers['user-agent']
        const ip = getRealClientIp(req)

        const result = store.verify(credential, ua, ip)
        if (result.success && result.token) {
          const maxAge = 365 * 24 * 60 * 60
          const cookieVal = `${AUTH_COOKIE_NAME}=${result.token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`

          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Set-Cookie': cookieVal,
          })
          res.end(JSON.stringify({ success: true, token: result.token }))
        } else if (result.locked) {
          jsonResponse(res, 429, {
            success: false,
            locked: true,
            remainingSeconds: result.remainingSeconds,
            reason: result.reason || '连续尝试错误过多，IP已被安全锁定',
          })
        } else {
          jsonResponse(res, 401, { success: false, reason: result.reason || '验证失败' })
        }
      },
    },

    // 3.1 手动解除某个 IP 的防暴破锁定
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/unlock-ip',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const body = await parseJsonBody(req)
        const ip = (body.ip || '').trim()
        const ok = store.unlockIp(ip)
        jsonResponse(res, 200, { success: ok, ip })
      },
    },

    // 3.2 一键清空所有 IP 访问与安全审计日志
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/clear-ip-stats',
      handler: async (_req: IncomingMessage, res: ServerResponse) => {
        store.clearAllIpSecurityStats()
        jsonResponse(res, 200, { success: true })
      },
    },

    // 4. 切换 Tailscale / 局域网免密直连开关
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/toggle-bypass',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const body = await parseJsonBody(req)
        const updates: Partial<{ allowTailscale: boolean; allowLan: boolean }> = {}

        if (typeof body.allowTailscale === 'boolean') {
          updates.allowTailscale = body.allowTailscale
        }
        if (typeof body.allowLan === 'boolean') {
          updates.allowLan = body.allowLan
        }
        if (typeof body.enabled === 'boolean') {
          updates.allowTailscale = body.enabled
        }

        store.updateOptions(updates)
        const opts = store.getOptions()
        jsonResponse(res, 200, {
          success: true,
          allowTailscale: opts.allowTailscale,
          allowLan: opts.allowLan,
        })
      },
    },
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/update-options',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const body = await parseJsonBody(req)
        const updates: Partial<{
          allowTailscale: boolean
          allowLan: boolean
          maxVisitsPerMinute: number
          maxFailedAttempts: number
          lockDurationMs: number
          mode: 'proxy' | 'direct'
          proxyPort: number
          proxyHost: string
          trustedHosts: string[]
          preferredLanInterface: string
        }> = {}

        if (body.mode !== undefined) {
          if (body.mode !== 'proxy' && body.mode !== 'direct') {
            return jsonResponse(res, 400, { success: false, reason: 'mode 必须为 proxy 或 direct' })
          }
          updates.mode = body.mode
        }

        if (body.proxyPort !== undefined) {
          const port = Number(body.proxyPort)
          if (!Number.isInteger(port) || port < 1 || port > 65535) {
            return jsonResponse(res, 400, { success: false, reason: 'proxyPort 必须是 1-65535 的整数' })
          }
          updates.proxyPort = port
        }

        if (body.proxyHost !== undefined) {
          const host = String(body.proxyHost || '').trim()
          const bareHost = host.replace(/^\[/, '').replace(/\]$/, '')
          if (!host || host.length > 255 || (bareHost !== 'localhost' && isIP(bareHost) === 0)) {
            return jsonResponse(res, 400, { success: false, reason: 'proxyHost 必须是有效 IP 地址或 localhost' })
          }
          updates.proxyHost = host
        }

        if (body.trustedHosts !== undefined) {
          if (!Array.isArray(body.trustedHosts)) {
            return jsonResponse(res, 400, { success: false, reason: 'trustedHosts 必须是字符串数组' })
          }
          const hosts = body.trustedHosts
            .filter((h: any) => typeof h === 'string')
            .map((h: string) => h.trim())
            .filter(Boolean)
          if (hosts.some((h: string) => h.length > 255 || /[\s]/.test(h))) {
            return jsonResponse(res, 400, { success: false, reason: 'trustedHosts 中包含无效域名' })
          }
          updates.trustedHosts = Array.from(new Set(hosts))
        }

        if (typeof body.allowTailscale === 'boolean') {
          updates.allowTailscale = body.allowTailscale
        }
        if (typeof body.allowLan === 'boolean') {
          updates.allowLan = body.allowLan
        }
        if (typeof body.enabled === 'boolean') {
          updates.allowTailscale = body.enabled
        }
        if (typeof body.maxVisitsPerMinute === 'number' && body.maxVisitsPerMinute > 0) {
          updates.maxVisitsPerMinute = Math.floor(body.maxVisitsPerMinute)
        }
        if (typeof body.maxFailedAttempts === 'number' && body.maxFailedAttempts > 0) {
          updates.maxFailedAttempts = Math.floor(body.maxFailedAttempts)
        }
        if (typeof body.lockDurationMs === 'number' && body.lockDurationMs > 0) {
          updates.lockDurationMs = Math.floor(body.lockDurationMs)
        }
        if (body.preferredLanInterface !== undefined) {
          if (typeof body.preferredLanInterface !== 'string') {
            return jsonResponse(res, 400, { success: false, reason: 'preferredLanInterface 必须是字符串' })
          }
          const ifaceName = body.preferredLanInterface.trim()
          if (ifaceName.length > 128) {
            return jsonResponse(res, 400, { success: false, reason: 'preferredLanInterface 长度不能超过 128 个字符' })
          }
          updates.preferredLanInterface = ifaceName
        }

        const restartRequired =
          updates.mode !== undefined ||
          updates.proxyPort !== undefined ||
          updates.proxyHost !== undefined ||
          updates.trustedHosts !== undefined

        store.updateOptions(updates)
        const opts = store.getOptions()
        const preferredLanInterface = opts.preferredLanInterface || ''
        const lanIp = getLocalLanIp(preferredLanInterface)
        const networkIps = getAllNetworkIps(preferredLanInterface)
        // 若用户显式修改了 proxyHost 且该地址当前不在本机任何网卡上，给出明确提示（不硬拦截，避免误伤稍后才启动的网卡）
        const proxyHostWarning =
          updates.proxyHost !== undefined && !isLocalBindHostAvailable(updates.proxyHost)
            ? `监听地址 ${updates.proxyHost} 当前未分配到本机网卡（可能是 Tailscale 或虚拟网卡未就绪）；绑定动态网卡地址在休眠/重启时可能触发 EADDRNOTAVAIL，建议使用 0.0.0.0。`
            : ''
        jsonResponse(res, 200, {
          success: true,
          allowTailscale: opts.allowTailscale,
          allowLan: opts.allowLan,
          maxVisitsPerMinute: opts.maxVisitsPerMinute,
          maxFailedAttempts: opts.maxFailedAttempts,
          lockDurationMs: opts.lockDurationMs,
          mode: opts.mode,
          proxyPort: opts.proxyPort,
          proxyHost: opts.proxyHost,
          trustedHosts: opts.trustedHosts,
          preferredLanInterface,
          lanIp,
          networkIps,
          activeMode: store.getActiveMode(),
          activePort: store.getActivePort(),
          restartRequired,
          ...(proxyHostWarning ? { proxyHostWarning } : {}),
        })
      },
    },

    // 5. 设置并持久化长期访问密码 (支持 RSA 密文 + 6位以上字母数字复杂度校验)
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/set-secret',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const body = await parseJsonBody(req)
        let secret = ''

        if (body.encryptedSecret) {
          secret = decryptWithPrivateKey(body.encryptedSecret).trim()
        } else if (typeof body.secret === 'string') {
          secret = body.secret.trim()
        }

        // 校验密码复杂度
        const check = validateSecretStrength(secret)
        if (!check.valid) {
          return jsonResponse(res, 400, {
            success: false,
            reason: check.reason || '密码不满足强度要求',
          })
        }

        store.updateOptions({ secret })
        jsonResponse(res, 200, { success: true, hasSecret: Boolean(secret) })
      },
    },

    // 5.1 清除长期访问密码
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/clear-secret',
      handler: async (_req: IncomingMessage, res: ServerResponse) => {
        store.updateOptions({ secret: '', secretHash: '' })
        jsonResponse(res, 200, { success: true, hasSecret: false })
      },
    },

    // 6. 撤销单个设备授权
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/revoke-device',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const body = await parseJsonBody(req)
        const token = body.token || ''
        const ok = store.revokeDevice(token)
        jsonResponse(res, 200, { success: ok })
      },
    },

    // 7. 一键撤销所有设备
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/revoke-all',
      handler: async (_req: IncomingMessage, res: ServerResponse) => {
        store.revokeAllSessions()
        jsonResponse(res, 200, { success: true })
      },
    },

    // 8. 独立手机登录引导页面（已授权或 Tailscale/局域网免密设备访问时自动 302 跳转回工作区，支持 IP 访问计数与限频）
    {
      kind: 'exact',
      method: 'GET',
      path: '/auth',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const clientIp = getRealClientIp(req)
        const opts = store.getOptions()
        const isTs = isTailscaleIp(clientIp)
        const isLan = isLanIp(clientIp)
        const token = store.extractTokenFromRequest(req)
        const ua = req.headers['user-agent'] || ''
        const hasValidToken = token ? store.validateToken(token, clientIp) : false

        // 如果开启了免密直连（Tailscale 或 局域网）或者已持有有效 Token，直接放行直跳根目录（支持网关前缀）
        if ((opts.allowTailscale && isTs) || (opts.allowLan && isLan) || hasValidToken) {
          const rootLocation = resolveRedirectPath(req.headers, '/')
          res.writeHead(302, { Location: rootLocation })
          return res.end()
        }

        // 记录 IP 访问计数并进行防高频刷量限频与设备型号解析
        const visitCheck = store.recordAuthVisit(clientIp, ua)
        if (!visitCheck.allowed) {
          res.writeHead(429, { 'Content-Type': 'text/html; charset=utf-8' })
          return res.end(`
            <!DOCTYPE html>
            <html>
            <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>安全限制 - DSH</title>
            <style>body{background:#0f172a;color:#fff;font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;padding:20px;box-sizing:border-box;text-align:center;}
            .card{background:rgba(255,255,255,0.06);border:1px solid rgba(239,68,68,0.4);border-radius:16px;padding:28px 20px;max-width:380px;box-shadow:0 8px 32px rgba(0,0,0,0.4);}
            h2{color:#ef4444;margin:0 0 10px 0;font-size:20px;}p{color:#94a3b8;font-size:14px;line-height:1.6;margin:0;}</style>
            </head>
            <body><div class="card"><h2>⚠️ 访问限制 (429)</h2><p>${visitCheck.reason || '当前 IP 请求过于频繁或已被临时锁定，请稍后刷新重试。'}</p></div></body>
            </html>
          `)
        }

        const acceptLang = req.headers['accept-language'] || ''
        const reqLocale = acceptLang.toLowerCase().startsWith('en') ? 'en' : readGlobalLocale()
        const html = getLoginPageHtml(undefined, reqLocale)
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        })
        res.end(html)
      },
    },

    // 9. SSE 实时事件监听通道 (Server-Sent Events 0延时推送，彻底告别轮询)
    {
      kind: 'exact',
      method: 'GET',
      path: '/api/remote-mobile/events',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          // 注意：不设置 Access-Control-Allow-Origin。前端 Bundle 与本接口同源加载，
          // EventSource 同源连接无需 CORS 头；开放跨域会允许任意网页读取设备与安全事件流。
        })
        res.write(': connected\n\n')

        const onConnected = (device: any) => {
          res.write(`data: ${JSON.stringify({ type: 'device-connected', device })}\n\n`)
        }
        const onOnline = (device: any) => {
          res.write(`data: ${JSON.stringify({ type: 'device-online', device })}\n\n`)
        }
        const onRevoked = (data: any) => {
          res.write(`data: ${JSON.stringify({ type: 'device-revoked', data })}\n\n`)
        }
        const onSecurityUpdated = (data: any) => {
          res.write(`data: ${JSON.stringify({ type: 'ip-security-updated', ...data })}\n\n`)
        }
        const onSecurityAlert = (data: any) => {
          res.write(`data: ${JSON.stringify({ type: 'ip-security-alert', ...data })}\n\n`)
        }
        const onGatewayStatusUpdated = (gateway: any) => {
          res.write(`data: ${JSON.stringify({ type: 'gateway-status-updated', gateway })}\n\n`)
        }

        store.on('device-connected', onConnected)
        store.on('device-online', onOnline)
        store.on('device-revoked', onRevoked)
        store.on('ip-security-updated', onSecurityUpdated)
        store.on('ip-security-alert', onSecurityAlert)
        store.on('gateway-status-updated', onGatewayStatusUpdated)

        // 心跳定时器 (每 25 秒维持连接)
        const keepAlive = setInterval(() => {
          res.write(': ping\n\n')
        }, 25000)
        if (typeof (keepAlive as any).unref === 'function') {
          ;(keepAlive as any).unref()
        }

        let cleaned = false
        const cleanup = () => {
          if (cleaned) return
          cleaned = true
          clearInterval(keepAlive)
          store.off('device-connected', onConnected)
          store.off('device-online', onOnline)
          store.off('device-revoked', onRevoked)
          store.off('ip-security-updated', onSecurityUpdated)
          store.off('ip-security-alert', onSecurityAlert)
          store.off('gateway-status-updated', onGatewayStatusUpdated)
        }

        req.on('close', cleanup)
        res.on('close', cleanup)
      },
    },

    // 10. 移动端样式片段（样式小插件）管理 API（合并 GET 与 POST 处理，避免 webserver.register 重复 path 冲突）
    {
      kind: 'exact',
      path: '/api/remote-mobile/styles',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        if (!styleStore) {
          return jsonResponse(res, 404, { success: false, reason: 'style snippets module unavailable' })
        }

        // POST: 新增或修改自定义片段（pcEnabled/mobileEnabled 双端开关，缺省移动端开、PC 关）
        if (req.method === 'POST') {
          const body = await parseJsonBody(req)
          try {
            const snippet = styleStore.upsertCustom({
              id: typeof body.id === 'string' ? body.id : undefined,
              name: typeof body.name === 'string' ? body.name : '',
              description: typeof body.description === 'string' ? body.description : undefined,
              css: typeof body.css === 'string' ? body.css : '',
              pcEnabled: typeof body.pcEnabled === 'boolean' ? body.pcEnabled : false,
              mobileEnabled: typeof body.mobileEnabled === 'boolean' ? body.mobileEnabled : true,
            })
            return jsonResponse(res, 200, { success: true, snippet })
          } catch (e: any) {
            return jsonResponse(res, 400, {
              success: false,
              reason: e?.message || 'invalid style snippet payload',
            })
          }
        }

        // 默认 GET: 列出全部样式片段（内置预设名称按请求语言本地化）
        const accept = req.headers['accept-language'] || ''
        const lang = accept.toLowerCase().startsWith('en') ? 'en' : readGlobalLocale()
        jsonResponse(res, 200, {
          success: true,
          snippets: styleStore.list(lang),
          persistPath: styleStore.persistPath,
          nativeResponsiveUi: styleStore.isNativeResponsiveUi(),
        })
      },
    },
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/styles/toggle',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        if (!styleStore) {
          return jsonResponse(res, 404, { success: false, reason: 'style snippets module unavailable' })
        }
        const body = await parseJsonBody(req)
        const scope = body.scope === 'pc' ? 'pc' : 'mobile'
        const ok = styleStore.setEnabled(String(body.id || ''), scope, Boolean(body.enabled))
        jsonResponse(res, ok ? 200 : 400, { success: ok, reason: ok ? undefined : 'style snippet not found' })
      },
    },
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/styles/delete',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        if (!styleStore) {
          return jsonResponse(res, 404, { success: false, reason: 'style snippets module unavailable' })
        }
        const body = await parseJsonBody(req)
        const ok = styleStore.removeCustom(String(body.id || ''))
        jsonResponse(res, ok ? 200 : 400, { success: ok, reason: ok ? undefined : 'custom snippet not found' })
      },
    },
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/styles/reset',
      handler: async (_req: IncomingMessage, res: ServerResponse) => {
        if (!styleStore) {
          return jsonResponse(res, 404, { success: false, reason: 'style snippets module unavailable' })
        }
        styleStore.resetEnabled()
        jsonResponse(res, 200, { success: true, snippets: styleStore.list() })
      },
    },

    // 11. 手动触发安全接入代理重试启动（供 EADDRNOTAVAIL / EADDRINUSE 场景无需重启 DSH 即可恢复）
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/retry-gateway',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method && req.method !== 'POST') {
          return jsonResponse(res, 405, { success: false, reason: 'Method Not Allowed' })
        }
        if (typeof routeOptions?.retryGateway !== 'function') {
          return jsonResponse(res, 200, {
            success: false,
            reason: '当前运行模式无需或不支持手动重试安全接入代理',
            proxy: {
              ...store.getGatewayStatus(),
              activePort: store.getActivePort(),
            },
          })
        }
        try {
          const result = await routeOptions.retryGateway()
          const opts = store.getOptions()
          jsonResponse(res, 200, {
            success: result.ok,
            reason: result.error,
            errorCode: result.errorCode ?? null,
            proxy: {
              ...store.getGatewayStatus(),
              activePort: store.getActivePort(),
              configuredMode: opts.mode,
              proxyPort: opts.proxyPort || 3081,
              proxyHost: opts.proxyHost || '0.0.0.0',
              trustedHosts: opts.trustedHosts,
            },
          })
        } catch (err: any) {
          jsonResponse(res, 500, {
            success: false,
            reason: err?.message || String(err),
            errorCode: typeof err?.code === 'string' ? err.code : null,
          })
        }
      },
    },

    // 12. 移动端网页目录选择器（browse 模式）一键开启与还原（严格幂等去重写入 cordis.patch.yml）
    {
      kind: 'exact',
      method: 'POST',
      path: '/api/remote-mobile/directory-picker',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const body = await parseJsonBody(req)
        if (typeof body.enabled !== 'boolean') {
          return jsonResponse(res, 400, {
            success: false,
            reason: 'enabled 必须为布尔值 (true 开启网页目录选择器 / false 恢复原生目录选择器)',
          })
        }
        try {
          const result = body.enabled
            ? enableDirectoryPickerBrowse(routeOptions?.patchFilePath)
            : disableDirectoryPickerBrowse(routeOptions?.patchFilePath)
          return jsonResponse(res, 200, {
            success: true,
            changed: result.changed,
            directoryPicker: {
              patchEnabled: result.patchEnabled,
              patchPartial: result.patchPartial,
              runtimeActive: result.runtimeActive,
              restartRequired: result.restartRequired,
              needsWarning: result.needsWarning,
              legacyPatchUnsupported: result.legacyPatchUnsupported,
              legacyPatchConflict: result.legacyPatchConflict,
              patchFilePath: result.patchFilePath,
              yamlSnippet: result.yamlSnippet,
            },
          })
        } catch (err: any) {
          if (err?.code === 'LEGACY_PATCH_UNSUPPORTED') {
            return jsonResponse(res, 409, {
              success: false,
              code: 'LEGACY_PATCH_UNSUPPORTED',
              reason: err.message,
              directoryPicker: getDirectoryPickerStatus(routeOptions?.patchFilePath),
            })
          }
          return jsonResponse(res, 500, {
            success: false,
            reason: err?.message || '写入 cordis.patch.yml 失败',
          })
        }
      },
    },
  ]
}
