/**
 * 远程移动端接入底座兼容性与上下文虚拟化桥接层 (Bridge & Compatibility Virtualizer)
 *
 * 【设计职责】
 * 本模块集中封装所有针对 DSH 底座及第三方生态插件（如 @linxin666/dsh-ssh, @linxin666/dsh-pet, @linxin666/dsh-client-ui-task-board 等）
 * 的兼容性支持逻辑与网络上下文虚拟化代理，主要包含三大核心能力：
 *
 * 1. 【前端安全上下文 Polyfill 物理注入 (Crypto Polyfill Injection)】：
 *    - 解决现代浏览器在非安全上下文（HTTP + 外部 IP，如 Tailscale/局域网）下禁用 window.crypto.randomUUID() 的规范限制；
 *    - 在服务端通过 HTML <head> 顶部首行注入 Polyfill 脚本，确保在所有业务与核心 RPC 客户端执行前 100% 就绪。
 *
 * 2. 【底层 HTTP 门禁劫持与回环上下文虚拟化 (Loopback Context Virtualizer)】：
 *    - 挂载全链路 HTTP 门禁中间件，对未授权请求实施 302 重定向到 /auth 或 401 拦截；
 *    - 对通过认证（已扫码配对 / 长期密码 / 免密直连）的外部请求，在进入下游各业务插件前，
 *      统一将 Host、Origin、Socket RemoteAddress 及 Sec-Fetch-Site 规范化虚拟为 127.0.0.1 回环特征，
 *      解除底层 WebServer 的 DNS-Rebinding 阻断以及第三方插件写死的 loopback-only 403 限制；
 *    - 本机回环 socket（127.0.0.1 / ::1）不做上述洗白：保留原始 Host / Origin / Sec-Fetch-Site，
 *      让下游自身的同源与 DNS-Rebinding 校验继续生效，阻断恶意网页借道本机发起的跨站写攻击。
 *
 * 3. 【移动端样式片段注入 (Mobile Style Snippets Injection)】：
 *    - 在网关响应层按 User-Agent 判定移动端，向主工作区 index.html 与 /auth 登录页
 *      注入可拼装去重的 CSS 片段（内置预设 + 用户自定义，见 styles/style-snippets.ts），
 *      并给 <html> 打上 data-dsh-mobile 标记供样式选择器使用。
 *
 * 4. 【Cordis 服务桥接 (remoteWebUiPairing Bridge)】：
 *    - 以标准 Cordis Service 模式向全局暴露 remoteWebUiPairing 服务；
 *    - 该名称是远程/Web 接入类插件的通用共享服务名，可能与其他同类插件冲突，
 *      采用「延迟裁决」策略：等待激活窗口结束后检测服务名归属，
 *      已被占用则主动让出并置冲突标记（设置页展示警示横幅），无人注册才接管；
 *    - 判定基于 Cordis 公开运行时结构（服务占用 + fiber 运行态），不针对特定插件；
 *    - 保证与其他远程接入类插件共存时必定可以正常启动（不再触发整树回滚致命错误）。
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import net from 'node:net'
import { timingSafeEqual } from 'node:crypto'
import zlib from 'node:zlib'
import type { SessionStore } from '../auth/token.js'
import {
  getPhysicalSocketIp,
  getClientIp,
  isTailscaleIp,
  isLanIp,
  isLoopbackIp,
  getAllNetworkIps,
} from '../auth/tailscale.js'
import { markLocalOperatorRequest, clearLocalOperatorRequest } from '../auth/local-operator.js'
import {
  ADMISSION_HEADER_NAME,
  getGatewaySecret,
  getAdmissionSecret,
  safeCompareSecret,
} from '../gateway/secret.js'
import {
  extractBareHostname,
  extractPortString,
  isLoopbackRequest,
  isTrustedHost,
  hasCrossSiteSignal,
  getRequestProtocol,
} from '../auth/gate.js'
export { extractBareHostname, extractPortString }

import {
  isMobileUserAgent,
  applyDataMobileAttr,
  buildMobileStyleTag,
  type StyleSnippetStore,
} from '../styles/style-snippets.js'

/**
 * 注入到 index.html <head> 最前列的 Polyfill 脚本代码片段
 * 针对非安全上下文（HTTP + 外部 IP）提供轻量高精度的 UUID v4 生成能力
 */
export const CRYPTO_POLYFILL_SNIPPET = `
(function() {
  if (typeof window !== "undefined") {
    if (!window.crypto) window.crypto = {};
    if (typeof window.crypto.randomUUID !== "function") {
      window.crypto.randomUUID = function() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
          var r = Math.random() * 16 | 0;
          var v = c === 'x' ? r : (r & 0x3 | 0x8);
          return v.toString(16);
        });
      };
    }
  }
})();
`

/**
 * 注入到 index.html <head> 最前列的 Clipboard API Polyfill 脚本
 * 针对非安全上下文（HTTP + 外部 IP，如 Tailscale / 局域网）下
 * navigator.clipboard 为 undefined 的场景：提供 execCommand('copy') 降级实现，
 * 避免官方 bundle 直接调用 navigator.clipboard.writeText 时抛
 * "Cannot read properties of undefined (reading 'writeText')" 崩溃。
 * 原生可用时不做任何替换。
 */
export const CLIPBOARD_POLYFILL_SNIPPET = `
(function() {
  if (typeof navigator === "undefined") return;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") return;
    var writeText = function(text) {
      try {
        var ta = document.createElement('textarea');
        ta.value = String(text == null ? '' : text);
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));
      } catch (err) {
        return Promise.reject(err);
      }
    };
    var readText = function() {
      return Promise.reject(new Error('clipboard readText is not supported in insecure context'));
    };
    try {
      if (!navigator.clipboard) navigator.clipboard = {};
      if (typeof navigator.clipboard.writeText !== "function") navigator.clipboard.writeText = writeText;
      if (typeof navigator.clipboard.readText !== "function") navigator.clipboard.readText = readText;
    } catch (err) {
      try {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: writeText, readText: readText },
          configurable: true,
        });
      } catch (err2) {}
    }
  } catch (err) {}
})();
`

/**
 * 注入到 index.html <head> 最前列的生态插件 remote-web-ui 移动端冲突防护脚本
 * 写入 sessionStorage 'dsh-remote-force-desktop' = '1'，触发对方内置的强制桌面跳过机制，
 * 避免生态插件重复渲染小鲸鱼按钮 (#dshRemoteWhale) 以及引发手势拦截冲突
 */
export const FORCE_DESKTOP_SUPPRESSION_SNIPPET = `
(function() {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.setItem('dsh-remote-force-desktop', '1');
    }
  } catch (e) {}
})();
`

/**
 * 注入到 index.html 的移动端悬浮入口拖拽与位置记忆脚本
 * 允许用户在移动端上下随心拖动左上角入口把手，避免遮挡聊天内容，并自动保存位置
 */
export const DRAGGABLE_NAV_SNIPPET = `
(function() {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  /* ===== 防误收起守卫 =====
   * 第三方生态插件（如 @linxin666/dsh-web-ui-all 的移动端抽屉增强）会在用户点击
   * 侧边栏条目（role=treeitem）后，于下一帧程序化点击「收起侧边栏」按钮自动收回抽屉。
   * 该判定无法区分「选中条目回主区」与「点击条目内的次级操作图标」（更多操作 ⋯ /
   * 展开箭头等），导致后者抽屉被误关。
   * 这里记录最近一次对条目内任意部位（项目名称主体 / 次级按钮 / 箭头图标）的触摸时间，
   * 并包装 HTMLButtonElement.prototype.click：短时间窗口内的程序化收起调用直接忽略。
   * 覆盖条目主体是为了让选中高亮后浮现的展开/收起箭头与新增/更多操作图标有足够的
   * 停留操作时间；用户真实点击收起按钮（浏览器合成事件不走 prototype.click）与
   * 点击抽屉外暗处收起的官方行为均不受影响。 */
  if (!window.__dshRmAntiCollapseInstalled__) {
    window.__dshRmAntiCollapseInstalled__ = true;
    var lastEntryTapAt = 0;
    document.addEventListener('pointerdown', function (e) {
      try {
        var t = e.target;
        if (!t || !t.closest) return;
        if (!t.closest('[data-pane="sidebar"], [class*="_sidebarCol"]')) return;

        // 会话条目（_sessionRow）除操作按钮（_rowActions/button等）以外的主体点击：
        // 用户意在进入/切换会话并查看正文，不拦截程序化收起（放行自动回主区）
        var isSessionRow = t.closest('[class*="_sessionRow"]');
        var isActionOrToggle = t.closest('[class*="_rowActions"], [class*="_chevron"], [class*="_arrow"], button, [role="button"]');
        if (isSessionRow && !isActionOrToggle) {
          lastEntryTapAt = 0;
          return;
        }

        var entry = t.closest('[role="treeitem"], [data-dsh-part="sidebar-entry"]');
        if (!entry) return;
        lastEntryTapAt = Date.now();
      } catch (err) {}
    }, { capture: true, passive: true });

    var protoClick = HTMLButtonElement.prototype.click;
    HTMLButtonElement.prototype.click = function () {
      try {
        var isSidebarToggle =
          this.matches('[data-dsh-responsive-part="sidebar-toggle"]') ||
          /收起侧边栏|Collapse sidebar|Open sidebar/i.test(this.getAttribute('aria-label') || '');
        if (isSidebarToggle && Date.now() - lastEntryTapAt < 900) {
          return; // 吞掉紧随工作区/操作控件点击之后的程序化收起
        }
      } catch (err) {}
      return protoClick.apply(this, arguments);
    };
  }

  function initDraggableNav() {
    var logoRow = document.querySelector('[data-pane="sidebar"] [class*="_logoRow"], [class*="_sidebarCol"] [class*="_logoRow"]');
    if (!logoRow || logoRow.__dsh_drag_init__) return;
    logoRow.__dsh_drag_init__ = true;

    var savedTop = localStorage.getItem('dsh_mobile_nav_top');
    if (savedTop && !isNaN(Number(savedTop))) {
      var topVal = Math.max(10, Math.min(window.innerHeight - 60, Number(savedTop)));
      logoRow.style.setProperty('top', topVal + 'px', 'important');
    }

    var startY = 0;
    var initialTop = 0;
    var isDragging = false;
    var hasMoved = false;

    function onTouchStart(e) {
      var sidebar = document.querySelector('[data-pane="sidebar"], [class*="_sidebarCol"]');
      if (sidebar && !sidebar.querySelector('[class*="_collapsed"]')) return;

      var touch = e.touches ? e.touches[0] : e;
      startY = touch.clientY;
      var rect = logoRow.getBoundingClientRect();
      initialTop = rect.top;
      isDragging = true;
      hasMoved = false;
    }

    function onTouchMove(e) {
      if (!isDragging) return;
      var touch = e.touches ? e.touches[0] : e;
      var deltaY = touch.clientY - startY;

      if (!hasMoved && Math.abs(deltaY) > 5) {
        hasMoved = true;
      }

      if (hasMoved) {
        if (e.cancelable) e.preventDefault();
        var newTop = initialTop + deltaY;
        var minTop = 10;
        var maxTop = window.innerHeight - 56;
        newTop = Math.max(minTop, Math.min(maxTop, newTop));
        logoRow.style.setProperty('top', newTop + 'px', 'important');
      }
    }

    function onTouchEnd(e) {
      if (!isDragging) return;
      isDragging = false;
      if (hasMoved) {
        e.preventDefault();
        e.stopPropagation();
        var currentRect = logoRow.getBoundingClientRect();
        try {
          localStorage.setItem('dsh_mobile_nav_top', String(Math.round(currentRect.top)));
        } catch (err) {}
      }
    }

    logoRow.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { capture: true });

    logoRow.addEventListener('mousedown', onTouchStart);
    window.addEventListener('mousemove', onTouchMove);
    window.addEventListener('mouseup', onTouchEnd, { capture: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDraggableNav);
  } else {
    initDraggableNav();
  }
  setInterval(initDraggableNav, 800);
})();
`

