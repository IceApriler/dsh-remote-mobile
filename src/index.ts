/**
 * DeepSeek Harness (DSH) 移动端远程控制与网络安全门禁插件
 *
 * 【插件主入口】
 * 本插件为 DSH 提供完整的远程接入与安全治理体系，包括：
 * 1. RSA 2048 端到端传输加密与防中间人窃听；
 * 2. 6 位一次性安全配对码与 365 天长效会话 Token；
 * 3. 自定义高强度长期密码与加盐哈希存储；
 * 4. Tailscale 虚拟私网与局域网 LAN 智能免密直连切换；
 * 5. 防暴力破解限流与单 IP 异常访问熔断审计；
 * 6. 全链路网络上下文虚拟化桥接与 @linxin666 生态无缝兼容。
 * 7. 配置持久化于插件自有文件 ~/.dsh/remote-mobile/settings.json（DSH 0.1.7+ 起官方已弃用 settings.yaml），
 *    启动时一次性兼容迁移旧 settings.yaml / settings.yaml.imported 中的配置。
 */

import { createRequire } from 'node:module'
import { installStartupFailureHint } from './startup-hint.js'
import { SessionStore, type SessionStoreOptions } from './auth/token.js'
import { createGlobalAuthGate } from './auth/gate.js'
import { createRoutes } from './routes/api.js'
import { registerWebRoutes } from './routes/register.js'
import { StyleSnippetStore } from './styles/style-snippets.js'
import { getLocalTailscaleIp, getLocalLanIp } from './auth/tailscale.js'
import {
  patchHttpServerWithVirtualizer,
  mountIndexInjections,
  registerRemoteWebUiPairingBridge,
  bindConnectionAuth,
  injectTrustedHosts,
  detectNativeResponsiveUi,
} from './bridge/compat.js'
import { bindDirectoryPickerRuntime, getDirectoryPickerStatus } from './bridge/directory-picker.js'
import { ensureCliLauncher, describeCliLauncher, isCliLauncherTestEnvironment } from './cli/launcher.js'
import { detectServerMode } from './gateway/detector.js'
import { GatewayServer, isLocalBindHostAvailable } from './gateway/server.js'
import {
  generateGatewaySecret,
  setGatewaySecret,
  clearGatewaySecret,
  generateAdmissionSecret,
  setAdmissionSecret,
  clearAdmissionSecret,
} from './gateway/secret.js'

// 该 hook 必须在模块顶层注册，才能捕获 webserver 在插件 apply 前的启动失败。
installStartupFailureHint()

/** Cordis 插件名称标识 */
export const name = 'dsh-remote-mobile'

/** 服务端 Banner 使用的插件版本（从安装包 package.json 读取，避免与客户端版本常量重复维护） */
let pluginVersion = ''
try {
  const require = createRequire(import.meta.url)
  pluginVersion = String(require('../package.json').version || '')
} catch {}

/** DSH 设置命名空间 */
export const REMOTE_MOBILE_SETTINGS_NAMESPACE = 'dsh-remote-mobile'

/** Cordis 依赖注入声明：声明注入底座内置的 webServer 服务 */
export const inject = ['webServer']

/**
 * 尽力接入 DSH Settings 服务（若宿主提供旧版 register API）。
 *
 * 说明：DSH 0.1.7+ 起官方 dsh-settings 已改为基于 profile cordis.patch.yml 的
 * Config 表单模型（无 register 方法），本函数在该版本下会安全跳过；插件的配置
 * 持久化改由自有 settings.json 承担（见 token.ts）。
 */
