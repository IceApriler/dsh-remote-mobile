import test from 'node:test'
import assert from 'node:assert/strict'
import { createRoutes } from '../lib/routes/api.js'
import { registerWebRoutes } from '../lib/routes/register.js'

function createFakeWebServer() {
  const exact = new Map()
  const prefixes = new Map()

  return {
    exact,
    prefixes,
    register(route) {
      const table = route.kind === 'exact' ? exact : prefixes
      if (table.has(route.path)) {
        throw new Error(`webserver: duplicate ${route.kind} route "${route.path}"`)
      }
      table.set(route.path, route)
      return () => {
        table.delete(route.path)
      }
    },
  }
}

function createFakeCtx(webServer) {
  const cleanups = []

  return {
    webServer,
    effect(effect) {
      const cleanup = effect()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return cleanup
    },
    dispose() {
      while (cleanups.length > 0) {
        cleanups.pop()()
      }
    },
  }
}

test('DSH 路由契约与生命周期测试', async (t) => {
  const routes = createRoutes({}, {})

  await t.test('20 条路由全部使用 exact 契约', () => {
    assert.equal(routes.length, 20)
    assert.ok(routes.every((route) => route.kind === 'exact'))
  })

  await t.test('第一次激活进入 exact 表，dispose 后路由被撤销', () => {
    const webServer = createFakeWebServer()
    const ctx = createFakeCtx(webServer)

    registerWebRoutes(ctx, routes)

    assert.equal(webServer.exact.size, 20)
    assert.equal(webServer.prefixes.size, 0)
    // DSH 0.2.3+ WebServer 路由默认 auth='required'，插件路由必须显式声明 auth='anonymous' 交由插件门禁鉴权
    for (const registered of webServer.exact.values()) {
      assert.equal(registered.auth, 'anonymous')
    }

    ctx.dispose()

    assert.equal(webServer.exact.size, 0)
    assert.equal(webServer.prefixes.size, 0)
  })

  await t.test('同一 WebServer 第二次激活不再抛出 duplicate 错误', () => {
    const webServer = createFakeWebServer()
    const firstCtx = createFakeCtx(webServer)

    registerWebRoutes(firstCtx, routes)
    firstCtx.dispose()
    registerWebRoutes(createFakeCtx(webServer), routes)

    assert.equal(webServer.exact.size, 20)
    assert.equal(webServer.prefixes.size, 0)
  })

  await t.test('中途注册失败会回滚本轮已注册路由', () => {
    const webServer = createFakeWebServer()
    const originalRegister = webServer.register
    let callCount = 0

    webServer.register = (route) => {
      callCount += 1
      if (callCount === 2) throw new Error('boom')
      return originalRegister(route)
    }

    assert.throws(
      () => registerWebRoutes(createFakeCtx(webServer), routes),
      /boom/,
    )
    assert.equal(webServer.exact.size, 0)
    assert.equal(webServer.prefixes.size, 0)
  })

  await t.test('没有 ctx.effect 的旧宿主通过 dispose 事件回收路由', () => {
    const webServer = createFakeWebServer()
    const cleanups = []
    const ctx = {
      webServer,
      on(event, callback) {
        if (event === 'dispose') cleanups.push(callback)
      },
    }

    registerWebRoutes(ctx, routes)
    assert.equal(webServer.exact.size, 20)

    cleanups.forEach((cleanup) => cleanup())
    assert.equal(webServer.exact.size, 0)
  })

  await t.test('Method 守卫：声明为 POST 的写路由拒绝 GET 请求并返回 405（阻断本机 GET-CSRF）', () => {
    const webServer = createFakeWebServer()
    const ctx = createFakeCtx(webServer)
    let revokeCalled = 0
    let multiMethodCalls = []

    registerWebRoutes(ctx, [
      {
        kind: 'exact',
        method: 'POST',
        path: '/api/remote-mobile/revoke-all',
        handler(_req, res) {
          revokeCalled += 1
          res.writeHead(200)
          res.end('ok')
        },
      },
      {
        kind: 'exact',
        path: '/api/remote-mobile/styles',
        handler(req, res) {
          multiMethodCalls.push(req.method)
          res.writeHead(200)
          res.end('ok')
        },
      },
    ])

    const call = (path, method) => {
      const route = webServer.exact.get(path)
      let status = 0
      let headers = {}
      let body = ''
      route.handler(
        { method },
        {
          writeHead(code, hdrs = {}) { status = code; headers = hdrs },
          end(chunk) { if (chunk) body += chunk },
        }
      )
      return { status, headers, body }
    }

    // GET 访问 POST 路由 → 405，绝不执行 handler
    const getRes = call('/api/remote-mobile/revoke-all', 'GET')
    assert.equal(getRes.status, 405)
    assert.equal(getRes.headers.Allow, 'POST')
    assert.equal(revokeCalled, 0)

    // POST 访问 POST 路由 → 200 放行
    const postRes = call('/api/remote-mobile/revoke-all', 'POST')
    assert.equal(postRes.status, 200)
    assert.equal(revokeCalled, 1)

    // 未声明 method 的双方法路由同时放行 GET 与 POST
    assert.equal(call('/api/remote-mobile/styles', 'GET').status, 200)
    assert.equal(call('/api/remote-mobile/styles', 'POST').status, 200)
    assert.deepEqual(multiMethodCalls, ['GET', 'POST'])

    ctx.dispose()
  })
})