/**
 * 注入到 index.html 的移动端抽屉「点外部收起」脚本
 *
 * 【设计职责】
 * 仅当 @linxin666/dsh-web-ui-all 未启用时生效——web-ui 已自带 installMobileSidebarDismiss，
 * 本脚本通过检测 style[data-dsh-compat="responsive"] 动态让位，绝不与 web-ui 叠加双份收起逻辑。
 *
 * 定位全部基于官方 CSS Modules 稳定后缀（_frame / _sidebarCol / _toggle，前缀 hash 随机、
 * 后缀稳定），不依赖 web-ui 注入的 data-pane / data-dsh-frame 属性，因此装/不装 web-ui
 * 两种环境行为一致。折叠状态沿用官方写入的 data-sidebar-collapsed 属性。
 */
export const MOBILE_DISMISS_SNIPPET = `
(function() {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  var frameSelector = '[class*="_frame"]';
  var sidebarSelector = '[class*="_sidebarCol"]';

  function webUiOwnsDrawer() {
    if (document.querySelector('style[data-dsh-compat="responsive"]')) return true;
    // DSH 0.2.3+ 官方 ui-sidebar 在 <768px 视口下已原生提供抽屉与点击蒙层收起，自动让位避免重复触发
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 767px)').matches &&
      document.querySelector('[data-sidebar-scrollport]')
    ) {
      return true;
    }
    return false;
  }

  function findToggle(frame) {
    return frame.querySelector('[class*="_toggle"]') ||
      Array.prototype.filter.call(frame.querySelectorAll('button'), function (b) {
        return /收起侧边栏|Collapse sidebar|Open sidebar/i.test(b.getAttribute('aria-label') || '');
      })[0] || null;
  }

  function install(frame) {
    if (frame.__dshRmDismissInstalled__) return;
    frame.__dshRmDismissInstalled__ = true;
    var raf = 0;

    frame.addEventListener('click', function (event) {
      try {
        // web-ui 可能运行中才注入 responsive style：每次事件都复查，动态让位
        if (webUiOwnsDrawer()) return;
        var target = event.target;
        if (!target || !(target instanceof Element)) return;
        if (typeof window.matchMedia !== 'function' || !window.matchMedia('(max-width: 900px)').matches) return;
        var sidebar = frame.querySelector(sidebarSelector);
        var toggle = findToggle(frame);
        if (!sidebar || !toggle) return;

        // 抽屉展开时点击正文（sidebar 外）→ 触发官方收起按钮，并拦截被吞掉的点击；
        // 找不到收起按钮时上面已 return，绝不误拦正文交互；
        // 增加对 sidebar 内部 _collapsed 的状态校验，双重保证仅在侧边栏真正展开时才拦截正文点击
        var isSidebarOpen = !frame.hasAttribute('data-sidebar-collapsed') && !sidebar.querySelector('[class*="_collapsed"]');
        if (isSidebarOpen && !sidebar.contains(target)) {
          event.preventDefault();
          event.stopPropagation();
          toggle.click();
          return;
        }
        // 点击侧边栏内次级操作图标（更多操作 ⋯ / 展开箭头等）、工作区行（_projectRow）或原生切换按钮 → 不收起抽屉
        if (target.closest('[class*="_toggle"], [class*="_rowActions"], [class*="_projectRow"], [class*="_chevron"], [class*="_arrow"], button, [role="button"]')) return;
        // 点击会话条目（_sessionRow）主体（选中会话后回主区）→ 下一帧程序化收起
        if (!target.closest('[class*="_sessionRow"], [role="treeitem"], [data-dsh-part="sidebar-entry"]')) return;
        if (raf !== 0) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () {
          raf = 0;
          if (!frame.hasAttribute('data-sidebar-collapsed')) toggle.click();
        });
      } catch (err) {}
    }, true);
  }

  function ensure() {
    if (webUiOwnsDrawer()) return;
    var frame = document.querySelector(frameSelector);
    if (frame) install(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensure);
  } else {
    ensure();
  }
  setInterval(ensure, 800);
})();
`

/** DSH 0.2.3+ 官方响应式 UI 模块标识（存在且未禁用时说明官方已提供原生移动端侧边栏抽屉） */
export const NATIVE_RESPONSIVE_UI_ID = 'ui-responsive'
export const NATIVE_RESPONSIVE_UI_PKG = '@deepseek-ai/dsh-client-ui-responsive'

/**
 * 探测宿主 DSH 是否已激活官方响应式 UI 模块（@deepseek-ai/dsh-client-ui-responsive）。
 * 仅依赖 Cordis loader 公开 entries 结构，不依赖脆弱的版本号解析：
 * - DSH 0.2.3+ 默认挂载 ui-responsive → 返回 true（插件自动让出旧版侧边栏抽屉覆写）；
 * - DSH 0.1.7 ~ 0.2.2 无该模块 → 返回 false（完整保留插件侧边栏抽屉覆写）。
 */
export function detectNativeResponsiveUi(ctx: any): boolean {
  try {
    const loader = typeof ctx?.get === 'function' ? ctx.get('loader') : undefined
    if (!loader || typeof loader.entries !== 'function') return false
    for (const entry of loader.entries()) {
      try {
        if (entry?.disabled) continue
        const id = typeof entry?.id === 'string' ? entry.id : ''
        const pkgName = typeof entry?.options?.name === 'string' ? entry.options.name : ''
        if (id === NATIVE_RESPONSIVE_UI_ID || pkgName === NATIVE_RESPONSIVE_UI_PKG) {
          return true
        }
      } catch {}
    }
  } catch {}
  return false
}

export interface InjectHtmlPayloadOptions {
  /** 是否跳过旧版侧边栏抽屉交互脚本（DRAGGABLE_NAV_SNIPPET / MOBILE_DISMISS_SNIPPET） */
  skipSidebarScripts?: boolean
}

/**
 * 向 HTML 文档的 <head> 顶部安全注入样式片段与 Polyfill 脚本（自带幂等防重守卫）
 *
 * @param html - 待注入的原始 HTML 字符串
 * @param isMobile - 是否为移动端（用于追加 data-dsh-mobile 标记）
 * @param mobileStyleCss - 动态收集的样式片段 CSS（支持按视口宽度生效）
 * @param options - 可选控制项（如新版官方原生抽屉存在时跳过旧版抽屉脚本）
 */
export function injectHtmlPayload(
  html: string,
  isMobile: boolean = false,
  mobileStyleCss: string = '',
  options: InjectHtmlPayloadOptions = {}
): string {
  if (!html || !html.includes('<head>')) return html

  let result = html
  if (isMobile) {
    result = applyDataMobileAttr(result)
  }

  // 1. 样式片段覆写（按视口宽度生效，优先且幂等）
  if (mobileStyleCss && !result.includes('id="dsh-remote-mobile-style-snippets"')) {
    result = result.replace('<head>', `<head>${buildMobileStyleTag(mobileStyleCss)}`)
  }

  // 2. 悬浮把手拖拽脚本 & 移动端抽屉「点外部收起」脚本（仅在旧版无官方原生抽屉时注入）
  if (!options.skipSidebarScripts) {
    if (!result.includes('id="dsh-draggable-nav"')) {
      result = result.replace('<head>', `<head><script id="dsh-draggable-nav">${DRAGGABLE_NAV_SNIPPET}</script>`)
    }
    if (!result.includes('id="dsh-mobile-dismiss"')) {
      result = result.replace('<head>', `<head><script id="dsh-mobile-dismiss">${MOBILE_DISMISS_SNIPPET}</script>`)
    }
  }

  // 4. 非安全上下文 Crypto Polyfill 脚本
  if (!result.includes('id="dsh-crypto-polyfill"')) {
    result = result.replace('<head>', `<head><script id="dsh-crypto-polyfill">${CRYPTO_POLYFILL_SNIPPET}</script>`)
  }

  // 5. 非安全上下文 Clipboard Polyfill 脚本
  if (!result.includes('id="dsh-clipboard-polyfill"')) {
    result = result.replace('<head>', `<head><script id="dsh-clipboard-polyfill">${CLIPBOARD_POLYFILL_SNIPPET}</script>`)
  }

  // 6. 桌面端全家桶冲突防护脚本
  if (!result.includes('id="dsh-force-desktop-suppression"')) {
    result = result.replace('<head>', `<head><script id="dsh-force-desktop-suppression">${FORCE_DESKTOP_SUPPRESSION_SNIPPET}</script>`)
  }

  return result
}

