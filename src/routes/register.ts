import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebRoute } from './api.js'

/**
 * 为声明了 `route.method` 的路由附加 HTTP Method 守卫。
 *
 * DSH 0.2.1+ 的 `WebServer.register()` 不按 `method` 分派（同路径任意方法都会进入 handler）；
 * 若缺少方法校验，恶意网页可通过本机 `<img src="http://127.0.0.1:3080/api/remote-mobile/...">`
 * 以 GET 绕过跨站写检查并触发无请求体的 POST 写接口（如 clear-secret / revoke-all）。
 */
function wrapMethodGuard(route: WebRoute): WebRoute['handler'] {
  const expected = route.method?.toUpperCase()
  if (!expected) return route.handler

  const allowedMethods = expected === 'GET' ? ['GET', 'HEAD'] : [expected]
  const allowHeader = allowedMethods.join(', ')

  return (req: IncomingMessage, res: ServerResponse) => {
    const actual = (req?.method || '').toUpperCase()
    if (actual && !allowedMethods.includes(actual)) {
      res.writeHead(405, {
        Allow: allowHeader,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(JSON.stringify({ success: false, error: 'Method Not Allowed', allow: allowHeader }))
      return
    }
    return route.handler(req, res)
  }
}

/**
 * 将插件路由注册到 DSH WebServer。
 *
 * DSH 0.2.1+ 的 `register(route)` 返回一个撤销函数。这里统一收集这些函数，
 * 并通过 Cordis `ctx.effect` 绑定到插件生命周期，避免插件重复激活时旧路由
 * 残留导致 `duplicate undefined route`。
 */
export function registerWebRoutes(ctx: any, routes: WebRoute[]): void {
  const webServer = ctx?.webServer
  if (!webServer || typeof webServer.register !== 'function') return

  const registerAll = () => {
    const disposers: Array<() => void> = []

    try {
      for (const route of routes) {
        const dispose = webServer.register({
          ...route,
          kind: route.kind ?? 'exact',
          auth: route.auth ?? 'anonymous',
          handler: wrapMethodGuard(route),
        })
        if (typeof dispose === 'function') {
          disposers.push(dispose)
        }
      }
    } catch (error) {
      // 中途失败时撤销本轮已经注册的路由，避免留下半套 API。
      for (const dispose of disposers.reverse()) {
        try {
          dispose()
        } catch {}
      }
      throw error
    }

    return () => {
      for (const dispose of disposers.reverse()) {
        try {
          dispose()
        } catch {}
      }
    }
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(registerAll, 'dsh-remote-mobile:web-routes')
    return
  }

  // 兼容没有 ctx.effect 的旧宿主：至少尝试在 dispose 事件中回收路由。
  const cleanup = registerAll()
  if (typeof ctx.on === 'function') {
    ctx.on('dispose', cleanup)
  }
}