function bindDshSettings(ctx: any, store: SessionStore): void {
  try {
    let settingsService = null
    if (typeof ctx.get === 'function') {
      settingsService = ctx.get('settings')
    }
    if (!settingsService?.register) return

    const ns = REMOTE_MOBILE_SETTINGS_NAMESPACE
    const scope = settingsService.register(ns, undefined, {
      base: store.getOptions(),
    })

    if (scope) {
      // 1. 同步宿主 Settings 中的最新配置到 SessionStore
      const initialVal = scope.get?.()
      if (initialVal && typeof initialVal === 'object') {
        store.updateOptions(initialVal, false)
      }

      // 2. 监听宿主 Settings 或 Web UI 配置变更
      scope.watch?.(() => {
        const updated = scope.get?.()
        if (updated && typeof updated === 'object') {
          store.updateOptions(updated, false)
        }
      })

      // 3. 绑定反向写入钩子：插件 API 修改配置时同步写回宿主 Settings（旧版 API）
      store.setSettingsMutator((patch) => {
        try {
          const ops = Object.entries(patch).map(([field, value]) => ({
            op: 'set',
            path: [field],
            value,
          }))
          settingsService.mutate?.(ns, ops)
        } catch {}
      })
    }
  } catch {}
}

/**
 * 插件生命周期挂载入口函数
 *
 * @param ctx - Cordis 应用上下文
 * @param config - 插件持久化配置选项 (SessionStoreOptions)
 */