/**
 * 挂载底层 http.Server 门禁劫持与回环上下文虚拟化代理
 * 
 * @param server - 底层 Node.js http.Server 实例
 * @param gateMiddleware - 全局安全门禁拦截器函数
 * @param store - 会话与配置管理器实例
 * @param styleStore - 样式片段管理器实例
 */
export function patchHttpServerWithVirtualizer(
  server: any,
  gateMiddleware: (req: IncomingMessage, res: ServerResponse, next?: () => void) => boolean,
  _store: SessionStore,
  styleStore?: StyleSnippetStore,
): void {
  if (!server || server.__dsh_tailscale_gate_patched__) return
  server.__dsh_tailscale_gate_patched__ = true

  // 复制并清空原有 request 事件监听器列表，确保门禁成为全链路首道关卡
  const originalListeners = server.listeners('request').slice(0)
  server.removeAllListeners('request')

  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    // -1. 入口处立即保存并剥离内部放行凭证头，防止任何外部客户端伪造
    const incomingAdmittedHeader = req.headers[ADMISSION_HEADER_NAME]
    delete req.headers[ADMISSION_HEADER_NAME]

    // 0. 移动端判定（UA）与样式片段收集。
    // 样式注入与 UA 无关：collectCss() 产出按【视口宽度档】包装的 CSS
    // （mobileEnabled → @media (max-width:900px) 窄屏生效；pcEnabled → @media (min-width:901px) 宽屏生效），
    // 因此 PC 浏览器拉小窗口时移动端样式同样生效。isMobile 仍用于 data-dsh-mobile 标记与拖拽脚本注入。
    const userAgent = req.headers['user-agent'] || ''
    const isMobile = isMobileUserAgent(userAgent)
    const mobileStyleCss = styleStore ? styleStore.collectCss() : ''
    const skipSidebarScripts = Boolean(styleStore?.isNativeResponsiveUi())

    // 0. 优先在 Socket 首道关卡记录未经虚拟化篡改的真实客户端物理 IP (防止 Keep-Alive 连接复用污染)
    if (req.socket && !(req.socket as any).__dsh_real_remote_address__) {
      (req.socket as any).__dsh_real_remote_address__ = req.socket.remoteAddress
    }

    // 1. 响应层拦截：在主文档 index.html 响应流中注入样式片段与 Polyfill 脚本
    const originalEnd = res.end
    let isHtml = false

    res.writeHead = ((origWriteHead: any) => {
      return function(this: ServerResponse, statusCode: number, ...args: any[]) {
        const headers = args.find((a) => typeof a === 'object' && a !== null) || {}
        const contentType = this.getHeader('content-type') || headers['content-type'] || headers['Content-Type'] || ''
        if (String(contentType).includes('text/html')) {
          isHtml = true
        }
        return (origWriteHead as any).apply(this, [statusCode, ...args])
      }
    })(res.writeHead)

    res.end = function(this: ServerResponse, chunk?: any, ...args: any[]) {
      const currentCt = this.getHeader?.('content-type') || this.getHeader?.('Content-Type') || ''
      const shouldInject = isHtml || String(currentCt).includes('text/html')
      const contentEncoding = String(this.getHeader?.('content-encoding') || this.getHeader?.('Content-Encoding') || '').toLowerCase()

      // 是否实际改写了响应体（注入会改变 body 字节长度）
      let injected = false

      if (shouldInject && chunk) {
        if (typeof chunk === 'string' && chunk.includes('<head>')) {
          const updated = injectHtmlPayload(chunk, isMobile, mobileStyleCss, { skipSidebarScripts })
          if (updated !== chunk) {
            chunk = updated
            injected = true
          }
        } else if (Buffer.isBuffer(chunk)) {
          // 判定是否经过压缩：Gzip (Magic Number 0x1f 0x8b) 或 Deflate
          const isGzip = contentEncoding.includes('gzip') || (chunk.length >= 2 && chunk[0] === 0x1f && chunk[1] === 0x8b)
          const isDeflate = contentEncoding.includes('deflate')

          if (isGzip) {
            try {
              const decompressed = zlib.gunzipSync(chunk).toString('utf8')
              if (decompressed.includes('<head>')) {
                const updated = injectHtmlPayload(decompressed, isMobile, mobileStyleCss, { skipSidebarScripts })
                if (updated !== decompressed) {
                  chunk = zlib.gzipSync(Buffer.from(updated, 'utf8'))
                  injected = true
                }
              }
            } catch {}
          } else if (isDeflate) {
            try {
              const decompressed = zlib.inflateSync(chunk).toString('utf8')
              if (decompressed.includes('<head>')) {
                const updated = injectHtmlPayload(decompressed, isMobile, mobileStyleCss, { skipSidebarScripts })
                if (updated !== decompressed) {
                  chunk = zlib.deflateSync(Buffer.from(updated, 'utf8'))
                  injected = true
                }
              }
            } catch {}
          } else {
            // 普通未压缩 Buffer
            const str = chunk.toString('utf8')
            if (str.includes('<head>')) {
              const updated = injectHtmlPayload(str, isMobile, mobileStyleCss, { skipSidebarScripts })
              if (updated !== str) {
                chunk = Buffer.from(updated, 'utf8')
                injected = true
              }
            }
          }
        }
      }

      // 长度防截断守卫：仅当头部尚未发出时移除显式的 Content-Length，
      // 让 Node 按最终 body 重新计算长度或转为分块传输
      if (injected && !(this as any).headersSent) {
        try {
          if (typeof this.removeHeader === 'function') {
            this.removeHeader('content-length')
            this.removeHeader('Content-Length')
          }
        } catch {}
      }
      return (originalEnd as any).apply(this, [chunk, ...args])
    }

    // 1.5 在门禁判定前校验受信网关 Secret。
    // 网关转发请求同样来自物理回环，且带有 X-Forwarded-*，不能仅凭 Host/Forwarded
    // 把它误判为同机反向代理；这里用 Secret 打上受信标记，供 isLoopbackRequest 识别。
    try {
      const trustSocketIp = getPhysicalSocketIp(req)
      const trustIsLoopback = trustSocketIp === '127.0.0.1' || trustSocketIp === '::1'
      const trustSecret = getGatewaySecret(server)
      if (
        trustIsLoopback &&
        trustSecret &&
        safeCompareSecret(req.headers['x-dsh-gateway-secret'], trustSecret)
      ) {
        ;(req as any).__dsh_rm_trusted_gateway__ = true
      }
    } catch {}

    // 2. 请求层门禁判定与上下文虚拟化
    const allowed = gateMiddleware(req, res, () => {
      // 物理 Socket 连接真实 IP（严格取底层物理连接，仅去除 ::ffff: 前缀，绝不受任何头篡改）
      const physicalSocketIp = getPhysicalSocketIp(req)
      const isLoopbackSocket = physicalSocketIp === '127.0.0.1' || physicalSocketIp === '::1' || physicalSocketIp === 'localhost'

      // 网关受信密钥核验：仅当底层物理连接为本地回环且 Secret 比对一致时，才采纳网关上报的有效真实客户端 IP
      const currentSecret = getGatewaySecret(server)
      const candidateSecret = req.headers['x-dsh-gateway-secret']
      const candidateRealIp = req.headers['x-dsh-real-ip']
      const candidateIpStr = Array.isArray(candidateRealIp) ? candidateRealIp[0] : candidateRealIp

      const trustedGateway =
        isLoopbackSocket &&
        Boolean(currentSecret) &&
        safeCompareSecret(candidateSecret, currentSecret)

      let effectiveClientIp = physicalSocketIp
      if (
        trustedGateway &&
        typeof candidateIpStr === 'string' &&
        candidateIpStr.trim() !== '' &&
        net.isIP(candidateIpStr.replace(/^::ffff:/, '').trim()) !== 0
      ) {
        effectiveClientIp = candidateIpStr.replace(/^::ffff:/, '').trim()
      } else if (isLoopbackSocket && !isLoopbackRequest(req)) {
        // 同机反向代理：物理来源是 127，但 Host/Forwarded 表明是外部流量；
        // 采用代理透传的 X-Forwarded-For 首个合法 IP，恢复防暴破/审计真实来源。
        const rawXff = req.headers['x-forwarded-for']
        const value = Array.isArray(rawXff) ? rawXff[0] : rawXff
        if (typeof value === 'string') {
          const first = value.split(',')[0].trim().replace(/^::ffff:/, '')
          if (net.isIP(first)) effectiveClientIp = first
        }
      } else if (!isLoopbackSocket && req.headers['x-forwarded-for']) {
        // 反向代理位于 LAN/Tailscale 网段：同样使用代理透传的真实 IP
        const rawXff = req.headers['x-forwarded-for']
        const value = Array.isArray(rawXff) ? rawXff[0] : rawXff
        if (typeof value === 'string') {
          const first = value.split(',')[0].trim().replace(/^::ffff:/, '')
          if (net.isIP(first)) effectiveClientIp = first
        }
      }

      // 内部真实 IP 头始终写入（供本插件审计与路由层 getRealClientIp 读取）
      req.headers['x-dsh-real-ip'] = effectiveClientIp

      // 本机操作者标记：必须在这里完成物理 socket、网关 Secret 与反代头校验后再写入。
      // 受信网关与同机反向代理的物理连接同样是 127.0.0.1，路由层若自行看 socket 会把外部设备误判为本机。
      const localOperator =
        isLoopbackSocket &&
        (trustedGateway ? isLoopbackIp(effectiveClientIp) : isLoopbackRequest(req))
      if (localOperator) markLocalOperatorRequest(req)
      else clearLocalOperatorRequest(req)

      // 消费完毕后立即抹除内部私密密钥头，防止向下游泄露
      delete req.headers['x-dsh-gateway-secret']

      // 为新版 DSH (0.2.3-alpha.4+) 的 connection.authentication 提供进程内不可伪造的放行凭证。
      // 仅对已通过门禁认证的请求（loopback / token / bypass-*）下发，严格排除未登录的 public 路径：
      // - 经由受信网关转发时，以网关校验后携带的 admissionSecret 为准（网关不会对 public 路径注入该头）；
      // - 直连底座时（本机回环或 direct 模式），以本层 gateMiddleware 的放行类型为准。
      const admissionSecret = getAdmissionSecret(server)
      const gateResult = (req as any).__dsh_rm_gate_result
      if (admissionSecret) {
        const shouldAdmit = trustedGateway
          ? safeCompareSecret(incomingAdmittedHeader, admissionSecret)
          : gateResult === 'loopback' ||
            gateResult === 'token' ||
            gateResult === 'bypass-tailscale' ||
            gateResult === 'bypass-lan'
        if (shouldAdmit) {
          req.headers[ADMISSION_HEADER_NAME] = admissionSecret
        }
      }

      // 仅对外部直连、受信网关转发或同机反向代理流量注入标准转发头；
      // 纯本机回环直连请求严禁注入 x-forwarded-for / x-real-ip / x-forwarded-host，
      // 避免触发下游 loopback-only 生态插件（如 dsh-session-archive）的代理拦截误判（403）。
      const shouldInjectForwardHeaders =
        trustedGateway || !isLoopbackSocket || !isLoopbackRequest(req)

      if (shouldInjectForwardHeaders) {
        req.headers['x-real-ip'] = effectiveClientIp
        req.headers['x-forwarded-for'] = effectiveClientIp
        if (!req.headers['x-forwarded-host'] && req.headers.host) {
          req.headers['x-forwarded-host'] = req.headers.host
        }
      }

      // 仅当底层物理 socket 为外部来源（Direct 模式直接对公网开放）时才由底座补丁进行外部虚拟化；
      // 若底层物理 socket 为本地回环（包括本机直接访问或来自受信 Gateway 的回环转发），底座绝不无条件洗白 Origin，
      // 保证下游生态插件的 CSRF / DNS-Rebinding 校验全额生效。
      if (!isLoopbackSocket) {
        // Direct 外部直连模式下的 Host/Origin 虚拟化
        const externalProto = getRequestProtocol(req)
        const hostHeader = req.headers.host || ''
        const port = extractPortString(hostHeader) || '3080'
        req.headers.host = `127.0.0.1:${port}`
        if (req.headers.origin) {
          req.headers.origin = `${externalProto}://127.0.0.1:${port}`
        }
        if (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'cross-site') {
          req.headers['sec-fetch-site'] = 'same-origin'
        }
      } else {
        // 本地回环连接：仅成对规范化本地 Host 变体（localhost / [::1] → 127.0.0.1）
        // 关键安全原则：仅当 Origin 自身也是本地回环变体时才成对规范化；恶意的跨站 Origin（如 http://evil.com）必须 100% 原样保留！
        const hostHeader = req.headers.host || ''
        const bareHost = extractBareHostname(hostHeader)
        const isLocalHostVariant = bareHost === 'localhost' || bareHost === '::1' || /^127\./.test(bareHost)

        if (isLocalHostVariant) {
          const targetPort = extractPortString(hostHeader) || '3080'
          req.headers.host = `127.0.0.1:${targetPort}`

          if (req.headers.origin && typeof req.headers.origin === 'string') {
            try {
              const origUrl = new URL(req.headers.origin)
              const origHostname = origUrl.hostname.toLowerCase()
              const isLocalOrigin = origHostname === 'localhost' || origHostname === '::1' || /^127\./.test(origHostname)
              if (isLocalOrigin) {
                req.headers.origin = `${origUrl.protocol}//127.0.0.1:${targetPort}`
              }
              // 非本地 Origin（如 evil.com）原样保留，供下游 CSRF 检查
            } catch {}
          }
        }
      }

      // 统一虚拟化 socket.remoteAddress 为 127.0.0.1（解除 dsh-ssh / plugin-manager 等插件写死的 loopback-only 限制）。
      // 说明：该改写仅对外部来源流量产生实际效果——真实回环请求的 remoteAddress 本就是 127.0.0.1（下方守卫使其为 no-op）；
      // drive-by 攻击者的浏览器同样真实 originating 自 127.0.0.1，socket 层无法也无需区分攻击者，
      // 跨站防御由门禁层 Origin / Sec-Fetch-Site 校验（虚拟化改写之前执行）与上方回环 Host 保留共同承担。
      if (req.socket && req.socket.remoteAddress !== '127.0.0.1') {
        try {
          Object.defineProperty(req.socket, 'remoteAddress', {
            get: () => '127.0.0.1',
            configurable: true,
          })
        } catch {}
      }

      // 放行至下游业务插件与路由分发器
      for (const listener of originalListeners) {
        listener.call(server, req, res)
      }
    })

    if (allowed === false) {
      // 请求未通过安全门禁，已在门禁层执行重定向或返回 401 拦截
    }
  })

  // WebSocket Upgrade 不经过上面的 request 监听器；同样需要在校验网关 Secret 后打受信标记，
  // 否则网关转发的 WS 会因为 X-Forwarded-* 被误判为同机反代，从而在底座再次要求 token。
  // 同时为新版 DSH (0.2.3-alpha.4+) 的 connection.authentication 注入内部放行凭证。
  server.prependListener('upgrade', (req: IncomingMessage) => {
    const incomingAdmittedHeader = req.headers[ADMISSION_HEADER_NAME]
    delete req.headers[ADMISSION_HEADER_NAME]
    try {
      const upgradeSocketIp = getPhysicalSocketIp(req)
      const upgradeIsLoopback = upgradeSocketIp === '127.0.0.1' || upgradeSocketIp === '::1'
      const upgradeSecret = getGatewaySecret(server)
      const admissionSecret = getAdmissionSecret(server)
      const trustedGatewayUpgrade =
        upgradeIsLoopback &&
        Boolean(upgradeSecret) &&
        safeCompareSecret(req.headers['x-dsh-gateway-secret'], upgradeSecret)

      if (trustedGatewayUpgrade) {
        ;(req as any).__dsh_rm_trusted_gateway__ = true
        delete req.headers['x-dsh-gateway-secret']
        if (admissionSecret && safeCompareSecret(incomingAdmittedHeader, admissionSecret)) {
          req.headers[ADMISSION_HEADER_NAME] = admissionSecret
        }
      } else if (admissionSecret && isRequestAuthorizedByGate(req, _store)) {
        req.headers[ADMISSION_HEADER_NAME] = admissionSecret
      }
    } catch {}
  })
}

/**
 * 注册 WebServer HTML 模板层的样式与 Polyfill 注入钩子（在 Gzip 压缩前执行）
 * 
 * @param ctx - Cordis 上下文对象
 * @param styleStore - 样式片段管理器实例
 */
export function mountIndexInjections(ctx: any, styleStore?: StyleSnippetStore): void {
  if (!ctx || ctx.__dsh_rm_index_mounted__) return
  ctx.__dsh_rm_index_mounted__ = true
  const injectFn = (html: string) => {
    const mobileStyleCss = styleStore ? styleStore.collectCss() : ''
    const skipSidebarScripts = Boolean(styleStore?.isNativeResponsiveUi())
    // tapIndex 阶段在服务端模板渲染期执行，尚未绑定单次请求的 UA，
    // 因此 isMobile 设为 false，样式的 collectCss() 自带 @media 视口查询，
    // PC 与移动端均能完美自适应生效。
    return injectHtmlPayload(html, false, mobileStyleCss, { skipSidebarScripts })
  }

  if (ctx.webServer && typeof ctx.webServer.tapIndex === 'function') {
    ctx.webServer.tapIndex(injectFn)
  }

  ctx.on?.('webserver/index-inject', (table: any) => {
    if (Array.isArray(table)) {
      // 使用带 id 的 kind:'html' 行输出，确保后续 tapIndex 与 res.end 响应层能命中 id 守卫，
      // 避免新版 DSH renderRow 对 kind:'style'/'script' 不带 id 导致的双重注入。
      const mobileStyleCss = styleStore ? styleStore.collectCss() : ''
      const skipSidebarScripts = Boolean(styleStore?.isNativeResponsiveUi())
      if (mobileStyleCss) {
        table.push({
          kind: 'html',
          placement: 'head',
          html: buildMobileStyleTag(mobileStyleCss),
        })
      }
      table.push({
        kind: 'html',
        placement: 'head',
        html: `<script id="dsh-crypto-polyfill">${CRYPTO_POLYFILL_SNIPPET}</script>`,
      })
      table.push({
        kind: 'html',
        placement: 'head',
        html: `<script id="dsh-clipboard-polyfill">${CLIPBOARD_POLYFILL_SNIPPET}</script>`,
      })
      table.push({
        kind: 'html',
        placement: 'head',
        html: `<script id="dsh-force-desktop-suppression">${FORCE_DESKTOP_SUPPRESSION_SNIPPET}</script>`,
      })
      if (!skipSidebarScripts) {
        table.push({
          kind: 'html',
          placement: 'head',
          html: `<script id="dsh-draggable-nav">${DRAGGABLE_NAV_SNIPPET}</script>`,
        })
        table.push({
          kind: 'html',
          placement: 'head',
          html: `<script id="dsh-mobile-dismiss">${MOBILE_DISMISS_SNIPPET}</script>`,
        })
      }
    }
  })
}