export function apply(ctx: any, config: SessionStoreOptions = {}): void {
  // 1. 初始化会话与令牌持久化管理器及内部握手密钥
  const store = new SessionStore(config)
  const styleStore = new StyleSnippetStore()
  styleStore.setNativeResponsiveUi(detectNativeResponsiveUi(ctx))
  const gateMiddleware = createGlobalAuthGate(store)

  // 1.1 把命令行工具落位到用户级 bin 目录（~/.local/bin）：`dsh plugin add` 只会在
  //     profile 的 node_modules/.bin 里建链接，那个目录不在 PATH，用户会遇到「未找到命令」。
  //     幂等、可自愈，失败只影响 Banner 提示，绝不影响插件启动。
  //     测试环境与 SessionStore 一样跳过，避免 node --test 写入真实 ~/.local/bin。
  const cliLauncher = isCliLauncherTestEnvironment()
    ? { ok: false, reason: 'test' }
    : ensureCliLauncher()

  // 为本次插件生命周期生成高强度握手 Secret 与内部门禁放行凭证，并绑定到底座 Server
  const gatewaySecret = generateGatewaySecret()
  const admissionSecret = generateAdmissionSecret()
  if (ctx.webServer?.server) {
    setGatewaySecret(ctx.webServer.server, gatewaySecret)
    setAdmissionSecret(ctx.webServer.server, admissionSecret)
  }

  // 2. 接入 DSH Settings 服务 (命名空间: dsh-remote-mobile)
  bindDshSettings(ctx, store)

  // 预留安全接入代理手动重试钩子（在第 6 步创建 GatewayServer 后绑定）
  let retryGatewayHandler: (() => Promise<{ ok: boolean; error?: string; errorCode?: string | null }>) | null = null

  // 3. 挂载底座 WebServer 相关的门禁拦截与路由注册
  if (ctx.webServer) {
    if (ctx.webServer.server) {
      patchHttpServerWithVirtualizer(ctx.webServer.server, gateMiddleware, store, styleStore)
    }

    // 挂载 HTML 模板层的样式与 Polyfill 注入钩子（在 Gzip 压缩前注入）
    mountIndexInjections(ctx, styleStore)

    // 注册插件专属的 HTTP & SSE API 路由。registerWebRoutes 会通过 ctx.effect
    // 收集 DSH WebServer 返回的撤销函数，保证插件重新激活/热重载时不残留路由。
    if (typeof ctx.webServer.register === 'function') {
      registerWebRoutes(
        ctx,
        createRoutes(store, styleStore, {
          retryGateway: () =>
            retryGatewayHandler
              ? retryGatewayHandler()
              : Promise.resolve({ ok: false, error: '当前运行模式未启用安全接入代理', errorCode: null }),
        })
      )
    }
  }

  // 4. 向 Cordis 容器桥接注册 remoteWebUiPairing 服务（延迟裁决：与其他远程接入
  // 类插件共存时自动让出，保证启动不冲突，详见 compat.ts）
  registerRemoteWebUiPairingBridge(ctx, store)

  // 5. 透明接管 DSH 底座 connection 鉴权服务（短路官方 Token 401 阻断）
  /**
   * connection 的提供方是**异步激活**的（内部还要 await 凭据服务与 BrowserAuth 落盘签名密钥），
   * 插件 apply 执行时该服务往往尚未注册。历史上的「只取一次 + 只挂一条 ctx.inject」
   * 会在宿主隔离作用域、注入回调异常或服务迟到就绪时永久失手——表现就是
   * DSH 0.2.2-rc.x 上「找不到服务端的 connection 服务 → /connect 始终 401 → 手机登录后连不上」。
   *
   * 现在统一交给 bindConnectionAuth：立即探测 + 动态注入 + internal/service 事件 + 有界轮询
   * 四条通道兜底，无论服务何时出现都会完成一次性幂等接管。
   */
  let resolveAttachWait: (() => void) | null = null
  let attachWaitTimer: ReturnType<typeof setTimeout> | null = null
  const clearAttachWait = () => {
    if (attachWaitTimer) {
      clearTimeout(attachWaitTimer)
      attachWaitTimer = null
    }
    if (resolveAttachWait) {
      const done = resolveAttachWait
      resolveAttachWait = null
      done()
    }
  }

  const connectionBinding = bindConnectionAuth(ctx, store, {
    server: ctx.webServer?.server,
    onAttached: (connection: any) => {
      clearAttachWait()
      const modeText =
        connection?.__dsh_rm_auth_mode__ === 'provider'
          ? '官方 connection.authentication 认证提供者已注册'
          : '官方 connection 鉴权服务已接管（官方临时 Token 401 阻断已短路）'
      ctx.logger?.info?.(`[dsh-remote-mobile] ${modeText}`)
    },
  })

  // 动态同步受信任主机到所有底层运行时（webRuntime、connection、webStartup）
  const syncTrustedHosts = (target?: any) => {
    try {
      injectTrustedHosts(target || ctx, [store.getActivePort(), 3080, 3081], store.getOptions().trustedHosts)
    } catch {}
  }
  syncTrustedHosts()

  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['webRuntime'], (runtimeCtx: any) => {
        syncTrustedHosts(runtimeCtx)
      })
    } catch {}
  }

  // 6. 探测 DSH 底座网络暴露姿态：默认 proxy；核心已对外监听时回退 direct。
  // 检测逻辑本身不抛错，异常时仍保留兜底，避免插件 apply 崩溃。
  let modeFallbackError = ''
  let detection: ReturnType<typeof detectServerMode>
  try {
    detection = detectServerMode(ctx, store.getOptions().mode, ctx.webServer?.port ?? 3080)
  } catch (err: any) {
    modeFallbackError = err?.message || String(err)
    ctx.logger?.error?.('[dsh-remote-mobile] 安全接入代理配置不可用，已回退 direct 模式:', err)
    detection = detectServerMode(ctx, 'direct', ctx.webServer?.port ?? 3080)
  }

  // proxy 是默认模式，但核心已对外监听时会回退 direct：
  // - 旧版 webserver 配置（0.0.0.0 / 具体网卡 IP）继续可用；
  // - direct + 回环核心时，外部手机无法直连，仅适合同机反向代理。
  bindDirectoryPickerRuntime(ctx, () => detection.isLoopback)
  const requestedMode = store.getOptions().mode ?? 'proxy'
  const tlsDirectFallback =
    requestedMode === 'proxy' && detection.mode === 'direct' && detection.coreProtocol === 'https:'
  const legacyDirectFallback =
    requestedMode === 'proxy' && detection.mode === 'direct' && !detection.isLoopback && !tlsDirectFallback
  const directLoopbackWarning = detection.mode === 'direct' && detection.isLoopback && !tlsDirectFallback
  const modeWarning = tlsDirectFallback
    ? '检测到底座已启用原生 HTTPS (TLS)，已自动回退 direct 模式以避免 HTTP 代理转发失败。'
    : legacyDirectFallback
      ? `检测到底座监听 ${detection.rawCoreHost}，已自动使用 direct 模式；3080 直接对外，如需 proxy 请恢复 127.0.0.1 监听。`
      : directLoopbackWarning
        ? 'direct 模式 + 回环核心：外部手机无法直连，仅适合同机反向代理。'
        : ''

  let gatewayServer: GatewayServer | null = null
  let gatewayReadyPromise: Promise<number> | null = null
  let gatewayRecoveryTimer: ReturnType<typeof setInterval> | null = null
  let disposed = false

  const clearGatewayRecoveryTimer = () => {
    if (gatewayRecoveryTimer) {
      clearInterval(gatewayRecoveryTimer)
      gatewayRecoveryTimer = null
    }
  }

  if (detection.mode === 'proxy') {
    const opts = store.getOptions()
    const targetPort = opts.proxyPort ?? 3081
    const targetHost = opts.proxyHost ?? '0.0.0.0'
    gatewayServer = new GatewayServer(
      {
        port: targetPort,
        host: targetHost,
        corePort: detection.corePort,
        coreHost: detection.coreHost,
      },
      store,
      gateMiddleware,
      ctx.logger
    )

    const onGatewayStarted = (port: number) => {
      clearGatewayRecoveryTimer()
      if (gatewayServer?.getServer()) {
        setGatewaySecret(gatewayServer.getServer(), gatewaySecret)
        setAdmissionSecret(gatewayServer.getServer(), admissionSecret)
      }
      store.setActiveGatewayInfo('proxy', port, detection.corePort, true, null, null, false)
      syncTrustedHosts()
      return port
    }

    const scheduleBackgroundRecovery = () => {
      if (disposed || gatewayRecoveryTimer || !gatewayServer) return
      // 后台低频探测（10 秒一次）：一旦 Tailscale / 虚拟网卡地址回到本机，自动重新绑定恢复，无需重启 DSH
      gatewayRecoveryTimer = setInterval(() => {
        if (disposed || !gatewayServer) {
          clearGatewayRecoveryTimer()
          return
        }
        if (gatewayServer.getStatus() === 'running') {
          clearGatewayRecoveryTimer()
          return
        }
        if (gatewayServer.getStatus() === 'starting') return
        if (!isLocalBindHostAvailable(targetHost)) return

        ctx.logger?.info?.(
          `[dsh-remote-mobile] 检测到监听地址 ${targetHost} 已就绪，正在后台自动恢复安全接入代理...`
        )
        gatewayServer
          .start({ retryOnAddrNotAvail: false })
          .then(({ port }) => {
            onGatewayStarted(port)
          })
          .catch((err: any) => {
            const code = typeof err?.code === 'string' ? err.code : gatewayServer?.getLastErrorCode() ?? null
            store.setActiveGatewayInfo(
              'proxy',
              targetPort,
              detection.corePort,
              false,
              err?.message || String(err),
              code,
              code === 'EADDRNOTAVAIL'
            )
          })
      }, 10_000)
      if (typeof (gatewayRecoveryTimer as any)?.unref === 'function') {
        ;(gatewayRecoveryTimer as any).unref()
      }
    }

    retryGatewayHandler = async () => {
      if (disposed || !gatewayServer) {
        return { ok: false, error: '插件已卸载或代理未初始化', errorCode: null }
      }
      if (gatewayServer.getStatus() === 'running') {
        return { ok: true, errorCode: null }
      }
      store.setActiveGatewayInfo('proxy', targetPort, detection.corePort, false, null, null, true)
      try {
        const { port } = await gatewayServer.start({ retryOnAddrNotAvail: false })
        onGatewayStarted(port)
        return { ok: true, errorCode: null }
      } catch (err: any) {
        const code = typeof err?.code === 'string' ? err.code : gatewayServer.getLastErrorCode() ?? null
        const willAutoRecover = code === 'EADDRNOTAVAIL'
        store.setActiveGatewayInfo(
          'proxy',
          targetPort,
          detection.corePort,
          false,
          err?.message || String(err),
          code,
          willAutoRecover
        )
        if (willAutoRecover) scheduleBackgroundRecovery()
        return { ok: false, error: err?.message || String(err), errorCode: code }
      }
    }

    // 初始标记为正在启动中
    store.setActiveGatewayInfo('proxy', targetPort, detection.corePort, false, null, null, true)

    gatewayReadyPromise = gatewayServer
      .start()
      .then(({ port }) => onGatewayStarted(port))
      .catch((err: any) => {
        const code = typeof err?.code === 'string' ? err.code : gatewayServer?.getLastErrorCode() ?? null
        const willAutoRecover = code === 'EADDRNOTAVAIL'
        store.setActiveGatewayInfo(
          'proxy',
          targetPort,
          detection.corePort,
          false,
          err?.message || String(err),
          code,
          willAutoRecover
        )
        ctx.logger?.error?.('[dsh-remote-mobile] 安全接入代理启动失败:', err)
        if (willAutoRecover) {
          ctx.logger?.warn?.(
            `[dsh-remote-mobile] 监听地址 ${targetHost} 暂不可用 (EADDRNOTAVAIL)，已启动后台自动恢复监听；地址就绪后将自动绑定，无需重启 DSH。`
          )
          scheduleBackgroundRecovery()
        }
        return targetPort
      })
  } else {
    store.setActiveGatewayInfo('direct', detection.corePort, detection.corePort, true, null, null, false)
    gatewayReadyPromise = Promise.resolve(detection.corePort)
  }

  // 7. 服务就绪时输出提示横幅与接入地址
  let printed = false
  let timer1: ReturnType<typeof setTimeout> | null = null
  let timer2: ReturnType<typeof setTimeout> | null = null

  const cleanupGateway = () => {
    if (disposed) return
    disposed = true
    clearGatewayRecoveryTimer()
    retryGatewayHandler = null
    if (timer1) {
      clearTimeout(timer1)
      timer1 = null
    }
    if (timer2) {
      clearTimeout(timer2)
      timer2 = null
    }
    if (gatewayServer) {
      clearGatewaySecret(gatewayServer.getServer())
      clearAdmissionSecret(gatewayServer.getServer())
      gatewayServer.close().catch(() => {})
    }
    const webServer =
      typeof ctx.get === 'function' ? ctx.get('webServer') : (ctx as any).webServer
    if (webServer?.server) {
      clearGatewaySecret(webServer.server)
      clearAdmissionSecret(webServer.server)
    }
    // 解绑 connection 就绪监听与轮询定时器，避免热重载后残留句柄
    clearAttachWait()
    try {
      connectionBinding.dispose()
    } catch {}
  }

  // 宿主关停时 dispose 事件可能不触发，effect 清理一定会执行（与 registerWebRoutes 保持一致）
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => cleanupGateway, 'dsh-remote-mobile:gateway-lifecycle')
  }

  // 兼容没有 ctx.effect 的旧宿主或显式卸载/重载触发的 dispose
  try {
    ctx.on?.('dispose', cleanupGateway)
  } catch {}

  const printReadyBanner = async () => {
    // 生命周期守卫：若上下文已废弃/进入 dispose，放弃回调
    if (disposed || printed) return
    printed = true

    // 等待安全接入代理就绪以获得准确的对外端口（避免端口自增探测竞态）
    try {
      if (gatewayReadyPromise) {
        await Promise.race([
          gatewayReadyPromise,
          new Promise((r) => setTimeout(r, 2000)),
        ])
      }
    } catch {}

    // 等待期间插件可能已被 dispose / 热重载；此时绝不能再 setGatewaySecret / patch / mount
    if (disposed) return

    try {
      // 先完成受信任主机同步、官方响应式能力复查与底层门禁补挂，避免被 connection 等待窗口推迟
      styleStore.setNativeResponsiveUi(detectNativeResponsiveUi(ctx))
      syncTrustedHosts()
      const webServer = typeof ctx.get === 'function' ? ctx.get('webServer') : ctx.webServer
      if (webServer?.server) {
        setGatewaySecret(webServer.server, gatewaySecret)
        setAdmissionSecret(webServer.server, admissionSecret)
        patchHttpServerWithVirtualizer(webServer.server, gateMiddleware, store, styleStore)
        mountIndexInjections(ctx, styleStore)
      }

      // connection 服务是异步激活的：先主动探测一次；若尚未就绪则用可立即唤醒且 unref 的短暂窗口等待，
      // 避免把「稍晚就绪」误报成「接管失败」，同时不阻塞宿主优雅退出
      connectionBinding.tryAttach()
      if (!connectionBinding.isAttached() && !disposed) {
        await new Promise<void>((resolve) => {
          resolveAttachWait = resolve
          attachWaitTimer = setTimeout(() => {
            attachWaitTimer = null
            if (resolveAttachWait === resolve) resolveAttachWait = null
            resolve()
          }, 1500)
          if (typeof (attachWaitTimer as any)?.unref === 'function') {
            (attachWaitTimer as any).unref()
          }
        })
        if (disposed) return
        connectionBinding.tryAttach()
      }

      const opts = store.getOptions()
      const tsIp = getLocalTailscaleIp()
      const lanIp = getLocalLanIp(opts.preferredLanInterface)
      const activePort = store.getActivePort()
      const activeMode = store.getActiveMode()
      const corePort = store.getCorePort()
      const coreHost = detection.coreHost
      const proxyHost = opts.proxyHost ?? '0.0.0.0'
      const proxyStatus = store.getGatewayStatus()

      const versionLabel = pluginVersion ? `v${pluginVersion}` : 'unknown'
      const coreLabel = detection.isLoopback ? '回环' : '对外监听'
      const modeLabel =
        activeMode === 'proxy'
          ? 'proxy（默认）'
          : legacyDirectFallback
            ? 'direct（旧配置回退）'
            : 'direct（显式配置）'

      const divider = '─'.repeat(72)
      const connectionAuthAttached = connectionBinding.isAttached()
      console.log(`\n┌${divider}`)
      console.log(
        connectionAuthAttached
          ? `│ [dsh-remote-mobile] ${versionLabel} 官方临时 Token 鉴权已接管，PC/移动端访问无需携带官方token`
          : `│ [dsh-remote-mobile] ${versionLabel} ⚠️ 官方临时 Token 鉴权接管未完成（将持续重试至 30s），请检查 DSH 版本或启动日志`
      )
      console.log(`│ DSH 核心: ${detection.rawCoreHost}:${corePort} (${coreLabel})`)
      console.log(`│ 运行模式: ${modeLabel}`)
      // 命令行工具落位情况：让「一行安装」后无需再手工配 PATH
      console.log(`│ ${describeCliLauncher(cliLauncher)}`)
      if (modeFallbackError) {
        console.log(`│ ⚠️ 安全接入代理配置不可用，已回退 direct 模式: ${modeFallbackError}`)
      }
      if (modeWarning) {
        console.log(`│ ⚠️ ${modeWarning}`)
      }

      if (activeMode === 'proxy') {
        if (proxyStatus.running) {
          console.log(`│ 安全接入代理已激活 (${proxyHost}:${activePort} -> ${coreHost}:${corePort})`)
          console.log(`│ 手机/远程设备请访问安全接入代理地址:`)
          if (lanIp && lanIp !== '127.0.0.1') {
            console.log(`│   • 局域网:     http://${lanIp}:${activePort} (同 Wi-Fi 局域网直连)`)
          }
          if (tsIp) {
            console.log(`│   • 虚拟私网:   http://${tsIp}:${activePort} (Tailscale 私网异地直连)`)
          }
          console.log(`│ 电脑本机浏览器访问控制台:`)
          console.log(`│   • 核心直连:   http://127.0.0.1:${corePort}`)
          if (proxyHost === '0.0.0.0' || proxyHost === '::' || proxyHost === '127.0.0.1' || proxyHost === 'localhost') {
            const localProxyHost = proxyHost === '::' ? '[::1]' : '127.0.0.1'
            console.log(`│   • 代理入口:   http://${localProxyHost}:${activePort}`)
            console.log(`│     本机直连不校验配对码/长期密码`)
          }
        } else if (proxyStatus.retrying && !proxyStatus.error) {
          console.log(`│ ⏳ 安全接入代理正在等待监听地址 ${proxyHost}:${opts.proxyPort ?? 3081} 就绪并自动重试...`)
          console.log(`│ 电脑本机浏览器仍可直接访问:`)
          console.log(`│   • 本机回环:   http://127.0.0.1:${corePort}`)
        } else {
          console.log(`│ ⚠️ 安全接入代理未成功启动: ${proxyStatus.error || '端口占用'}`)
          if (proxyStatus.errorCode === 'EADDRNOTAVAIL') {
            console.log(`│ 监听地址 ${proxyHost} 当前未分配到本机网卡，后台将每 10 秒自动检测并恢复，无需重启 DSH`)
          } else {
            console.log(`│ 外部手机设备当前暂时无法连接，请检查 ${opts.proxyPort ?? 3081} 端口占用`)
          }
          console.log(`│ 电脑本机浏览器仍可直接访问:`)
          console.log(`│   • 本机回环:   http://127.0.0.1:${corePort}`)
        }
      } else {
        console.log(`│ 直连模式已启用（无独立安全接入代理），支持手机浏览器访问:`)
        console.log(`│   • 本机回环:   http://127.0.0.1:${corePort}`)
        if (lanIp && lanIp !== '127.0.0.1') {
          console.log(`│   • 局域网:     http://${lanIp}:${corePort} (同 Wi-Fi 局域网直连)`)
        }
        if (tsIp) {
          console.log(`│   • 虚拟私网:   http://${tsIp}:${corePort} (Tailscale 私网异地直连)`)
        }
      }

      const dirPickerStatus = getDirectoryPickerStatus()
      if (dirPickerStatus.needsWarning) {
        console.log(`│ ⚠️ 移动端选目录提示: 当前未开启网页内目录选择器，手机点「选择文件夹」会在电脑弹窗`)
        console.log(`│   可在 Web「设置」->「远程与移动端」顶部一键开启网页目录选择器`)
      }

      console.log(`│ 访问与配置说明:`)
      console.log(`│   - 手机/远程设备打开对应地址即可直接访问`)
      console.log(`│   - 在本机打开 Web 界面 ->「设置」->「远程与移动端」进行安全管理:`)
      console.log(`│     可开启免密直连(局域网/Tailscale)、查看 6 位临时配对码或设置长期密码`)
      console.log(`│   - 高级接入参数: settings.json 中的 mode / proxyPort / proxyHost / trustedHosts`)
      console.log(`│     修改后需要重启 DSH`)
      console.log(`│   - 项目文档:   https://github.com/IceApriler/dsh-remote-mobile`)
      console.log(`└${divider}\n`)

      ctx.logger?.info?.(`[dsh-remote-mobile] 移动端远程控制与安全门禁已激活 (运行模式: ${activeMode}, 对外端口: ${activePort})`)
      if (tsIp) {
        ctx.logger?.info?.(`[dsh-remote-mobile] Tailscale 地址: http://${tsIp}:${activePort} (免密直连: ${opts.allowTailscale ? '已开启' : '已关闭'})`)
      }
    } catch (e) {
      // 上下文若在并发或极端时序下重载，静默退出，防止未捕获异常导致主进程崩溃
    }
  }

  // 1) 优先在 loader 插件树就绪后紧跟官方提示打印
  try {
    const loader = typeof ctx.get === 'function' ? ctx.get('loader') : undefined
    const settled = loader?.await?.()
    if (settled && typeof settled.then === 'function') {
      settled.then(() => {
        timer1 = setTimeout(printReadyBanner, 120)
      }).catch((e: any) => {
        ctx.logger?.debug?.('[dsh-remote-mobile] loader await 异常:', e)
      })
    }
  } catch (e) {
    ctx.logger?.debug?.('[dsh-remote-mobile] 获取 loader 失败:', e)
  }

  // 2) 兜底定时器（避免无 loader 环境时不输出）
  timer2 = setTimeout(printReadyBanner, 1500)
}

// 导出所有子模块类型与核心工具
export * from './auth/tailscale.js'
export * from './auth/token.js'
export * from './auth/gate.js'
export * from './routes/api.js'
export * from './bridge/compat.js'
export * from './bridge/directory-picker.js'
export * from './styles/style-snippets.js'
export * from './gateway/detector.js'
export * from './gateway/server.js'