/**
 * 配对桥接服务的运行时裁决状态（供 /status 接口与设置页横幅读取）
 *
 * - pending：激活窗口裁决尚未完成（启动后极短时间内的过渡态）
 * - active ：本插件已成功提供 remoteWebUiPairing 服务
 * - yielded：检测到其他插件已注册同名服务，本插件主动让出
 */
export type PairingBridgeMode = 'pending' | 'active' | 'yielded'

export interface PairingBridgeState {
  mode: PairingBridgeMode
  /** 占用服务的插件包名（可识别时）；无法识别提供方时为 null，前端回退为通用文案 */
  conflictWith: string | null
  /** 占用方的 loader entry id（可识别时），用于生成精确的 disabled: true 修复配置 */
  conflictEntryId: string | null
}

const pairingBridgeState: PairingBridgeState = {
  mode: 'pending',
  conflictWith: null,
  conflictEntryId: null,
}

/** 读取配对桥接当前裁决状态（快照） */
export function getPairingBridgeState(): PairingBridgeState {
  return { ...pairingBridgeState }
}

const PAIRING_SERVICE_NAME = 'remoteWebUiPairing'
/** 本插件在 loader 树中的模块名（从“兄弟 entry 尚未落定”判定中排除自身） */
export const PLUGIN_MODULE_NAME = 'dsh-remote-mobile'
/**
 * Cordis Fiber 运行态镜像（跨包 const enum 无运行时对象）：
 * 0=PENDING，1=LOADING，2=ACTIVE，3=FAILED
 */
const FIBER_STATE_PENDING = 0
const FIBER_STATE_LOADING = 1
/** 最短观察期：给并发创建中的兄弟 loader entry 留出出现时间 */
const MIN_SETTLE_GRACE_MS = 600
/** 激活窗口硬性兜底时限（超过即按“无其他注册者”处理） */
const BRIDGE_MAX_WAIT_MS = 10000
/** 裁决轮询间隔 */
const BRIDGE_DECISION_POLL_MS = 200

/**
 * 向 Cordis 容器桥接注册 remoteWebUiPairing 服务（延迟裁决版，通用共存保护）
 *
 * 背景：remoteWebUiPairing 是远程/Web 接入类插件的通用共享服务名（生态插件经
 * inject 消费）。任何其他插件先注册同名服务后，本插件再
 * 注册必然抛错；而 loader 以 Promise.allSettled 并发激活全部 entry，任一失败会
 * 回滚整棵插件树并使进程退出（致命）。
 *
 * 因此这里不「立即抢注」，而是轮询裁决：
 * 1. 服务名已被占用 → 让出（mode: yielded），并尽力定位提供方包名供界面提示；
 * 2. 兄弟 entry 全部落定且无人注册（未安装 / 被禁用 / 自身激活失败）→ 接管；
 * 3. 最长等待 BRIDGE_MAX_WAIT_MS 兜底；极端竞速下若注册瞬间输给对方，
 *    捕获异常同样按让出处理，绝不向外抛错。
 *
 * 判定完全基于 Cordis 公开运行时结构（服务名占用 + fiber 运行态），不针对
 * 任何特定第三方插件。
 *
 * @param ctx - Cordis 上下文对象
 * @param store - 会话管理器实例
 */
export function registerRemoteWebUiPairingBridge(ctx: any, store: SessionStore): void {
  const startedAt = Date.now()
  let settled = false
  let timer: any = null

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  const settleYielded = (provider: { name: string | null; id: string | null }) => {
    if (settled) return
    settled = true
    clearTimer()
    pairingBridgeState.mode = 'yielded'
    pairingBridgeState.conflictWith = provider.name
    pairingBridgeState.conflictEntryId = provider.id
    ctx?.logger?.warn?.(
      `[dsh-remote-mobile] 检测到${provider.name ? ` ${provider.name} ` : '其他插件'}已注册 "${PAIRING_SERVICE_NAME}" 配对共享服务：` +
        '本插件已自动让出以避免启动冲突。两套远程接入功能并存可能出现重复入口，建议保留其一（禁用其中一款远程插件后重启）。详见设置页顶部提示。'
    )
  }

  const settleActive = () => {
    if (settled) return
    settled = true
    clearTimer()
    pairingBridgeState.mode = 'active'
    pairingBridgeState.conflictWith = null
    ctx?.logger?.info?.(`[dsh-remote-mobile] ${PAIRING_SERVICE_NAME} 配对共享服务已由本插件提供（生态插件免登互通可用）`)
  }

  const serviceTaken = (): boolean => {
    try {
      // ctx.get 对未注册服务返回 undefined 而不抛错；strict 模式只认激活中的提供者
      return Boolean(ctx?.get?.(PAIRING_SERVICE_NAME))
    } catch {
      return false
    }
  }

  const getLoaderEntries = (): any[] => {
    try {
      const loader = typeof ctx?.get === 'function' ? ctx.get('loader') : undefined
      if (loader && typeof loader.entries === 'function') return [...loader.entries()]
    } catch {}
    return []
  }

  /**
   * 定位当前占用 PAIRING_SERVICE_NAME 的插件（包名 + loader entry id）：
   * provide() 会把服务实现记录在提供方的 fiber.store 上（cordis 公开行为），
   * 据此无需针对特定插件做识别。entry id 用于生成精确的 disabled: true 修复配置。
   * 找不到则返回 { name: null, id: null }（前端回退通用文案）。
   */
  const findProviderEntry = (): { name: string | null; id: string | null } => {
    for (const entry of getLoaderEntries()) {
      try {
        const opts = entry?.options
        if (!opts || opts.group) continue
        if (entry.fiber?.store?.[PAIRING_SERVICE_NAME]) {
          const name = typeof opts.name === 'string' ? opts.name : ''
          const id = typeof entry.id === 'string' && entry.id ? entry.id : null
          return { name: name || null, id }
        }
      } catch {}
    }
    return { name: null, id: null }
  }

  /**
   * 是否仍存在「尚未落定」的其他启用插件 entry（fiber 未挂上 / PENDING /
   * LOADING）。全部落定前抢注服务有输给慢加载插件的风险，因此等待；
   * 自身 entry 通过模块名与对象身份双通道排除。
   */
  const othersSettling = (): boolean => {
    for (const entry of getLoaderEntries()) {
      try {
        const opts = entry?.options
        if (!opts || opts.group) continue
        if (opts.name === PLUGIN_MODULE_NAME) continue
        if (ctx?.fiber && entry === ctx.fiber.entry) continue
        if (entry.disabled) continue
        const state = entry.fiber?.state
        if (!entry.fiber || state === FIBER_STATE_PENDING || state === FIBER_STATE_LOADING) return true
      } catch {}
    }
    return false
  }

  const tryRegisterOurs = async (): Promise<void> => {
    if (settled) return
    // 双重检查：对方可能刚好在我们裁决前完成同步注册
    if (serviceTaken()) return settleYielded(findProviderEntry())
    try {
      // 经 new Function 动态导入，避免打包期解析内部模块说明符
      const importCordis = new Function('return import("@deepseek-ai/cordis")')
      const m: any = await importCordis()
      const ServiceClass = m?.Service || ctx?.constructor?.Service
      if (!ServiceClass) throw new Error('cordis Service unavailable')

      class RemoteWebUiPairingBridge extends ServiceClass {
        constructor(c: any) {
          super(c, PAIRING_SERVICE_NAME)
        }

        isPairedDevice(req: any): boolean {
          const clientIp = getClientIp(req)
          const options = store.getOptions()
          // 1. 免密直连设备自动放行
          if (options.allowTailscale && isTailscaleIp(clientIp)) return true
          if (options.allowLan && isLanIp(clientIp)) return true
          // 2. 已通过配对码/长期密码认证的设备放行
          const token = store.extractTokenFromRequest(req)
          if (token && store.validateToken(token, clientIp)) return true
          return false
        }
      }

      new RemoteWebUiPairingBridge(ctx)
      settleActive()
    } catch (error) {
      // 输掉最后时刻的竞速 → 让出；其余错误仅降级（安全门禁不依赖该服务），绝不向外抛错
      if (serviceTaken()) return settleYielded(findProviderEntry())
      settled = true
      clearTimer()
      pairingBridgeState.mode = 'active'
      pairingBridgeState.conflictWith = null
      ctx?.logger?.warn?.(
        `[dsh-remote-mobile] ${PAIRING_SERVICE_NAME} 服务注册失败（不影响本插件安全门禁与远程接入）: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }

  const decide = async (): Promise<void> => {
    if (settled) return
    if (serviceTaken()) return settleYielded(findProviderEntry())

    const elapsed = Date.now() - startedAt

    // 满足任一条件即接管：兄弟 entry 全部落定（过了最短观察期）或到达兜底时限
    if ((elapsed >= MIN_SETTLE_GRACE_MS && !othersSettling()) || elapsed >= BRIDGE_MAX_WAIT_MS) {
      return tryRegisterOurs()
    }

    timer = setTimeout(() => { decide().catch(() => {}) }, BRIDGE_DECISION_POLL_MS)
    if (typeof timer.unref === 'function') timer.unref()
  }

  decide().catch(() => {})
}

/**
 * 恒定时间字符串比较，防止针对 secret token 的时序攻击
 */
function safeStringEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  try {
    const bufA = Buffer.from(a, 'utf8')
    const bufB = Buffer.from(b, 'utf8')
    if (bufA.length !== bufB.length) return false
    return timingSafeEqual(bufA, bufB)
  } catch {
    return false
  }
}

/**
 * 判定一个请求是否已获得 dsh-remote-mobile 门禁授权（包括回环、免密直连与已认证会话）
 */
export function isRequestAuthorizedByGate(req: any, store: SessionStore): boolean {
  if (!req) return false

  // 0. WebSocket Upgrade 直连（direct 模式）必须先通过 Host 白名单与 Origin 同源检查。
  //    网关模式在 GatewayServer.handleUpgrade 中已完成同样的检查，并打上 __dsh_rm_host_allowed__，
  //    此处避免重复校验，同时确保 direct 模式的核心 WS 不会被 DNS-Rebinding / CSWSH 绕过。
  const isWebSocketUpgrade = String(req.headers?.upgrade || '').toLowerCase().includes('websocket')
  if (isWebSocketUpgrade && !(req as any).__dsh_rm_host_allowed__) {
    if (!isTrustedHost(req.headers.host, store) || hasCrossSiteSignal(req)) {
      return false
    }
  }

  // 1. 本机 127.0.0.1 / ::1 回环无条件放行
  if (isLoopbackRequest(req)) return true

  const clientIp = getClientIp(req)
  const options = store.getOptions()

  // 反向代理位于 LAN/Tailscale 网段时不能被当作真实客户端免密放行
  const hasForwardedHeaders = Boolean(
    req.headers?.['x-forwarded-for'] ||
    req.headers?.['x-forwarded-host'] ||
    req.headers?.['x-forwarded-proto'] ||
    req.headers?.['x-real-ip']
  )

  // 2. Tailscale 私网免密直连放行
  if (!hasForwardedHeaders && options.allowTailscale && isTailscaleIp(clientIp)) return true

  // 3. 局域网 LAN 免密直连放行
  if (!hasForwardedHeaders && options.allowLan && isLanIp(clientIp)) return true

  // 4. 检查是否携带有效的授权会话 Token (Cookie / Header / URL Token)
  const token = store.extractTokenFromRequest(req)
  if (token && store.validateToken(token, clientIp)) return true

  return false
}

/**
 * 从 Fetch Headers 或 Node IncomingHttpHeaders 中精准读取请求头值
 */
function readCompatHeader(headers: any, name: string): string | undefined {
  if (!headers) return undefined
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const val = headers.get(name)
    return val === null ? undefined : val
  }
  const lower = name.toLowerCase()
  const raw = headers[lower] ?? headers[name]
  if (Array.isArray(raw)) return typeof raw[0] === 'string' ? raw[0] : undefined
  return typeof raw === 'string' ? raw : undefined
}

/**
 * 从 Fetch Headers 或 Node IncomingHttpHeaders 中提取本插件会话 Token
 */
function extractCompatToken(request: any, store: SessionStore): string | null {
  if (!request || !request.headers) return null
  const cookieHeader = readCompatHeader(request.headers, 'cookie')
  const authHeader = readCompatHeader(request.headers, 'authorization')
  const normalizedReq: any = {
    headers: {
      cookie: cookieHeader,
      authorization: authHeader,
    },
    url: typeof request.url === 'string' ? request.url : '',
  }
  return store.extractTokenFromRequest(normalizedReq)
}

/**
 * 检测请求 Cookie 头中是否包含精确的 DSH Desktop 会话键 `dsh-desktop-session`。
 * 仅用于决定是否将本机回环请求的认领权让出给 DSH 官方 authentication-desktop 提供者，
 * 绝不作为认证放行依据（凭据合法性完全由官方提供者核验）。
 */
function hasDesktopSessionCookie(headers: any): boolean {
  const cookieHeader = readCompatHeader(headers, 'cookie')
  if (!cookieHeader) return false
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=')
    if (eqIdx <= 0) continue
    if (part.slice(0, eqIdx).trim() === 'dsh-desktop-session') {
      return true
    }
  }
  return false
}

/**
 * 新版 DSH (0.2.3-alpha.4+) connection.authentication 提供者请求判定：
 * 1. 优先校验由本插件入口门禁（HTTP request / WS upgrade）写入的进程内放行凭证头
 *    x-dsh-rm-admitted（Fetch Request 会保留该头，解决 readRoot 丢失 socket 的问题）；
 * 2. 兜底校验请求头中携带的本插件会话 Cookie / Authorization Bearer Token。
 */
export function isRequestAdmittedByProvider(
  request: any,
  store: SessionStore,
  server?: any
): boolean {
  if (!request || !request.headers) return false

  const admissionSecret = getAdmissionSecret(server)
  if (admissionSecret) {
    const candidate = readCompatHeader(request.headers, ADMISSION_HEADER_NAME)
    if (safeCompareSecret(candidate, admissionSecret)) {
      return true
    }
  }

  // 兜底：直接验证本插件颁发的长效会话 Token（兼容无 socket 的 Fetch Request 场景）
  const token = extractCompatToken(request, store)
  if (token) {
    const realIp = readCompatHeader(request.headers, 'x-dsh-real-ip') || '127.0.0.1'
    if (store.validateToken(token, realIp)) {
      return true
    }
  }

  return false
}

export interface TakeOverConnectionAuthOptions {
  /** 关联的底座 http.Server 实例（用于精确匹配 WeakMap 中的内部放行凭证） */
  server?: any
  /**
   * DSH 0.2.3-alpha.4+ 的 connection.authentication 嵌套服务实例。
   * Cordis 严格禁止在未 inject 'connection.authentication' 的上下文上直接访问
   * connection.authentication 属性（会抛 "cannot get property without inject"），
   * 必须通过 ctx.get('connection.authentication') 或 ctx.inject(['connection', 'connection.authentication']) 获取后显式传入。
   */
  authentication?: any
}

/**
 * 安全读取 connection.authentication 服务（避免触发 Cordis Proxy 的 without inject 异常）
 */
function resolveAuthenticationService(connection: any, explicitAuth?: any): any {
  if (explicitAuth && typeof explicitAuth.register === 'function') {
    return explicitAuth
  }
  try {
    const auth = connection?.authentication
    if (auth && typeof auth.register === 'function') return auth
  } catch {
    // Cordis 在未声明 inject 'connection.authentication' 时会抛错，安全忽略
  }
  return undefined
}

/**
 * 透明接管 DSH 官方底座的 Token 鉴权服务：
 * - 新版 DSH (0.2.3-alpha.4+)：通过标准 connection.authentication.register() 注册认证提供者，
 *   按设备 Token / 免密网段 / 本机回环分别维护独立 owner Peer；当管理员注销单设备、一键注销全部
 *   或关闭免密直连时，立即 dispose 对应 Peer，实时切断已建立的 WebSocket 长连接；
 * - 旧版 DSH (0.1.7 ~ 0.2.2)：回退至透明代理 connection.browserAuth / requestRejection / authorizeIndex / authorizeConnect。
 *
 * @param connection - DSH 底座提供的 connection 服务实例
 * @param store - 会话与配置管理器实例
 * @param options - 可选参数（如关联底座 server 实例、显式传入的 authentication 服务）
 */
export function takeOverConnectionAuth(
  connection: any,
  store: SessionStore,
  options: TakeOverConnectionAuthOptions = {}
): void {
  if (!connection || connection.__dsh_rm_auth_takeover__) return

  // === 新版路径：DSH 0.2.3-alpha.4+ 标准 ConnectionAuthentication 提供者 ===
  const authService = resolveAuthenticationService(connection, options.authentication)
  const hasV2Authentication =
    Boolean(authService) &&
    typeof authService.register === 'function' &&
    typeof connection.createPeer === 'function'

  if (hasV2Authentication) {
    const safeDisposePeer = (peer: any) => {
      if (!peer || typeof peer.dispose !== 'function') return
      try {
        const maybePromise = peer.dispose()
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(() => {})
        }
      } catch {}
    }

    // 本机回环专用 Peer（不会被外部设备注销波及）
    const loopbackPeer = connection.createPeer({ principal: { kind: 'owner' } })
    // 按已认证设备 Token 隔离的独立 Peer（支持单设备注销时毫秒级强踢 WebSocket）
    const devicePeers = new Map<string, any>()
    // 按免密网段隔离的独立 Peer（支持关闭免密直连时立即切断对应网段 WebSocket）
    const bypassPeers = new Map<'Tailscale' | 'LAN', any>()

    const getOrCreateDevicePeer = (token: string): any => {
      const existing = devicePeers.get(token)
      if (existing && !existing.signal?.aborted) return existing
      const created = connection.createPeer({ principal: { kind: 'owner' } })
      devicePeers.set(token, created)
      return created
    }

    const getOrCreateBypassPeer = (bypassType: 'Tailscale' | 'LAN'): any => {
      const existing = bypassPeers.get(bypassType)
      if (existing && !existing.signal?.aborted) return existing
      const created = connection.createPeer({ principal: { kind: 'owner' } })
      bypassPeers.set(bypassType, created)
      return created
    }

    // 监听设备撤销与免密关闭事件，立即释放对应 Peer 以切断活跃 WebSocket
    const onDeviceRevoked = (payload?: { token?: string; all?: boolean; bypassType?: 'Tailscale' | 'LAN' }) => {
      if (!payload) return
      if (payload.all) {
        for (const peer of devicePeers.values()) safeDisposePeer(peer)
        devicePeers.clear()
        return
      }
      if (payload.token) {
        const peer = devicePeers.get(payload.token)
        if (peer) {
          devicePeers.delete(payload.token)
          safeDisposePeer(peer)
        }
      }
      if (payload.bypassType === 'Tailscale' || payload.bypassType === 'LAN') {
        const peer = bypassPeers.get(payload.bypassType)
        if (peer) {
          bypassPeers.delete(payload.bypassType)
          safeDisposePeer(peer)
        }
      }
    }

    if (typeof (store as any)?.on === 'function') {
      ;(store as any).on('device-revoked', onDeviceRevoked)
    }

    const unregisterProvider = authService.register({
      authenticate: (request: any) => {
        if (!request || request.signal?.aborted || request.socket?.destroyed) return undefined
        if (!isRequestAdmittedByProvider(request, store, options.server)) {
          return undefined
        }

        // 1. 携带有效本插件会话 Token 的外部设备：分配该设备专属 Peer
        const token = extractCompatToken(request, store)
        if (token) {
          const realIp = readCompatHeader(request.headers, 'x-dsh-real-ip') || '127.0.0.1'
          if (store.validateToken(token, realIp)) {
            return getOrCreateDevicePeer(token)
          }
        }

        // 2. 免密直连设备（无 Token，经门禁放行凭证进入）：按网段分配免密专属 Peer
        const realIp = readCompatHeader(request.headers, 'x-dsh-real-ip')
        if (realIp && !isLoopbackIp(realIp)) {
          if (isTailscaleIp(realIp)) return getOrCreateBypassPeer('Tailscale')
          if (isLanIp(realIp)) return getOrCreateBypassPeer('LAN')
        }

        // 3. 本机回环直连：若请求携带 DSH Desktop 会话 Cookie（dsh-desktop-session），
        //    跳过本插件认领并交由 DSH 官方 authentication-desktop 核验，避免网关先注册时
        //    抢占 Peer 导致依赖二次 Cookie 校验的生态插件（如 dsh-mcp-connector）返回 403。
        //    该判断仅决定由谁验证，不作为放行依据：无效凭据会由官方提供者拒绝返回 401。
        if (hasDesktopSessionCookie(request.headers)) {
          return undefined
        }

        // 4. 普通本机回环直连：使用本机 Peer
        return loopbackPeer?.signal?.aborted ? undefined : loopbackPeer
      },
    })

    connection.__dsh_rm_auth_takeover__ = true
    connection.__dsh_rm_auth_mode__ = 'provider'
    connection.__dsh_rm_auth_dispose__ = () => {
      if (typeof (store as any)?.off === 'function') {
        try {
          ;(store as any).off('device-revoked', onDeviceRevoked)
        } catch {}
      }
      try {
        if (typeof unregisterProvider === 'function') {
          const maybePromise = unregisterProvider()
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => {})
          }
        }
      } catch {}
      safeDisposePeer(loopbackPeer)
      for (const peer of devicePeers.values()) safeDisposePeer(peer)
      devicePeers.clear()
      for (const peer of bypassPeers.values()) safeDisposePeer(peer)
      bypassPeers.clear()
      delete connection.__dsh_rm_auth_takeover__
      delete connection.__dsh_rm_auth_mode__
      delete connection.__dsh_rm_auth_dispose__
    }
    return
  }

  // === 旧版路径：DSH 0.1.7 ~ 0.2.2 monkey-patch 兼容 ===
  // 守卫：若 connection 具有 createPeer 但当前尚未拿到 authService，说明是新版 DSH，
  // 绝不能误标为 legacy（否则会导致后续 authService 就绪时跳过 provider 注册）。
  const hasLegacyHooks =
    Boolean(connection.browserAuth && typeof connection.browserAuth.isAuthenticated === 'function') ||
    typeof connection.requestRejection === 'function' ||
    typeof connection.authorizeIndex === 'function' ||
    typeof connection.authorizeConnect === 'function'
  if (typeof connection.createPeer === 'function' && !hasLegacyHooks) {
    return
  }

  connection.__dsh_rm_auth_takeover__ = true
  connection.__dsh_rm_auth_mode__ = 'legacy'

  // 1. 接管底层统一的 browserAuth.isAuthenticated (供各类 RPC/WebSocket 与内部检查调用)
  if (connection.browserAuth && typeof connection.browserAuth.isAuthenticated === 'function') {
    const origIsAuthenticated = connection.browserAuth.isAuthenticated.bind(connection.browserAuth)
    connection.browserAuth.isAuthenticated = (request: any): boolean => {
      if (isRequestAuthorizedByGate(request, store)) {
        return true
      }
      return origIsAuthenticated(request)
    }
  }

  // 2. 接管 connection.requestRejection (底层拦截未授权的 RPC / WebSocket 请求)
  if (typeof connection.requestRejection === 'function') {
    const origRequestRejection = connection.requestRejection.bind(connection)
    connection.requestRejection = (request: any): number | undefined => {
      if (isRequestAuthorizedByGate(request, store)) {
        return undefined // 明确放行，杜绝 401
      }
      return origRequestRejection(request)
    }
  }

  // 3. 接管 connection.authorizeIndex (控制根路径 GET / 下发 index.html)
  if (typeof connection.authorizeIndex === 'function') {
    const origAuthorizeIndex = connection.authorizeIndex.bind(connection)
    connection.authorizeIndex = (req: any, res: any): boolean => {
      if (isRequestAuthorizedByGate(req, store)) {
        // 若携带官方进程 token 且与当前 launchToken 匹配，优先走官方换取官方 Cookie 与重定向
        if (req.url && req.url.includes('token=')) {
          try {
            const url = new URL(req.url, 'http://dsh.invalid')
            const tokens = url.searchParams.getAll('token')
            if (
              tokens.length > 0 &&
              connection.browserAuth?.launchToken &&
              safeStringEqual(tokens[0], connection.browserAuth.launchToken)
            ) {
              return origAuthorizeIndex(req, res)
            }
          } catch {}
        }
        // 已授权设备直接放行提供 HTML，跳过官方 401 阻断
        return true
      }
      return origAuthorizeIndex(req, res)
    }
  }

  // 4. 接管 connection.authorizeConnect (控制 GET /connect 的进程 Token 换取)
  // 官方语义：/connect 只接受「带本次进程 launchToken」的 GET 请求并换取 API Cookie，
  // 其余请求一律 401。对已经通过本插件门禁（扫码配对 / 长期密码 / 免密直连）的手机而言，
  // 若误入无 token 的 /connect，401 会打断访问体验。
  // 因此：
  // - 未通过门禁、非 GET 请求、服务已 disposed、或显式携带 token 参数（无论合法还是伪造/多值）
  //   均交回官方 origAuthorizeConnect（合法 token 换取 API Cookie，错误/非法请求保持官方 401/403）；
  // - 仅对已授权且未携带 token 的 GET 请求返回 302 -> ./ 回到应用根路径。
  if (typeof connection.authorizeConnect === 'function') {
    const origAuthorizeConnect = connection.authorizeConnect.bind(connection)
    connection.authorizeConnect = (req: any, res: any): void => {
      if (
        connection.disposed === true ||
        (req?.method && req.method !== 'GET') ||
        !isRequestAuthorizedByGate(req, store) ||
        hasTokenQueryParam(req?.url)
      ) {
        return origAuthorizeConnect(req, res)
      }
      try {
        res.writeHead(302, {
          'cache-control': 'no-store',
          location: './',
          'referrer-policy': 'no-referrer',
        })
        res.end()
      } catch {}
    }
  }

  // 5. 动态向 DSH 底座 connection.trustedHosts 注入当前本机所有可用 IP 与网关端口
  // （适配 DSH 0.2.1+ 底层 Host/Origin 信任围栏，使外部网关合规直通，免去伪造 Host 头带来的副作用）
  injectTrustedHosts(connection, [store.getActivePort(), 3080, 3081], store.getOptions().trustedHosts)
}

/** 判断请求 URL 是否显式携带了 token 查询参数（含空值、错误值或多值） */
function hasTokenQueryParam(url?: string): boolean {
  if (!url || !url.includes('token')) return false
  try {
    const parsed = new URL(url, 'http://dsh.invalid')
    return parsed.searchParams.has('token')
  } catch {
    return false
  }
}

/**
 * 向 DSH 运行时（webRuntime、connection、webStartup）的 trustedHosts 数组注入受信任的主机与端口
 * 
 * @param target - Cordis 上下文对象或包含 trustedHosts 的服务对象
 * @param ports - 允许访问的活跃端口（包含底座端口与网关实际绑定端口）
 * @param staticTrustedHosts - 用户静态配置的白名单（如 Tailscale MagicDNS 域名等）
 */
export function injectTrustedHosts(target: any, ports: number[] = [3080, 3081], staticTrustedHosts: string[] = []): void {
  if (!target) return

  const arraysToInject: string[][] = []

  // 1. 如果 target 本身带有 trustedHosts 数组（如 connection 或 webRuntime）
  if (Array.isArray(target.trustedHosts)) {
    arraysToInject.push(target.trustedHosts)
  }

  // 2. 如果 target 是 Cordis 上下文 ctx，检查并提取各子服务的 trustedHosts
  try {
    const wr = typeof target.get === 'function' ? target.get('webRuntime') : target.webRuntime
    if (wr && Array.isArray(wr.trustedHosts) && !arraysToInject.includes(wr.trustedHosts)) {
      arraysToInject.push(wr.trustedHosts)
    }

    const conn = typeof target.get === 'function' ? target.get('connection') : target.connection
    if (conn && Array.isArray(conn.trustedHosts) && !arraysToInject.includes(conn.trustedHosts)) {
      arraysToInject.push(conn.trustedHosts)
    }

    const ws = typeof target.get === 'function' ? target.get('webStartup') : target.webStartup
    if (ws && Array.isArray(ws.trustedHosts) && !arraysToInject.includes(ws.trustedHosts)) {
      arraysToInject.push(ws.trustedHosts)
    }
  } catch {}

  if (arraysToInject.length === 0) return

  try {
    const netIps = getAllNetworkIps().map((i) => i.ip)
    // 规范化静态配置的主机名：去除端口、去除末尾点、过滤通配符
    const cleanStatics = (staticTrustedHosts || [])
      .map((h) => {
        let raw = String(h).trim().toLowerCase().replace(/\.$/, '')
        if (raw.startsWith('[')) {
          const closeBracket = raw.indexOf(']')
          if (closeBracket !== -1) raw = raw.slice(1, closeBracket)
        } else if (raw.includes(':')) {
          raw = raw.split(':')[0]
        }
        return raw.trim()
      })
      .filter((h) => h && h !== '0.0.0.0' && h !== '::')

    const candidates = ['127.0.0.1', 'localhost', '::1', ...netIps, ...cleanStatics]

    for (const arr of arraysToInject) {
      for (const hostItem of candidates) {
        if (!arr.includes(hostItem)) {
          arr.push(hostItem)
        }
        for (const port of ports) {
          if (!port) continue
          const isIpv6 = hostItem.includes(':') && !hostItem.startsWith('[')
          const withPort = isIpv6 ? `[${hostItem}]:${port}` : `${hostItem}:${port}`
          if (!arr.includes(withPort)) {
            arr.push(withPort)
          }
        }
      }
    }
  } catch {}
}

/** connection 服务就绪绑定的选项 */
export interface ConnectionAuthBindingOptions {
  /** 轮询兜底窗口时长（毫秒，默认 30s）：事件与注入都失效时的最后一道保险 */
  retryWindowMs?: number
  /** 轮询间隔（毫秒，默认 500） */
  retryIntervalMs?: number
  /** 关联的底座 http.Server 实例（用于精确读取内部放行凭证） */
  server?: any
  /** 某一次尝试成功接管时的回调（每次插件生命周期最多触发一次） */
  onAttached?: (connection: any) => void
}

/** connection 服务就绪绑定句柄 */
export interface ConnectionAuthBinding {
  /** 当前是否已完成接管（服务已就绪且打好接管标记） */
  isAttached(): boolean
  /** 立即主动尝试一次接管（幂等），返回本次是否已处于接管状态 */
  tryAttach(): boolean
  /** 解绑全部监听与定时器（插件卸载 / 热重载时必须调用） */
  dispose(): void
}

/**
 * 等待并接管 DSH 底座的 connection 鉴权服务（多通道 + 迟到就绪兜底）
 *
 * 【为什么需要它】
 * `connection` 服务的提供方（官方 `@deepseek-ai/dsh-client-connection`）自身是异步激活的：
 * 它的 `apply()` 要先 `await` 凭据服务与 `BrowserAuth.create()`（落盘读写签名密钥）才会
 * `new HostConnectionService(...)` 注册服务。因此插件 `apply` 执行的那一刻，`ctx.get('connection')`
 * 大概率还是 `undefined`——DSH 0.2.2-rc.x 里这一步的耗时进一步拉长，就直接表现为
 * 「找不到服务端的 connection 服务 → 官方 401 未被接管 → 手机登录后连不上」。
 *
 * 旧实现只依赖 `ctx.inject(['connection'], cb)` 一条通道，一旦宿主对该动态注入做了作用域
 * 隔离或注入回调抛错（均被 try/catch 静默吞掉），接管就永远不会发生，且没有任何补救。
 *
 * 本函数用四条彼此独立的通道兜住任意时序：
 * 1. 立即主动探测（`ctx.get('connection')` / `ctx.root.get('connection')` / `ctx.connection`）；
 * 2. Cordis 动态注入 `ctx.inject(['connection'], cb)`（标准依赖注入通道）；
 * 3. `internal/service` 全局事件（服务任何时刻被 provide 都能第一时间收到）；
 * 4. 有界轮询兜底（覆盖 internal 事件被作用域过滤、注入失效等异常宿主）。
 *
 * 接管本身幂等（`__dsh_rm_auth_takeover__`），因此多条通道重复命中不会重复包装。
 *
 * @param ctx - Cordis 上下文对象
 * @param store - 会话与配置管理器实例
 * @param options - 轮询窗口与接管回调
 * @returns 绑定句柄（可查询状态、主动重试、卸载时解绑）
 */
export function bindConnectionAuth(
  ctx: any,
  store: SessionStore,
  options: ConnectionAuthBindingOptions = {}
): ConnectionAuthBinding {
  const retryWindowMs =
    typeof options.retryWindowMs === 'number' && Number.isFinite(options.retryWindowMs)
      ? Math.max(0, options.retryWindowMs)
      : 30_000
  const retryIntervalMs =
    typeof options.retryIntervalMs === 'number' && Number.isFinite(options.retryIntervalMs)
      ? Math.max(10, options.retryIntervalMs)
      : 500

  let attached = false
  let attachedConnection: any = null
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const deadline = Date.now() + retryWindowMs

  const unsubscribers: Array<() => void> = []

  /** 从任意可见通道读取 connection 服务实例 */
  const readConnection = (): any => {
    const candidates: any[] = []
    try {
      if (typeof ctx?.get === 'function') candidates.push(ctx.get('connection'))
    } catch {}
    try {
      if (typeof ctx?.root?.get === 'function') candidates.push(ctx.root.get('connection'))
    } catch {}
    try {
      if (ctx?.connection) candidates.push(ctx.connection)
    } catch {}
    return candidates.find((value) => value && typeof value === 'object')
  }

  /** 从任意可见通道读取 connection.authentication 嵌套服务实例（使用 ctx.get 避免 without inject 异常） */
  const readAuthentication = (): any => {
    const candidates: any[] = []
    try {
      if (typeof ctx?.get === 'function') candidates.push(ctx.get('connection.authentication'))
    } catch {}
    try {
      if (typeof ctx?.root?.get === 'function') candidates.push(ctx.root.get('connection.authentication'))
    } catch {}
    return candidates.find((value) => value && typeof value.register === 'function')
  }

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  const tryAttach = (candidate?: any, candidateAuth?: any): boolean => {
    if (disposed) return false
    const connection = candidate && typeof candidate === 'object' ? candidate : readConnection()
    if (!connection) return attached
    // 同一实例已接管过：保持幂等，不重复包装也不重复触发回调；
    // 若宿主热重载产生新的 connection 实例（未打标记），则继续向下接管新实例。
    if ((connection as any).__dsh_rm_auth_takeover__) {
      attached = true
      clearTimer()
      return true
    }
    const authentication =
      candidateAuth && typeof candidateAuth.register === 'function'
        ? candidateAuth
        : readAuthentication()
    let tookOver = false
    try {
      takeOverConnectionAuth(connection, store, {
        server: options.server,
        authentication,
      })
      tookOver = Boolean((connection as any).__dsh_rm_auth_takeover__)
    } catch (err) {
      ctx?.logger?.warn?.('[dsh-remote-mobile] 接管官方 connection 鉴权服务异常:', err)
      tookOver = false
    }
    if (tookOver) {
      attached = true
      attachedConnection = connection
      clearTimer()
      try {
        options.onAttached?.(connection)
      } catch {}
    }
    return attached
  }

  /** 注册事件/注入监听（逐条独立 try，单条失败不影响其余通道） */
  const subscribe = () => {
    const pushInjectHandle = (injectHandle: any) => {
      if (typeof injectHandle === 'function') {
        unsubscribers.push(() => {
          try {
            injectHandle()
          } catch {}
        })
      } else if (injectHandle && typeof injectHandle.dispose === 'function') {
        unsubscribers.push(() => {
          try {
            injectHandle.dispose()
          } catch {}
        })
      }
    }

    // 通道 2a：DSH 0.2.3+ 标准双服务注入（同时注入 connection 与 connection.authentication）
    try {
      if (typeof ctx?.inject === 'function') {
        const v2Handle = ctx.inject(['connection', 'connection.authentication'], (authCtx: any) => {
          try {
            const conn = typeof authCtx?.get === 'function' ? authCtx.get('connection') : authCtx?.connection
            const auth =
              typeof authCtx?.get === 'function'
                ? authCtx.get('connection.authentication')
                : authCtx?.['connection.authentication']
            tryAttach(conn, auth)
          } catch {}
        })
        pushInjectHandle(v2Handle)
      }
    } catch {}

    // 通道 2b：兼容旧版 DSH (0.1.7 ~ 0.2.2) 单服务动态注入
    try {
      if (typeof ctx?.inject === 'function') {
        const injectHandle = ctx.inject(['connection'], (connCtx: any) => {
          try {
            const conn = typeof connCtx?.get === 'function' ? connCtx.get('connection') : connCtx?.connection
            tryAttach(conn)
          } catch {}
        })
        pushInjectHandle(injectHandle)
      }
    } catch {}

    // 通道 3：服务注册事件（内部事件需 global 才能跨插件收到）
    try {
      if (typeof ctx?.on === 'function') {
        const handler = (name: string, value: any) => {
          if (name === 'connection') {
            tryAttach(value)
          } else if (name === 'connection.authentication') {
            tryAttach(undefined, value)
          }
        }
        let off: any
        try {
          off = ctx.on('internal/service', handler, { global: true })
        } catch {
          off = ctx.on('internal/service', handler)
        }
        if (typeof off === 'function') {
          unsubscribers.push(() => {
            try {
              off()
            } catch {}
          })
        } else if (typeof ctx.off === 'function') {
          unsubscribers.push(() => {
            try {
              ctx.off('internal/service', handler)
            } catch {}
          })
        }
      }
    } catch {}
  }

  /** 通道 4：有界轮询兜底（unref 保证不阻止宿主优雅退出） */
  const schedulePoll = () => {
    if (attached || disposed) return
    if (Date.now() >= deadline) return
    timer = setTimeout(() => {
      timer = null
      if (disposed) return
      if (!tryAttach()) schedulePoll()
    }, retryIntervalMs)
    if (typeof (timer as any)?.unref === 'function') (timer as any).unref()
  }

  // 始终订阅注入与事件通道（兼顾迟到就绪与运行期 connection 热重载）；
  // 若通道 1 立即探测尚未命中，再启动有界轮询兜底。
  const attachedImmediately = tryAttach()
  subscribe()
  if (!attachedImmediately) {
    schedulePoll()
  }

  return {
    isAttached: () => attached,
    tryAttach: () => tryAttach(),
    dispose: () => {
      disposed = true
      clearTimer()
      if (attachedConnection && typeof attachedConnection.__dsh_rm_auth_dispose__ === 'function') {
        try {
          attachedConnection.__dsh_rm_auth_dispose__()
        } catch {}
      }
      attachedConnection = null
      for (const off of unsubscribers.splice(0)) {
        try {
          off()
        } catch {}
      }
    },
  }
}
