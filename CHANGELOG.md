# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.12.4] - 2026-12-25

### Fixed (适配 DSH ≥ 0.2.3-alpha.3 常驻 Factory 目录选择器架构，防止旧补丁导致创建工作区入口消失，fixes #19)

- **常驻双 Factory 架构识别、消除“假绿灯”与旧补丁硬拦截（`src/bridge/directory-picker.ts`, `src/routes/api.ts`）**：
  - `inspectRuntimeDirectoryPicker()` 新增 `ui-directory-picker-native` 扫描，以 `ui-directory-picker-browse` 与 `ui-directory-picker-native` 同时常驻激活精准识别 DSH `≥ 0.2.3-alpha.3` 新架构（`alwaysRegisteredFactory`）；
  - 修复新版架构下残留旧补丁的“假绿灯”误判：当 `auto` 被禁用时，即便 Host 端 `directory-picker-browse` 仍返回 `capability.kind === 'browse'`，也强制判定 `runtimeActive: false` 并标记 `legacyPatchConflict: true`；
  - `getDirectoryPickerStatus()` 新增 `legacyPatchUnsupported` 与 `legacyPatchConflict` 字段，新版架构下置空 `yamlSnippet` 防止误复制旧片段；
  - `enableDirectoryPickerBrowse()` 与 `POST /api/remote-mobile/directory-picker` 在新版架构下阻止写入禁用 `directory-picker` 的旧补丁并返回 HTTP `409`（`LEGACY_PATCH_UNSUPPORTED`）。
- **设置页高优冲突告警、一键清理与新版指引（`src/client/components/MainSection.jsx`, `src/client/components/ProxyConfigCard.jsx`, `src/client/i18n.js`）**：
  - 新版 DSH 检测到 `cordis.patch.yml` 中残留旧补丁时，顶部与接入卡片展示红色高优告警及 **「🧹 一键清理旧补丁」** 按钮，清理后自动切换为蓝色待重启恢复提示（避免双横幅重叠）；
  - 新版无补丁且处于 `native` 模式时，不再展示写入旧补丁按钮，改为引导通过 DSH `--trusted-host <局域网IP / Tailscale IP / 域名>`、`connection.trustedHosts` 或 `direct` 模式让官方 `auto` 自动启用网页目录选择器；
  - 修正接入卡片按钮显示条件：仅在存在补丁时渲染“清理/恢复”按钮，避免 DSH 原生解析为 `browse` 时展示无效按钮；DSH `< 0.2.3-alpha.3` 完整保留原有一键体验。
- **文档与回归测试（`README.md`, `README_EN.md`, `test/directory-picker.test.js`）**：
  - 更新中英文 README Q12，按 DSH `≥ 0.2.3-alpha.3` 与 `< 0.2.3-alpha.3` 分开说明，明确新版警告、升级迁移清理步骤与 Host-only 组合限制；
  - 新增 Issue #19 专项回归测试，覆盖新架构识别、409 拦截、假绿灯消除、一键清理与新版正常 `browse` 判定。

---

## [1.12.3] - 2026-12-21

### Fixed (修复 Desktop 认证抢占 403、写接口 GET-CSRF 风险与 SSE 代理断连泄漏)

- **DSH Desktop 本机会话优先交由官方认证提供者核验（`src/bridge/compat.ts`, `test/v2-auth-provider.test.js`，fixes #18）**：
  - 在新版 `AuthenticationProvider` 走到本机回环兜底前，新增 `hasDesktopSessionCookie()` 精确检测 `dsh-desktop-session` Cookie 键名；命中时跳过本插件认领（返回 `undefined`），交由 DSH 官方 `authentication-desktop` 核验凭据；
  - 彻底解决本插件先于 Desktop 注册时，两次认证返回不同 Peer 导致 `dsh-mcp-connector` 等依赖二次 Cookie 校验的生态插件返回 403 的问题；同时保留远程配对设备、免密直连与普通本机浏览器行为不变，且不把 Cookie 存在当作放行依据（无效凭据由官方拒绝返回 401）。
- **为插件路由统一增加 HTTP Method 守卫，阻断本机 GET-CSRF（`src/routes/register.ts`, `test/routes-contract.test.js`）**：
  - 适配 DSH 0.2.1+ `WebServer` 不按 `route.method` 分派的行为：对声明了 `method` 的路由自动包裹方法校验，非预期方法（如以 `GET` 访问 `clear-secret` / `revoke-all` / `clear-ip-stats` / `styles/reset` 等写接口）一律返回 `405 Method Not Allowed`。
- **修复 3081 代理转发 SSE 时客户端断开未销毁上游连接的问题（`src/gateway/server.ts`, `test/gateway.test.js`）**：
  - 在 `GatewayServer.proxyHttpRequest` 中补充 `res.on('close')` 监听，客户端关闭/刷新 SSE 或流式长连接时立即同步 `proxyReq.destroy()`，消除上游 socket 与监听器泄漏。

---

## [1.12.2] - 2026-12-18

### Fixed (修复 `proxyHost` 绑定 Tailscale/动态虚拟网卡时概率性 `EADDRNOTAVAIL` 无重试无恢复的问题，fixes #17)

- **`EADDRNOTAVAIL` 瞬态指数退避重试与错误码契约（`src/gateway/server.ts`, `src/auth/token.ts`）**：
  - `GatewayServer.start()` 遇到 `EADDRNOTAVAIL`（如系统休眠唤醒/开机时 Tailscale 尚未将地址回填到虚拟网卡）时不再直接进入终态 `error`，而是保持 `status = 'starting'`、不换端口，按指数退避序列（默认 `[250, 500, 1000, 2000, 4000, 4000, 4000]` ms，累计约 15.75s）自动重试；`close()` 可随时中止退避等待，不泄漏定时器；
  - 支持 `start({ retryOnAddrNotAvail: false })` 供手动重试与后台探测毫秒级快速返回；
  - `gatewayStatus` 新增 `errorCode`（如 `'EADDRNOTAVAIL'` / `'EADDRINUSE'`）与 `retrying` 字段，状态变更时触发 `gateway-status-updated` 事件。
- **后台自动恢复、手动重试接口与 SSE 实时通知（`src/index.ts`, `src/routes/api.ts`, `src/client/index.jsx`）**：
  - 启动期退避耗尽仍为 `EADDRNOTAVAIL` 时，守住用户设定的监听边界（不静默扩面到 `0.0.0.0`），启动每 10 秒低频检测 `isLocalBindHostAvailable(proxyHost)`，地址回到本机后自动重新绑定、更新状态并经 SSE 推送给前端，**无需重启 DSH**；
  - 新增 `POST /api/remote-mobile/retry-gateway` 路由（非 POST 返回 405），支持随时手动触发代理重连；
  - `POST /api/remote-mobile/update-options` 保存 `proxyHost` 时检测该地址当前是否分配在本机网卡上，缺失时返回 `proxyHostWarning` 风险提示（不硬拦截）。
- **前端与终端 Banner 精准提示（`src/client/components/NetworkCard.jsx`, `QrPairingCard.jsx`, `MainSection.jsx`, `src/client/api.js`, `src/client/i18n.js`, `src/index.ts`）**：
  - 启动重试窗口期展示蓝色「⏳ 安全接入代理正在启动...」，避免误闪失败红框；
  - 失败横幅与启动 Banner 按 `errorCode` 精准区分 `EADDRNOTAVAIL`（动态虚拟网卡未就绪 + 后台自动恢复 + 建议改回 `0.0.0.0`）与 `EADDRINUSE`（端口占用），并提供 **「🔄 立即重试」** 按钮；
  - 补充 `test/gateway.test.js` 与 `test/routes-contract.test.js` 回归测试。

---

## [1.12.1] - 2026-12-14

### Fixed (修复目录选择器在已解析为 `browse` 时的误报及非 `web` profile 写错配置路径，fixes #16)

- **按真实运行时能力判定目录选择器（`src/bridge/directory-picker.ts`）**：
  - `inspectRuntimeDirectoryPicker()` 优先读取官方服务 `ctx.get('directoryPicker')?.capability()?.kind`；当 `kind === 'browse'` 时（例如用户在 DSH 自身的 `connection.trustedHosts` 配置了 Tailscale MagicDNS 或反代域名，DSH `auto` 已自动解析为 `browse`）直接判定 `runtimeActive: true`、`needsWarning: false`，不再将「`auto` 处于启用态」误判为 `native`；
  - 兜底路径同步识别 `connection.allowsRemoteAuthorities === true` 以及 `auto` 动态挂载的内存 `directory-picker-browse` 条目；
  - 修正 `restartRequired` 语义：当 DSH `auto` 自身已解析为 `browse` 且未写入插件补丁时，`restartRequired` 保持 `false`，避免误导用户重启。
- **Patch 写入路径跟随当前运行 Profile（`src/bridge/directory-picker.ts`）**：
  - `resolveDirectoryPickerPatchPath()` 改为按优先级解析：`显式路径` > 运行时 `ctx.get('profileContext')?.patchPath`（或 `dir`） > 环境变量 `DSH_PROFILE_DIR` > 环境变量 `DSH_PROFILE` > 兜底 `profiles/web/cordis.patch.yml`，修复 DSH Desktop（`profiles/desktop`）及自定义 profile 下误写入 `profiles/web` 的问题。
- **文档与测试（`README.md`, `README_EN.md`, `test/directory-picker.test.js`）**：
  - 更新中英文 README Q12，说明 DSH `auto` 同时参考 `connection.trustedHosts`（`allowsRemoteAuthorities`），并区分 DSH 自身配置与插件白名单的作用边界；
  - 补充 `directoryPicker.capability()`、`allowsRemoteAuthorities` 及 `profileContext` / `DSH_PROFILE_DIR` / `DSH_PROFILE` 路径解析回归测试。

---

## [1.12.0] - 2026-12-09

### Added (全面兼容 DSH 0.2.3+ 新版鉴权与响应式架构)

- **接入官方 `connection.authentication` 标准认证提供者（`src/bridge/compat.ts`, `src/gateway/secret.ts`, `src/gateway/server.ts`, `src/index.ts`）**：
  - 自动探测 DSH `0.2.3-alpha.4+` 提供的 `connection.authentication.register()` 与 `connection.createPeer()`，采用双服务注入 `ctx.inject(['connection', 'connection.authentication'])` 与安全 `ctx.get(...)` 读取，避免触发新版 Cordis 严格依赖注入异常；旧版 DSH（`0.1.7 ~ 0.2.2`）自动回退原透明接管逻辑，零回归；
  - 引入与 `gatewaySecret` 隔离的进程内放行凭证（`x-dsh-rm-admitted`），入口处强制剥离外部客户端伪造值，仅对已通过门禁认证（`loopback` / `token` / `bypass-*`）的 HTTP 与 WebSocket Upgrade 请求下发，完美兼容官方 `remote-connection.readRoot` 的 Fetch `Headers`（无 `socket`）鉴权链路，彻底消除二次校验；
  - **按设备独立 Peer 实时强踢 WebSocket**：分别为本机回环、各已认证设备 Token、Tailscale / LAN 免密网段维护独立 `owner` Peer；当管理员注销单设备、一键注销全部设备或关闭免密直连时，立即调用对应 `peer.dispose()` 实时切断已建立的 WebSocket 长连接与流式响应，且不波及本机及其他设备。
- **路由匿名策略显式声明（`src/routes/api.ts`, `src/routes/register.ts`）**：
  - 为插件注册的全部 19 条路由统一声明 `auth: 'anonymous'`，适配 DSH `0.2.3+` `WebServer` 默认 `auth: 'required'` 策略，防止 `/auth` 登录页、`/api/remote-mobile/public-key` 及无头 CLI 状态接口被底座提前拦截为 401（实际访问控制仍由插件门禁严格保护）。
- **官方原生响应式 UI 自动让位（`src/bridge/compat.ts`, `src/styles/style-snippets.ts`, `src/routes/api.ts`, `src/client/components/StylesCard.jsx`）**：
  - 新增 `detectNativeResponsiveUi(ctx)`，通过 Cordis `loader.entries()` 探测宿主是否激活 `@deepseek-ai/dsh-client-ui-responsive`（不依赖脆弱的版本号解析）；
  - 命中新版 DSH 时自动跳过旧版 `preset-sidebar` 覆写与 `DRAGGABLE_NAV_SNIPPET` / `MOBILE_DISMISS_SNIPPET` 抽屉脚本，保留 `preset-settings`、`preset-main` 高密度排版与自定义 CSS 片段，并在设置页展示「已由 DSH 原生抽屉接管」提示；旧版 DSH 行为 100% 保持不变。

### Fixed (稳定性与细节优化)

- **修复 `index.html` CSS/JS 双重注入（`src/bridge/compat.ts`）**：`webserver/index-inject` 统一输出带 `id="dsh-..."` 的 `kind: 'html'` 行，与 `tapIndex` / `res.end` 保持严格幂等去重。
- **修复动态端口与原生 HTTPS 底座探测（`src/gateway/detector.ts`, `src/index.ts`）**：优先读取新版 `WebServer` 公开的 `host` / `port` / `protocol` 属性，准确识别 `--port 0` 系统分配端口；检测到底座启用原生 TLS（`https:`）时自动回退 `direct` 模式并给出提示，避免明文代理转发 HTTPS 报 502。
- **目录选择器补丁防重（`src/bridge/directory-picker.ts`）**：运行时探测到新版 `dsh-web-app` bundle 已内置 `ui-directory-picker-browse` 时跳过重复插入。
- **放开移动端双指缩放（`src/client/index.jsx`）**：移除 `viewport` 的 `maximum-scale=1.0, user-scalable=no`，方便手机端放大查看长代码块与表格。
- **清理残留的 `ctx.get(...) || ctx.xxx` 回退访问（`src/index.ts`, `src/bridge/compat.ts`, `src/gateway/detector.ts`）**：消除卸载竞态或未注入服务下触发 Cordis Proxy 异常的风险。
- **测试覆盖**：新增 `test/v2-auth-provider.test.js`（覆盖新版 Provider、Fetch Headers、伪造头剥离、WS Upgrade、按设备独立 Peer 实时强踢、双重注入防重、动态端口/TLS 探测、Cordis 严格 Proxy、原生响应式让位等），更新 `test/routes-contract.test.js` 与 `test/connection-binding.test.js`。

---

## [1.11.1] - 2026-12-07

### Fixed (修复 Windows / Linux / macOS 多网卡环境下局域网地址与二维码误选虚拟网卡，fixes #15)

- **问题背景**：`getLocalLanIp()` 此前仅精确匹配 `['en0', 'eth0', 'wlan0', 'Wi-Fi', 'en1', 'eth1']`，在 Windows（如 `以太网`、`WLAN`、`Wi-Fi 2`）及 Linux systemd 命名（如 `enp3s0`、`wlp2s0`）上会落回按系统枚举顺序取第一个私网 IP，导致 Hyper-V（`vEthernet (Default Switch)` / `172.20.x.x`）、WSL2、Docker 或移动热点（`本地连接*` / `192.168.137.x`）虚拟网卡排在物理网卡之前时，生成的局域网链接与二维码手机扫码后无法连通。
- **跨平台局域网网卡打分排序（`src/auth/tailscale.ts`）**：
  - 新增 `isLikelyVirtualInterface()`、`isLikelyPhysicalInterface()`、`scoreLanInterface()`、`rankLanCandidates()`、`selectBestLanIp()`，对所有非回环 IPv4 候选网卡统一打分排序；
  - 优先物理网卡（支持中英文与带编号命名，大小写不敏感），对 Hyper-V / WSL / Docker / VMware / VirtualBox / VPN / 热点 / 蓝牙等虚拟网卡降权（不硬过滤，纯虚拟环境仍可兜底），并对 `192.168.137.x` 及 `.1` 宿主机网桥网关地址做低权重降权微调；
  - `getAllNetworkIps()` 同步按推荐序输出并附带 `isVirtual` 标识。

### Added (支持首选局域网网卡持久化与设置页/二维码一键切换)

- **配置持久化与接口透传（`src/auth/token.ts`, `src/routes/api.ts`, `src/index.ts`）**：
  - `SessionStoreOptions` 与 `~/.dsh/remote-mobile/settings.json` 新增 `preferredLanInterface` 字段（空字符串表示自动推荐），指定网卡断连时自动回退到打分最高的可用物理网卡；
  - `GET /api/remote-mobile/status` 返回 `preferredLanInterface` 与排序后的 `networkIps`；
  - `POST /api/remote-mobile/update-options` 支持即时切换 `preferredLanInterface`（无需重启），返回最新 `lanIp` 与 `networkIps`；启动控制台日志同步采用首选网卡。
- **Web 设置页与二维码多网卡切换（`src/client/components/NetworkCard.jsx`, `QrPairingCard.jsx`, `MainSection.jsx`, `src/client/api.js`, `src/client/i18n.js`）**：
  - 检测到多张局域网网卡（或已手动指定网卡）时，在「本地局域网接入」卡片及「局域网扫码」二维码上方提供网卡下拉选择器（支持「自动推荐」及各候选网卡，虚拟网卡标注 `[虚拟]` / `[Virtual]`），切换后即时刷新访问链接、二维码与复制直链。
- **测试覆盖**：补充 `test/tailscale.test.js`（Windows 11 Hyper-V / ICS 复现场景、Linux systemd + Docker、macOS 多网卡、首选网卡覆盖与断连回退）、`test/settings-persistence.test.js` 与 `test/routes.test.js`。

---

## [1.11.0] - 2026-11-20

### Added (无 GUI 服务器可用：`code` 获取配对码、`password` 设置长期密码)

- **问题背景**：配对码与长期密码此前只能在「本机 Web UI → 设置 → 远程与移动端」获取。在 systemd / 容器 / NAS / 云主机这类没有图形界面的部署里，用户只能手写 `curl http://127.0.0.1:3081/api/remote-mobile/...`，既容易记错端口，也容易把密码留在 shell 历史里。
- **新增插件自带 CLI（`bin: dsh-remote-mobile`，源码 `src/cli/`）**：
  - `dsh-remote-mobile code` —— 查看配对码；**优先复用当前仍然有效的码**（`store.getActiveShortCode()`），没有或已过期才生成，`--new` 强制刷新；
  - `dsh-remote-mobile password` —— 设置 / 更新长期密码，交互式输入不回显，支持 `--stdin` 管道与 `--clear` 清除；
  - 通用参数：`--base-url` / `--port` / `--host` / `--token` / `--timeout` / `--dsh-home` / `--json`；`--json` 输出含 `code`、`expiresInSeconds`、`accessUrls`（局域网 / Tailscale / 配对入口）等字段，便于脚本集成。
- **端点发现（`src/cli/client.ts`）**：读取 `settings.json` 的 `proxyPort`，结合本机网卡 IP 依次探测 `3080/3081/3082/3083`，并用「响应必须包含 `success` + `proxy` 结构」识别本插件服务，避免把同端口的其他服务误判为 DSH。命令只走本机回环，插件门禁对 loopback 无条件放行，无需任何凭据；直连模式（核心监听网卡 IP）下可用 `--token` 携带已配对设备令牌。
- **离线兜底**：`password` 在 DSH 未运行或端口不可达时，直接以同等强度（复用 `hashSecret` 的 scrypt + 盐）写入 `settings.json`（保留 `allowLan` / `proxyPort` / `trustedHosts` 等既有字段、不落明文、权限 `0o600`），并明确提示「下次启动 `dsh web` 后生效」，支持「先设密码、再起服务」的初始化顺序。
- **状态接口新增 `pairingCode` 字段（`src/routes/api.ts`）**：仅在**本机操作者**请求时返回当前有效配对码（`{ code, expiresAt }`），供 CLI 窥视而不刷新。
  - 判定只看物理 Socket 地址，或受信网关上报的真实客户端 IP（`getClientIp` 读取的 `socket.__dsh_real_remote_address__` 仅在网关 Secret 校验通过后写入），**不采信可直接伪造的 `x-dsh-real-ip` 头**；
  - 外部设备的该字段恒为 `null`，响应体中不会出现任何码值（已有回归测试覆盖伪造头场景）。
- **测试**：新增 `test/cli.test.js`（32 项，含参数解析、报告渲染、候选端点推导、离线写入、用插件真实路由处理器起的回环 HTTP 端到端：生成码 → 窥视同码 → 设密码 → `hasSecret` → 清除 → 弱密码拒绝）；`test/routes.test.js` 新增「仅本机可见配对码 / 外部与伪造头均不可见」用例。
- **安装即用（新增 `src/cli/launcher.ts`）**：固定落位 `~/.local/bin`（POSIX），**不做多级回退、不写系统目录**（曾在 RC 期间试过「与 dsh 同目录优先」，但在上游尚未支持 `dsh <子命令>` 时多位置只会增加权限与覆盖风险，故收敛为单一位置）。上游一旦支持插件子命令，该落位模块与 PATH 启发式将整体移除。`dsh plugin --profile web add dsh-remote-mobile` 只会把可执行链接放进 profile 的 `node_modules/.bin`，而该目录不在 `PATH` —— 用户装完敲 `dsh-remote-mobile` 依然是「未找到命令」。插件激活时现在会把一个三行包装脚本落位到 `~/.local/bin/dsh-remote-mobile`（POSIX 平台；现代发行版该目录默认在 `PATH` 内），实现：
  - **幂等 + 自愈**：内容一致不动文件，安装路径变化（换 profile / 升级）时自动重写；
  - **失败不阻断**：只读 HOME、权限不足等异常仅体现在启动 Banner 的提示里，不影响插件本身；
  - **不覆盖全局安装**：已用 `npm i -g` 的场景保持原样；
  - 启动 Banner 新增一行 `CLI ...`，就绪时提示可直接执行，`~/.local/bin` 不在 `PATH` 时打印可粘贴的 `export PATH=...` 命令。
  - 测试：新增 `test/cli-launcher.test.js`（15 项，覆盖 Windows 跳过、生成脚本、幂等、路径自愈、PATH 判定、CLI 缺失、HOME 不可写、Banner 文案，以及 systemd 进程 PATH 与登录 shell 的差异）。
- **安全护栏（审计修复）**：
  - 缺少子命令时的裸参数（如 `dsh-remote-mobile Abcdef12345`）此前会被隐式当作 `password` 的明文参数，误敲即改密；现在返回用法错误（退出码 2），密码只能通过显式 `password` 子命令设置；
  - `--base-url` 指向**非本机**地址时，`password` 会先警告「密码将以明文发送到 <host>」（本机端点不出网卡，无需提醒）；
  - 交互式隐藏输入补 Ctrl+D（EOF）取消，避免 raw 模式下挂在等待里。
- **超时与重试**：动作请求（生成配对码 / 写密码）默认超时放宽到 `8000ms`（原 2500ms 在低配服务器冷启动时偶发超时），端点探测仍收敛到 `2000ms` 以便快速跳过无效候选；超时类失败自动重试一次，仍失败时提示用 `--timeout` 加大。
- **文档**：README / README_EN 新增「无 GUI 服务器：命令行获取配对码 / 设置密码」章节（含 `npx` 与全局安装方式、输出样例、行为约定与直连模式说明）。

### Fixed (PR 审查修复：代理模式配对码边界、launcher 防覆写、CLI 失败语义)

- **代理模式 / 同机反代下状态接口误暴露配对码（`src/auth/local-operator.ts`, `src/bridge/compat.ts`, `src/routes/api.ts`）**：
  - 旧实现用 `getClientIp()` 判断本机，而受信网关与同机反向代理的物理连接同样是 `127.0.0.1`，导致外部已认证设备也能读到 `pairingCode`；
  - 改为在底座虚拟化层完成「物理 socket + 网关 Secret + 反代头」三重校验后写入不可伪造的 Symbol 标记，路由层只认该标记；
  - 新增 proxy 模式、同机反代、受信网关外部客户端、伪造 `x-dsh-real-ip`/`XFF` 回归测试，并直接断言 `/api/remote-mobile/status` 的响应体不泄漏码值。
- **launcher 防覆写与测试隔离（`src/cli/launcher.ts`, `src/index.ts`）**：
  - 写入前先 `lstatSync`：软链接、目录、用户自建脚本（不含插件标记）一律跳过，避免沿软链接把 npm 全局安装的真实 JS 覆写成 shell 脚本；
  - 包装脚本的目标路径改用 POSIX 单引号转义，避免 `$` / 反引号被 shell 展开；
  - `node --test` 环境跳过自动落位，避免测试写入真实 `~/.local/bin`。
- **CLI 失败语义（`src/cli/client.ts`, `src/cli/index.ts`）**：
  - `probeEndpoint` 不再把 401/403 当作「未找到服务」；新增 `findEndpointDetailed()` 透传鉴权失败，`code` / `password` 直接报错退出；
  - 显式 `--base-url` 连接失败时不再回退写本机 `settings.json`；只有未指定目标且自动探测不到服务，或显式 `--offline` 时才离线写入。
- **版本与依赖**：rebase 最新 `master`（含 v1.10.5），保留 1.10.5 与 1.11.0 两段 CHANGELOG，`package.json` / `package-lock.json` / 客户端版本统一为 `1.11.0`。

> 说明：DSH 启动器的子命令（`dsh <profile>`、`dsh plugin`）由官方 CLI 固定实现，第三方插件无法注册新的 `dsh xxx` 子命令（`parseDshArgs` 只识别 `<profile>` 与 `plugin`）。因此 CLI 以插件包自带可执行文件 `dsh-remote-mobile` 提供，并与 `dsh` 共用同一个 `$DSH_HOME`。

---

## [1.10.5] - 2026-11-20

### Fixed (DSH 0.2.2-rc.x 适配：connection 服务迟到就绪导致鉴权接管失手、/connect 始终 401)

- **问题背景**：DSH 0.2.2-rc.x（实测 `0.2.2-rc.3` / `rc.5`）上插件 1.10.4 出现「找不到服务端的 `connection` 服务」——官方临时 Token 鉴权始终未被接管，`/connect` 恒返回 401，手机扫码/密码登录成功后页面停在「未连接」。
- **根因一：接管只依赖一次同步 `ctx.get` + 一条 `ctx.inject`（`src/bridge/compat.ts`, `src/index.ts`）**：
  - 官方 `@deepseek-ai/dsh-client-connection` 的 `apply()` 是**异步**的：内部要 `await` 凭据服务并 `BrowserAuth.create()` 落盘签名密钥后才 `new HostConnectionService(...)` 注册服务；插件 `apply` 执行的瞬间 `ctx.get('connection')` 必然是 `undefined`（0.2.2-rc.x 里这段耗时进一步拉长）。
  - 旧实现退回单条 `ctx.inject(['connection'], cb)`，而该调用的异常会被 `try/catch` 静默吞掉；一旦宿主对动态注入做了作用域隔离或注入回调抛错，接管**永久不会发生**，也再无补救。
  - 新增导出 `bindConnectionAuth(ctx, store, options)`：**立即探测**（`ctx.get` / `ctx.root.get` / `ctx.connection`）+ **动态注入** + **`internal/service` 全局事件** + **有界轮询（默认 500ms × 30s，`unref` 不阻塞宿主退出）** 四条彼此独立的通道兜底，支持服务迟到就绪与运行期热重载后的新实例自动接管；插件卸载/热重载时由 `dispose()` 统一解绑注入句柄、事件监听与定时器。
- **根因二：`/connect` 未纳入接管范围（`src/bridge/compat.ts`）**：
  - 官方 `authorizeConnect` 只接受携带**本次进程 launchToken** 的 `GET` 请求，其余一律 401；而移动端根本拿不到桌面端启动时打印的临时 token。
  - 现在 `takeOverConnectionAuth` 一并接管 `connection.authorizeConnect`：非 `GET`、服务已 `disposed`、未授权外部请求或显式携带 `token` 参数（含合法/错误/多值 token）的请求均交回官方处理；已通过本插件门禁（扫码配对 / 长期密码 / 免密直连）且未携带 `token` 参数的 `GET /connect` 直接 `302 → ./` 回到应用根路径。
- **客户端插件在 DSH 0.2.2 上永远 pending（`src/client/index.jsx`, `package.json`）**：
  - 客户端 `inject` 曾声明 `["slots", "locale", "connection", "settingsScope", "remote"]`，其中 `settingsScope` 与 `remote` 在 0.2.2（含 rc.x）浏览器端运行时中并不存在；Cordis 对数组形式 `inject` 是硬依赖，只要有一个名字取不到，整个客户端插件就停在 `pending (waiting for services: ...)`，设置面板（扫码 / 设备管理 / 样式）不会挂载。
  - 收敛为真正使用且确实存在的 `["slots", "locale"]`（其余服务在客户端代码中并未使用）；
  - `package.json` 的 `dsh.client.inject` 移除已不存在的 `@deepseek-ai/dsh-client-runtime`，保留 connection / ui-settings / ui-sidebar 三个真实客户端模块。
- **测试覆盖（`test/connection-binding.test.js`、`test/connection-takeover.test.js`、`test/client-bundle.test.js`）**：
  - 覆盖服务未注册时不误接管、`internal/service` 事件迟到接管、`ctx.inject` 通道接管、注入与事件均失效时轮询兜底、轮询超时退出、`connection` 热重载二次接管、`onAttached` 实参校验、`dispose` 解绑注入与事件监听、接管幂等；
  - 覆盖 `/connect` 边界形态：未授权外部设备保持官方 401、已配对手机无 token 时 302 回根路径、携带合法 token 走官方 `./api/remote.mux` 换取 Cookie、携带错误/多值 token 或非 GET / `disposed` 状态均保持交回官方处理；
  - 覆盖客户端 bundle 的 `inject` 依赖收敛回归断言。
- **实机验证（dsh 0.2.2-rc.3 / rc.5，web profile）**：启动横幅恢复「官方临时 Token 鉴权已接管」；网关模拟手机配对后 `/connect` 返回 `302 location: ./`（原为 `401`），`/` 与 `/api/remote-mobile/status` 均 200。

---

## [1.10.4] - 2026-11-16

### Fixed (解决 Issue #12 · 停止对纯本机回环请求注入标准转发头，修复 loopback-only 生态插件全量 403)

- **问题背景**：此前在 `src/bridge/compat.ts` 的门禁放行回调中，插件会无条件对所有请求写入 `x-real-ip`、`x-forwarded-for` 与 `x-forwarded-host`。当用户从桌面端本机回环（`127.0.0.1`）直连时，原本干净的本机请求也会被强行注入 `x-forwarded-for: 127.0.0.1`，导致遵循标准 loopback 围栏语义（只要存在 `x-forwarded-for` 即判定为经代理转发）的生态插件（如 `@linxin666/dsh-session-archive`）将本机请求误判为外部代理，全量返回 `403 forbidden: loopback-only`。
- **精准收敛标准转发头注入（`src/bridge/compat.ts`）**：
  - 保留内部专用头 `x-dsh-real-ip` 的写入，确保本插件自身的路由层（`getRealClientIp`）与安全审计逻辑不受影响；
  - 仅对**受信网关转发**（`trustedGateway`）、**外部物理网络直连**（`!isLoopbackSocket`）或**同机反向代理**（`!isLoopbackRequest(req)`）流量注入/净化 `x-real-ip`、`x-forwarded-for` 与 `x-forwarded-host`；
  - 纯本机回环直连请求不再写入上述标准转发头，恢复标准的直连 HTTP 请求头语义。
- **注释与测试覆盖（`src/auth/gate.ts`, `test/compat.test.js`）**：
  - 同步更新 `isLoopbackRequest` 的注释说明；
  - 在 `test/compat.test.js` 新增“纯本机回环直连不注入 `x-forwarded-for` / `x-real-ip` / `x-forwarded-host`”回归测试。

---

## [1.10.3] - 2026-11-03

### Fixed (解决 Issue #11 · 挂载网关生命周期至 ctx.effect，解决 DSH Desktop 更新重启失败与进程退出挂起)

- **问题背景**：在 DSH Desktop（Electron 环境）中执行「更新并重启」时，宿主 shell 发送 shutdown 并断开 IPC，等待 Node.js 事件循环排空以实现优雅关停（graceful teardown）。由于旧版插件仅在 `ctx.on('dispose')` 上挂载网关关闭逻辑，而宿主在关闭 host 进程时并不会触发 `dispose` 事件（仅执行 `ctx.effect` 注册的 Teardown 清理回调），导致安全接入代理 HTTP Server（默认 `0.0.0.0:3081`）持续保持监听句柄，事件循环无法自然排空。10 秒后触发宿主优雅退出超时（`graceful deadline exceeded`），导致桌面端更新 100% 失败并报错退出。
- **生命周期注册对齐宿主规范（`src/index.ts`）**：
  - 抽取网关关闭与清理逻辑为幂等的 `cleanupGateway` 函数；
  - 优先通过 `ctx.effect(() => cleanupGateway, 'dsh-remote-mobile:gateway-lifecycle')` 将网关生命周期与宿主副作用体系绑定，与 `registerWebRoutes` 的生命周期管理保持高度一致；
  - 保留 `ctx.on?.('dispose', cleanupGateway)` 作为旧宿主环境及显式卸载/重载场景的兜底，并增加内部防重守卫确保幂等执行。
- **强化安全接入代理关停与防死锁保护（`src/gateway/server.ts`）**：
  - `GatewayServer.close()` 主动调用 Node.js 18.2+ 原生连接清理 API（`closeIdleConnections?.()` 与 `closeAllConnections?.()`），彻底释放所有残留连接；
  - 引入 2 秒超时兜底保护机制（`setTimeout` + `Promise.race` 逻辑），防止底层套接字在极端异常时未触发回调造成事件循环挂死。
- **测试覆盖（`test/lifecycle.test.js`）**：
  - 新增全套生命周期与优雅退出测试，覆盖 `ctx.effect` 规范绑定、`cleanupGateway` 重复触发的幂等性、未监听时安全退出、原生连接清理方法调用以及底座挂起时的 2 秒超时兜底。

---

## [1.10.2] - 2026-10-30

### Added & Fixed (移动端添加工作区 / 选择文件夹受限检测与一键开启网页目录选择器)

- **问题背景**：DSH 官方默认目录选择器 `dsh-host-directory-picker-auto`（`id: directory-picker`）仅在进程启动时根据 `webServer.host` 是否绑定 `127.0.0.1` 回环来判断“本机 / 远程”。由于本插件默认采用安全接入代理模式（DSH 核心保持 `127.0.0.1:3080` 回环，由 `3081` 代理对外），手机端点击「添加工作区 / 选择文件夹」时会被 `auto` 误判为本机桌面操作，将原生文件夹选择窗（`native`）弹在 PC 屏幕上，导致手机端一直等待且无法添加工作区。
- **双维度精准状态检测（`src/bridge/directory-picker.ts`）**：
  - 结合 Cordis 运行时 `loader.entries()` 与 `~/.dsh/profiles/web/cordis.patch.yml` 配置文件解析，精准识别当前是否已启用应用内网页目录选择器（`@deepseek-ai/dsh-host-directory-picker-browse` + `@deepseek-ai/dsh-client-ui-directory-picker-browse`）、是否仅部分配置（`patchPartial`）、是否待重启/热重载生效（`restartRequired`），以及是否需要展示受限提醒（`needsWarning`）；
  - `/api/remote-mobile/status` 新增 `directoryPicker` 状态契约字段；终端启动就绪横幅（`printReadyBanner`）在未开启网页目录选择器时同步输出友好提示。
- **严格幂等去重的补丁写入与无损还原**：
  - 新增 `POST /api/remote-mobile/directory-picker` 路由（`exact` 契约），支持在 Web 设置页一键开启（`enabled: true`）或恢复 PC 原生目录选择器（`enabled: false`）；
  - **严格结构化去重**：写入 `~/.dsh/profiles/web/cordis.patch.yml` 时，若已存在 `- id: directory-picker`（未设 `disabled` 或为 `false`）则就地更新为 `disabled: true` 并清理重复块；对 `directory-picker-browse` 与 `ui-directory-picker-browse` 逐项独立查重，仅补充缺失项，绝不产生重复条目；
  - **安全无损还原**：恢复 PC 原生目录选择器时，仅移除与目录选择器相关的禁用项、两个 `browse` 子项及专属注释，若与其它插件共用 `- insert:` 块则完整保留共用块与用户其它配置。
- **设置面板醒目提醒横幅与常驻控制区**：
  - **顶部醒目提醒横幅（`MainSection.jsx`）**：当处于回环核心且未启用 `browse` 模式时，在「设置 -> 远程与移动端」顶部展示醒目提醒，提供 **「⚡ 一键开启网页目录选择器」** 与 **「📋 复制 YAML 配置」** 按钮；写入后若尚未热重载生效，自动切换为蓝色待生效提示；
  - **「接入」页签常驻开关（`ProxyConfigCard.jsx`）**：在「接入代理配置」卡片底部常驻展示当前目录选择器状态与目标 `cordis.patch.yml` 路径，支持随时一键开启或点击 **「🔄 恢复 PC 原生目录选择器」** 撤回配置；中英文国际化（`i18n.js`）及中英文 README（`Q12`）同步更新。
- **测试覆盖**：新增 `test/directory-picker.test.js`，覆盖空配置检测、多次调用严格幂等去重、已有 `directory-picker` 就地更新、单边 `browse` 缺失补齐、共用 `insert` 块无损还原、运行时 Loader 状态探测及 API 路由闭环。

---

## [1.10.1] - 2026-10-24

### Fixed (解决 Issue #9 · 适配 DSH 0.2.1 路由契约并修复对外端口来源)

- **DSH 0.2.1+ 路由契约兼容**：18 条 API 路由显式声明 `kind: 'exact'`，不再因缺少 `kind` 全部进入 `prefixes` 表。修复插件重复激活、组件级关闭/启用或热重载时抛出 `webserver: duplicate undefined route "/api/remote-mobile/public-key"`，导致条目启用失败的问题。
- **路由生命周期管理**：新增 `src/routes/register.ts`，通过 `ctx.effect` 收集 `WebServer.register()` 返回的 disposer，在插件 dispose/热重载时撤销全部路由；注册中途失败会回滚已注册路由。没有 `ctx.effect` 的旧宿主降级使用 `ctx.on('dispose')` 回收。
- **消除 prefix 误匹配**：`/api/remote-mobile/public-key/foo` 等未知子路径不再命中父级 handler，路由恢复严格的 exact 语义。
- **对外端口来源统一**：新增 `src/client/utils/access.js`，二维码、复制链接和网络地址卡片统一使用 `status.proxy.activePort`；移除 `window.location.port` 与硬编码 `3080` 兜底，修复在 3080 / DSH Desktop 50905 页面复制或扫码得到不可访问端口的问题。
- **代理未就绪处理**：`activePort` 缺失或非法时不再生成错误链接，改为提示“安全接入代理未就绪”并禁用相关复制/二维码操作；中英文文案同步。
- **测试覆盖**：
  - 新增 `test/routes-contract.test.js`，覆盖 18 条路由 exact 契约、dispose 撤销、同一 WebServer 二次注册、注册失败回滚及旧宿主降级；
  - 新增 `test/access-port.test.js`，覆盖端口解析与直达链接构造；
  - `test/client-bundle.test.js` 增加打包产物中禁止 `window.location.port` 的防回归断言。
- **升级提示**：DSH 0.2.1+ 的 WebServer 不按 `method` 字段分派，本次保留该字段用于旧版兼容；升级到 1.10.1 后建议重启一次 DSH，以清理由 1.10.0 旧代码遗留在当前进程中的路由。

---

## [1.10.0] - 2026-10-21

### Added & Fixed (解决 Issue #8 · 适配 DSH 0.2.1+ 核心禁止监听 0.0.0.0，内置智能自适应安全接入代理)

- **命名与模式调整**：`mode` 的 `gateway` 改为 `proxy`，`gatewayPort` / `gatewayHost` 改为 `proxyPort` / `proxyHost`；`auto` 模式移除，默认 `proxy`，核心已对外监听时回退 `direct`。用户可见文案统一为“安全接入代理（Proxy）”，避免与网络网关混淆。内部 `GatewayServer` 类名保持不变。
- **设置页接入配置**：新增「接入代理配置」卡片，可编辑 `mode` / `proxyPort` / `proxyHost` / `trustedHosts`；保存后提示需重启 DSH 生效。
- **启动失败友好提示**：精确匹配 DSH 的 `webserver` 通配地址错误，在进程退出后追加配置文件路径与处理步骤；其他启动错误不会触发。
- **双层体系解耦与代理握手 Secret 闭环（修复真实 IP 丢失与防暴破失效）**：
  - **根本矛盾解耦**：彻底拆分物理 Socket IP（`getPhysicalSocketIp`）与业务有效客户端 IP（代理转发头 / 底座补丁内计算）。代理到底座物理 Socket 恒为 `127.0.0.1`，底座补丁绝不因代理携带外部真实 IP 而误判物理 Socket 逃逸回环、杜绝二次无条件洗白抵消安全策略；
  - **Secret 进程级安全握手**：新增 `src/gateway/secret.ts`，基于 `crypto.randomBytes(32)` 生成高强度内部密钥，通过 `WeakMap<server, secret>` 深度支持 Cordis 插件热重载与多实例隔离；
  - **三头强制净化与同步**：底座补丁在物理 Socket 为回环且 Secret 恒定时间比对（`crypto.timingSafeEqual`）一致时，才采纳有效真实 IP，并同步覆盖 `x-dsh-real-ip`、`x-real-ip` 与 `x-forwarded-for`，随后安全抹除私密 Secret 头；客户端伪造头被一律纠正为物理 Socket IP，防暴破与审计精准绑定外部真实客户端。
- **模式判定顺序保护与动态 Host 白名单（修复 0.0.0.0 模式误切与 DNS-Rebinding）**：
  - **proxy-first 模式判定**：`detectServerMode` 默认 `proxy`；核心回环时启用安全接入代理，检测到 `0.0.0.0` 或具体网卡 IP 时自动回退 `direct`，兼容旧版 DSH；仅当确认生效为 `proxy` 时，才将内部 proxyTarget 规范化为回环地址；
  - **动态 Host 白名单校验 (`isHostAllowed`)**：安全接入代理在接收请求第一步严格校验 Host 主机名（本机网卡 IP 短缓存 + Tailscale CGNAT + 回环 + 静态 trustedHosts），未知域名直接 400 阻断，杜绝 DNS-Rebinding 攻击；外部端口不参与信任判定，以兼容反向代理、TLS 终结与端口映射。
- **Host 与 Origin 成对虚拟化决策矩阵（解决 /auth 登录错位 403 与生态插件拦截）**：
  - **固定执行顺序**：`Host 白名单校验 -> 门禁鉴权与 gateResult 标记 -> 跨站写拦截 (在虚拟化之前执行) -> 成对虚拟化 -> 注入 Secret 与 real-ip -> 转发`；
  - **跨站写请求全量拦截**：非 GET/HEAD 请求不论回环还是外部，若携带恶意 `Origin`、不透明 `Origin: null` 或无 Origin 但携带 `Sec-Fetch-Site: cross-site`，一律在虚拟化改写前 403 阻断；
  - **成对改写原则**：
    - `public` 路径（如 `/auth`）与外部已认证流量：在确认同源或本地等价后，`Host` 与 `Origin` 成对虚拟化为内部核心权威源，彻底杜绝下游因 Host/Origin 错位导致的 403 拒绝；跨站 Origin 绝不洗白，原样保留供下游 CSRF 拦截；
    - `loopback` 本机流量：成对规范化本地 Host 变体与 Origin，`Origin: null` 严格保持原样防跨站。
- **WebSocket 代理闭环与超时机制完善**：
  - **握手超时保护**：握手阶段设置超时守护（默认 10s），协议升级为 101 成功后立即清除超时，保障长连接 WebSocket 不被误杀；
  - **非 101 状态透明透传**：捕获底座的 403 / 401 等 HTTP 响应头与 Body 并原样返回给客户端；CSWSH 跨站拦截前置阻断。
- **状态机与前端卡片联动**：
  - `SessionStore` 提供标准的安全接入代理状态机（`stopped | starting | running | error`）；
  - `/api/remote-mobile/status` 返回 `proxy.running` 与 `proxy.error` 完整契约；前端卡片在安全接入代理未就绪或端口冲突时展示友好警示横幅。
- **direct 模式与反向代理场景加固（复审补丁）**：
  - **direct 模式 Host/WS 白名单**：非回环请求必须先通过 Host 静态白名单（本机网卡 IP / 回环 / 静态 `trustedHosts`），否则 403；WebSocket Upgrade 增加 Host + Origin 同源校验，阻断 direct 模式下的 DNS-Rebinding 与 CSWSH；
  - **反向代理/端口映射兼容**：Host 白名单只校验主机名，不再强制外部端口等于代理 `boundPort`；`isSameOriginOrLocalEquivalent` 在协议一致的前提下兼容 80/443 默认端口；`X-Forwarded-Proto` 与 302 `Location` 保留外部 HTTPS，避免反代场景降级或 400/403；
  - **反代回环/LAN 免密绕过修复**：同机 127 反代通过外部 Host、LAN/Tailscale 反代通过 `X-Forwarded-*` 识别为代理流量，不再走 `isLoopbackRequest` / `allowLan` / `allowTailscale` 免密；受信代理通过内部 Secret 打标例外，并优先使用 `X-Forwarded-For` 首个合法 IP 作为真实来源；WebSocket Upgrade 同样覆盖；
  - **配置错误兜底**：`detectServerMode` 遇到 “proxy + 具体 LAN IP” 配置错误时由 `apply` 捕获并回退 direct，同时输出 Banner 警告；`printReadyBanner` 在等待安全接入代理后重新检查 `disposed`，避免 dispose 后重新注入 Secret/补丁；
  - **本机 3080 根路径回归修复**：`isLoopbackRequest` 现在只把**外部值**的 `X-Forwarded-For` / `X-Real-IP` / `X-Forwarded-Host` 或 `X-Forwarded-Proto` 当作反向代理信号，插件自身为 loopback 请求注入的 `127.0.0.1` 头不再误伤；修复“3080 根路径被 DSH 官方 401 拦截，但 3081 正常”的回归；
  - **测试隔离修复**：`SessionStore` 在测试环境且未显式指定 `devicesFile` 时自动使用 `/tmp/dsh-rm-test-devices-*.json`，不再写入真实的 `~/.dsh/remote-mobile/devices.json`；修复反复运行 `npm test` 会持续产生 `127.0.0.1 / iPhone` 假设备的问题，并新增隔离回归测试；
  - **测试补充**：新增 direct 模式 DNS-Rebinding/CSWSH、反向代理端口/默认端口/HTTPS Location、代理外部来源真实 IP 注入、内部 127 Forwarded 头回归等用例。`npm test` 会先构建 server/client；在 Node 20.12 / OpenSSL 3 下，全量 155 项中 154 项通过，1 项（PKCS#1 v1.5 legacy）因 CVE-2023-46809 自动跳过，OAEP 主路径正常通过。
  - **反代部署要求**：反向代理必须保留外部 Host，并透传 `X-Forwarded-For` / `X-Forwarded-Host` / `X-Forwarded-Proto`。若 Host 被改写为 `127.0.0.1` 且没有任何 Forwarded 头，插件无法区分本机浏览器与同机反代；LAN/Tailscale 反代若缺少 Forwarded 头也可能被误判为真实局域网客户端。
- **测试覆盖与基础设施**：
  - 新增专用安全测试套件 `test/gateway-security.test.js`，包含模式判定、防暴破锁定真实 IP、Secret 伪造防御与 WeakMap 热重载、Drive-by 跨站拦截、本地变体等价放行、换 Wi-Fi 动态 IP 注入测试钩子（`setMockNetworkIps` / `clearNetworkIpCache`）、真实 DSH 0.2.1 风格 `/auth` + `/verify` 登录链路、WebSocket 代理闭环、direct 模式 DNS-Rebinding/CSWSH、反向代理端口与外部来源真实 IP 注入等核心用例。
- **文档更新**：
  - 更新中英文 README，提供老用户升级至 DSH 0.2.1+ 的 YAML 配置对比示例，新增 `trustedHosts` / 反向代理 Host、XFF、XFP 配置说明，并明确安全接入代理默认绑定 `0.0.0.0:3081` 的安全权衡与直连模式注意事项。

---

## [1.9.1] - 2026-10-17

### Fixed (解决 Issue #7 · 修复 /auth 登录页内联脚本语法错误导致局域网密码登录完全失效)

- **修复登录页内联脚本模板转义缺陷**：在 1.8.0 引入子路径/网关前缀自适应时，`src/routes/login-page.ts` 内使用 ES6 模板字符串拼接登录页内联 `<script>`，其中第 344/356/365 行的正则字面量写为 `window.location.pathname.replace(/\/auth\/?$/, ...)`。外层模板字符串反引号在求值时将 `\/` 折叠为 `/`，导致下发给客户端浏览器的内联脚本退化为 `replace(//auth/?$, ...)`，被 JS 词法解析器识别为单行注释吞掉后续代码并抛出 `SyntaxError: Unexpected token 'return'`：
  - 内联脚本因此整体中断执行，表单 submit 监听器、`doVerify()`、RSA 密钥提取与 `/api/remote-mobile/verify` 接口调用均未注册，表现为局域网设备输入正确长期密码点击「立即授权连接」无任何反应，输入错误密码也无错误提示并退化为原生 GET 刷新；
  - 现改用 `new RegExp('/auth/?$')` 显式构造正则对象，彻底消除模板字符串与正则字面量转义规则的歧义与折叠风险。
- **测试覆盖与语法保障**：
  - 在 `test/routes.test.js` 中新增针对中英双语 `/auth` 页面内联 `<script>` 的自动化测试，通过 `new Function(...)` 语法解析并断言无 `SyntaxError`，且严禁出现未转义退化的 `//auth` 注释；
  - 在 `test/compat.test.js` 中新增对所有注入到客户端的 5 个 Snippet 脚本的 `new Function(...)` 语法合法性全量断言。

---

## [1.9.0] - 2026-10-09

### Fixed (适配 DSH 0.1.7+ 配置存储变更，修复插件配置无法持久化)

- **配置持久化迁移**：DSH 自 **0.1.7** 起（最早见于 v0.1.7-alpha.1 的 release notes，0.2.x 延续）官方已弃用 `~/.dsh/settings.yaml` 作为实时配置源（启动时一次性迁移进当前 profile 的 `cordis.patch.yml` 并改名为 `settings.yaml.imported`）。原实现持续写回该文件，导致免密开关、长期密码哈希、限频/锁定阈值在升级后无法持久化（重启即回落默认）：
  - 新增插件自有配置 `~/.dsh/remote-mobile/settings.json`（JSON、临时文件原子替换、权限 `0o600`），由 `SessionStore` 读写；
  - 首次启动自动从旧 `settings.yaml` / `settings.yaml.imported` 一次性迁移，救回既有长期密码与限频配置；
  - 保留旧版 `ctx.settings.register` 集成作为旧版 DSH 的尽力兼容（0.1.7+ 的 `SettingsForms` 无该 API，会安全跳过）。
- **防止已清空的密码复活**：配置迁移仅在自有 `settings.json` 不存在时执行一次；一旦自有配置存在，旧 `settings.yaml.imported` 不再参与合并，避免用户清空长期密码后重启又被旧值救回。决策逻辑抽为纯函数 `resolveInitialStoreOptions()` 并由单测锁定。
- **语言偏好读取适配**：`readGlobalLocale()` 改为优先读取当前 profile 的 `cordis.patch.yml`（locale entry），回退旧 `settings.yaml` / `settings.yaml.imported`，修复升级后登录页与接口语言恒为中文的问题。
- **测试**：新增 `test/settings-persistence.test.js` 覆盖自有配置读写、旧版迁移合并与 locale 解析。
- **文档**：README（中 / 英）更新配置存储位置与新增 FAQ Q8，说明 DSH 0.1.7+ 的 settings.yaml 迁移行为。

---

## [1.8.0] - 2026-10-08

### Fixed & Security (适配 NAS / 网关子路径前缀反代，修复静默失败与开放重定向)

- **子路径 / 反向代理前缀自适应**：
  - **前端设置面板与 SSE 长连接**：新增基于 `document.baseURI` 动态解析的 API 基础路径 `RM_API_BASE`，替换原先硬编码的 15 处 `/api/remote-mobile/...` 绝对路径。经统一网关子路径（如飞牛 fnOS `/app/dsh/`）反代时，请求不再丢失前缀，修复「点保存 / 生成配对码毫无反应」的静默失败；
  - **独立手机登录页**：`verifyApiUrl` 与 `successRedirectUrl` 改为按当前路径与 `<base>` 动态推导，登录校验及登录成功后的跳转均保持在网关子路径内；
  - **服务端 302 重定向**：新增 `resolveRedirectPath` / `resolveForwardedPrefix` 工具，使安全门禁（`gate.ts`）与 `/auth` 路由的重定向自动拼接 `X-Forwarded-Prefix`，不再跳出到宿主根路径。
- **错误处理与反馈**：
  - **请求层容错**：封装 `safeFetchJson`，统一捕获非 2xx、HTML 错误页等异常响应并透传服务端 `reason`，避免 `res.json()` 解析失败被 Promise 链静默吞掉；
  - **交互反馈**：设置面板与样式卡片补齐 `.catch` 与失败分支，改用 `showToast` / `showFeedback` 提示具体原因，杜绝操作无反馈。
- **安全加固**：严格校验 `X-Forwarded-Prefix`（`src/auth/prefix.ts`），仅接受同站绝对路径，拒绝 `//` 协议相对 URL、反斜杠、控制字符与协议前缀，防御开放重定向与 CRLF 注入。
- **文档**：README（中 / 英）新增 Q7，说明统一网关子路径部署注意事项、`X-Forwarded-Prefix` 依赖，以及本地回环 (127.0.0.1) 放行机制。

---

## [1.7.0] - 2026-09-15

### Fixed & Compatibility (解决 Issue #6 · 适配官方新版三栏布局与右侧边栏)
- **解决 Issue #6：修复官方右侧边栏引入导致移动端触摸/滑动/点击被全屏拦截**：
  - **Grid 轨道显式锚定**：官方新版（0.1.5-rc.1 及以上）引入右侧边栏（`_rightbarCol` / `@deepseek-ai/dsh-client-ui-sidebar-right`），整体外层 `_frame` 采用三栏 CSS Grid 布局。在移动端抽屉样式覆写（`preset-sidebar`）将左侧栏设为 `position: fixed` 后脱离了 Grid 自动放置流，导致后续列整体前移：中间正文 `_centerCol` 被移到第 1 轨（0px），而右侧边栏 `_rightbarCol` 被自动排入第 2 轨（1fr 全宽）并全屏覆盖在正文上方；其透明容器拦截了全部点击、滑动与触摸手势。现显式指定三列 Grid 轨道（`_sidebarCol` 绑定第 1 轨、`_centerCol` 绑定第 2 轨、`_rightbarCol` 绑定第 3 轨），彻底解决自动放置错位问题。
  - **右侧栏折叠态穿透防御**：在窄屏下为折叠状态的右侧栏（`[data-rightbar-collapsed]` 或未处于展开状态）设置宽度清零与 `pointer-events: none !important;`，展开时恢复 `pointer-events: auto`，杜绝任何透明占位层或边缘手柄拦截触摸手势。
  - **抽屉遮罩折叠态常驻兜底**：增强 `preset-sidebar` 中的全屏遮罩规则，当侧边栏内部含有 `_collapsed` 折叠类时，强制禁止渲染 `::after` 遮罩，防止页面异步加载或属性未就绪时遮罩常驻阻挡操作。
  - **正文点击拦截双重守卫**：在网关层注入的移动端点击监听脚本（`MOBILE_DISMISS_SNIPPET`）中引入对侧边栏内部 `_collapsed` 类的状态检查，仅在侧边栏真正处于展开状态时才拦截正文点击以收起抽屉；在侧边栏已折叠时绝不误拦截任何主工作区操作。

---

## [1.6.0] - 2026-09-06

### Mobile UX (解决 Issue #5 · 移动端体验全面重构与极窄屏排版加固)
- **解决 Issue #5：设置面板移动端改上下堆叠（preset-settings）**：针对窄屏下设置弹窗左右并排导致右侧文字被挤压成单字一列的痛点，彻底重构布局。通过 `[role="dialog"]:has(nav)` 精准定位带导航弹窗，取消 `530px` 定宽与 `zoom: 0.88` 微缩；导航栏置顶横排并支持横向滑动手势，内容区 100% 铺满并恢复纵向自然滚动，移除横滑提示；常规通用 Modal 不受任何影响。
- **解决 Issue #5：侧边栏抽屉自适应宽度与触控区友好化（preset-sidebar）**：
  - 展开态抽屉宽度改为自适应 `width: min(85vw, 320px)`，告别 360px 窄屏或大屏手机沿用官方 280px 定宽的死板体验；
  - 条目行高增大到 `min-height: 44px`、次级操作按钮增大到 `min-width/height: 36px`，符合移动端人机交互规范，大幅降低误触；
  - **工作区与会话右侧操作按钮（更多操作 ⋯、新建会话 + 等）移动端常显**：彻底解决 PC 鼠标 hover 依赖在触屏上无法唤出操作按钮的痛点，结合标题容器自适应省略号截断防挤压；
  - **精准区分会话选中与操作点击（闭环 Issue #5 抽屉收起取舍）**：点击会话条目（`_sessionRow`）主体直接程序化收起抽屉丝滑回到主聊天区；而点击条目操作按钮（`_rowActions` / `⋯` / `+`）或点击工作区行（`_projectRow` 展开/折叠）继续被防误收起守卫保护，抽屉保持展开；
  - 折叠展开悬浮把手放大至 `44px`（圆角 12px），并通过 `top: max(12px, env(safe-area-inset-top))` 智能避让 iPhone 刘海屏、灵动岛与系统状态栏。
- **极窄屏弹窗与内边距紧凑化（解决 Issue #5 窄屏挤压）**：
  - 设置弹窗宽度由 `94vw` 提升至 `96vw`，圆角微调至 `14px`，消除手机屏幕两侧过宽的无用灰边；收紧官方 `[role="dialog"] [class*="_content"]` 默认过厚（24px~32px）的内边距为 `10px 4px`，为内部卡片释放出 35px 以上的宝贵横向宽度；
  - 将所有设置卡片（`DeviceListCard`、`NetworkCard`、`SecurityCard`、`SecretCard`、`ConfigCard`、`StylesCard`、`QrPairingCard`、`StorageCard`）的基础内边距由原本过宽的 `18px 20px` 统一调整为紧凑舒适的 `14px 14px`。
- **Tab 导航栏防文字折断与横滑支持（MainSection）**：给顶部页签按钮增加 `whiteSpace: nowrap` 与 `flexShrink: 0`，配合隐藏滚动条的弹性横向滑动（`overflow-x: auto`），彻底消除窄屏下“设备与安全”、“样式覆写”、“本地数据”等页签文字被挤压拆成两截的现象。
- **操作按钮防竖排挤压变形（SecurityCard 等）**：
  - 修复安全审计卡片中「🗑️ 清空审计日志」等按钮因左侧标题不可压缩而缺少换行保护，导致文字被挤压成每行两字竖排的狭长细框的问题；全面为操作按钮配置 `whiteSpace: nowrap`、`flexShrink: 0` 与 `marginLeft: auto`；
  - 容器统一重构为自适应 `flexWrap: wrap` 流式排版，宽屏下自然并排，窄屏下平滑换行靠右展示，按钮文字永远保持单行水平胶囊样式；
  - 优化设备卡片（`DeviceListCard`）头部布局，说明文字通栏独立展示，不再与「一键注销」按钮争抢水平宽度。
- **设置页样式片段列表移动端响应式折行**：修复窄屏下操作按钮组与双端开关在同一行溢出卡片右边界的问题，移除强制不收缩限制，支持开关组与按钮组弹性自适应换行。
- **网络接入卡片移动端响应式流式排版（NetworkCard）**：修复窄屏下 Tailscale 与本地局域网（LAN）接入项的「标题/状态」与「免密直连开关」并排挤压导致图标与文字撕裂拆行的问题。重构为结构化自适应流：标题与状态徽标通栏舒展展示，免密开关在窄屏自适应换行靠右；访问链接与复制按钮收纳为底色胶囊输入条，彻底消除移动端排版错乱。


### Stability & Lifecycle (生命周期与启动稳定性加固)
- **修复：底座 Patch 重载时的 inactive context 异常崩溃**。底座加载 `cordis.patch.yml`（如覆盖 `webserver` 监听 `0.0.0.0`）会触发服务重启与旧插件上下文注销（dispose）；原就绪横幅延时函数在已注销的 context 下通过原生定时器触发并访问 `ctx.webServer`，触发 Cordis 容器断言抛出 `cannot get required service "webServer" in inactive context` 导致进程退出。现引入闭包 `disposed` 状态标志、监听 `ctx.on('dispose')` 自动清理定时器，并对服务访问与异步回调执行全流程异常隔离兜底，彻底保证各种极端重载与时序下的平稳运行。
- **修复：消除 Cordis 特权属性访问隔离拦截**。移除直接对未注入特权属性（如 `ctx.scope`、`ctx.setTimeout`）的读取，规避 Cordis 严格隔离模式下的 `cannot get property "timer"/"scope" without inject` 报错。

### Compatibility (生态插件兼容与冲突防护)
- **新增：小鲸鱼悬浮按钮 (#dshRemoteWhale) 冲突防护**。针对第三方生态插件聚合打包时前端自适应逻辑在模块加载时自执行、容易与本插件产生移动端悬浮入口重复与手势交互冲突的问题：
  - 新增 `FORCE_DESKTOP_SUPPRESSION_SNIPPET`，在 HTML `<head>` 最前置注入 `sessionStorage.setItem('dsh-remote-force-desktop', '1')`，触发其内置的桌面模式逻辑，平滑避免其移动端 DOM 重复挂载；
  - 内置预设样式（`preset-sidebar`）补充 `#dshRemoteWhale` 与 `[data-dsh-plugin="remote-web-ui"]` 隐藏（`display: none !important`）规则，提供双重共存保障。
- **完善：文档新增单体插件安装指引**。说明聚合包打包机制对前端配置生效的影响，推荐按需单独安装单体功能插件，保持环境轻量清晰、互不干扰。

---

## [1.5.0] - 2026-09-04

### Compatibility (适配 dsh@0.1.2-rc.1 官方 Token 鉴权)
- **适配：透明接管官方底座临时 Token 鉴权，消除双重鉴权冗余**。DSH 0.1.2-rc.1 官方底座引入了进程级临时启动 Token（`?token=xxxx`）与全链路 RPC/WebSocket 401 阻断；装有本插件的用户在进程重启后，手机已配对的直连书签会遭遇官方 401 报错。现通过对底座 `connection` 服务（`authorizeIndex`、`requestRejection`、`browserAuth.isAuthenticated`）实施切面代理：凡通过本插件门禁（本机回环、Tailscale/LAN 免密直连、已扫码配对/长期密码认证）的请求直接放行，无需手动复制官方临时 Token，手机书签直连与局域网免密恢复丝滑体验；同时兼容保留官方原生合法 token 的换取逻辑。
- **优化：终端就绪输出专属卡片**。服务启动后在控制台打印美观的边框横幅，明确标注「官方临时 Token 鉴权已接管，PC/移动端访问无需携带官方token」，按类型列出本机回环、局域网、Tailscale 私网等可用直连地址，并附带设置页配置指引与项目文档链接。
- **优化：URL Token 提取解耦**。`extractTokenFromRequest` 优化参数提取，支持 `rm_token` 与 `auth_token`，避免官方 `token=` 干扰插件内部会话逻辑。

---

## [1.4.3] - 2026-09-03

### Fixed (缺陷修复)
- **修复：样式覆写启用后提问弹窗被全屏黑纱遮罩盖住且宽度被强制撑满**。`preset-sidebar` 的 `[class*="_frame"]` 选择器用后缀匹配，同时命中三栏布局帧（`pI_x6G_frame`）与提问卡片（`Mbwy4a_frame`，其 class 名同样含 `_frame`）。提问卡片没有 `data-sidebar-collapsed` 属性，被 `:not(...)::after` 规则叠加了 `position:fixed; inset:0; z-index:899; background:rgb(0 0 0/24%)` 的全屏黑纱（表现为弹窗上面多了一层遮罩），同时被 `width:100vw !important` 强制撑满、覆盖了自身 `max-width:var(--dsh-chat-content-width)` 导致不自适应宽度。现用 `:has([class*="_sidebarCol"])` 把 `_frame` 相关规则精确锁定到三栏布局帧，提问卡片不再被误伤。
- **修复：提问弹窗左右边距过宽、选项字号偏大**。`preset-main` 新增提问卡片适配（以官方稳定属性 `data-question-key` 为锚点）：左右内边距收窄到 `8px`（官方为 `calc(composer-side-clearance + 16px)`），选项标题字号 14px→13px、说明 14px→12.5px，行高同步收敛，标题微调 16px→15px，与对话正文紧凑排版保持一致。
- **修复：移动端侧边栏点击项目名称后抽屉被自动收起**。生态插件「点条目自动收回抽屉」增强会把条目内所有点击一律视为选中、下一帧程序化收起抽屉，导致选中高亮刚浮现，展开/收起箭头与新增/更多操作图标来不及操作抽屉就被关掉。现把防误收起守卫的记录范围从「条目内次级控件（按钮/箭头）」扩展到「条目任意部位（含项目名称主体）」，900ms 窗口内的程序化收起调用被吞掉，抽屉保持展开；真实点击收起按钮与点抽屉外暗处收起的官方行为不受影响。

---

## [1.4.2] - 2026-08-26

### Features (新功能)
- **新版本更新提醒**：设置面板打开时从 npm registry 拉取 `dsh-remote-mobile` 最新版本号，与当前安装版本做语义化版本比较；**仅当检测到新版本**时，在标题版本号旁显示一个小巧的红色提醒「🚀 发现新版本 vX.Y.Z」，点击直达 npm 对应发布页。拉取失败（离线 / 网络异常）或已是最新版本时完全不显示，不干扰界面，也无需前端轮询。

### Docs (文档)
- **README「这是什么」章节补充手机端样式适配说明**：说明插件针对 DSH 界面做的移动端样式适配（侧边栏抽屉折叠与可拖拽展开把手、设置弹窗居中微缩、对话正文高密度排版等）。

---

## [1.4.1] - 2026-08-26

### Features (新功能)
- **样式片段一键复制**：样式覆写页每个片段（内置预设与自定义小插件）在「查看 CSS」旁新增 **「📋 复制样式」** 按钮，点击即将该片段 CSS 完整复制到剪贴板并给出 toast 反馈，无需手动框选整段样式。
- **非安全上下文 Clipboard Polyfill**：HTTP + 外部 IP（Tailscale / 局域网）等非安全上下文下 `navigator.clipboard` 为 `undefined`，官方 bundle 直接调用 `writeText` 会抛 `Cannot read properties of undefined` 崩溃；现全端注入 polyfill（位于 `<head>` 最前、先于官方 bundle 生效），提供 `execCommand('copy')` 降级实现，原生可用时不替换，顺带保障上一条复制按钮与非安全环境下的复制功能可用。

### Fixed (缺陷修复)
- **修复：设置弹窗整窗缩放未覆盖导航按钮列**。`preset-settings` 等比微缩由覆盖单个卡片改为覆盖 `dialog` 全部直接子元素（`> *`），左侧 nav 按钮列表不再漏缩放；右侧内容保持 530px 最小宽度。
- **修复：插件市场弹窗窄屏隐藏左侧导航**。重置官方 `@media(max-width:560px)` 下隐藏左侧 nav 的行为（同选择器 + `!important` 稳压），导航保持可见。
- **修复：设置弹窗覆写误伤通用 Modal**。`preset-settings` 卡片/内部容器选择器改为限定在 overlay 上下文内（`:has` 限定），内测声明等直接挂 body、无 `data-slot` overlay 的通用 Modal 不再被 530px/zoom 覆写。
- **修复：composer 工具栏在窄屏过宽**。`preset-main` 工具栏紧凑化：gap/内边距缩小、发送按钮 30px、图标 12px、trigger 文字 12px，保持两行布局；命令按钮保持 26px 正方形、trigger 高度还原官方 28px。
- **修复：移动端侧边栏抽屉依赖生态插件选择器**。`preset-sidebar` 选择器全部改用官方稳定 class（`_frame` / `_sidebarCol` / `_centerCol`），不再依赖 web-ui 的 `data-pane` / `data-dsh-frame`，装不装 web-ui 均生效。
- **修复：窄屏详情列与顶部 header 重叠**。窄屏（≤900px）隐藏详情列，杜绝详情浮层与顶部 header 重叠；覆盖 web-ui 的 `conversation-header` 60px 让位与 `session-utilities` 按钮 `min-height:44px`（更高特异性 + 同断点，保留 min-width 触摸目标）。
- **修复：未装 web-ui 时窄屏点正文不收起抽屉**。新增 `dsh-mobile-dismiss` 守卫：未装 web-ui 时窄屏点正文自动收起抽屉（class 定位 + 让位守卫，不误伤抽屉内按钮）。
- **新增：设置弹窗顶部固定滑动浏览提示**。`overlay ::before`（absolute，不随内容滚动）提示用户可上下滑动浏览弹窗内容。

### Docs (文档)
- **新增 `screenshots.json`**：收录项目各界面截图图片 URL，便于 README 预览图管理与引用。

---

## [1.4.0] - 2026-08-24

### Compatibility (通用插件共存保护)
- **修复：与其他远程/Web 接入类插件共存时启动致命崩溃**。`remoteWebUiPairing` 是远程/Web 接入类插件的通用配对共享服务名，任何其他插件先注册同名服务后，本插件再注册必然抛错；而 loader 以 `Promise.allSettled` 并发激活全部 entry，任一失败即回滚整棵插件树并使进程退出（市场安装后直接启动即崩，此前只能手动禁用对方解决）。现改为**延迟裁决**：等待激活窗口结束后检测服务名归属——已被占用则主动让出（不注册、不抛错），无人注册才接管，保证共存时必定可正常启动。
- **新增：共存状态可见化**。裁决结果通过 `/api/remote-mobile/status` 的 `pairingBridgeMode`（`active`/`yielded`/`pending`）、`pairingBridgeConflict` 与 `pairingBridgeConflictId` 下发（基于 Cordis 公开运行时结构尽力定位占用方包名与 entry id，无法识别时前端回退通用文案）；设置页顶部在共存时展示可关闭的警示横幅（中英文），支持一键复制「诊断与修复报告」（含精确 entry id 与可直接执行的修复步骤，可直接粘贴给 AI 助手处理）；host 日志同步输出 warn。判定逻辑完全通用，不针对任何特定第三方插件。
- **文档：澄清 EADDRINUSE 成因**。启动报错 `listen EADDRINUSE: address already in use 0.0.0.0:3080` 是端口被其他进程占用（典型：上一个 dsh 实例未退出、桌面快捷方式隐藏实例），与安装哪个插件无关，README FAQ 新增排查步骤（Q0）。
- **配置说明调整**：「禁用其他远程接入插件」由必选改为推荐项——共存不再导致启动失败；保留其一仍是最佳实践（避免功能重复与入口混乱）。

### Fixed (缺陷修复)
- **修复：手动切换扫码页签后被强制切回 Tailscale**。设置面板每 3 秒轮询一次状态，只要本机存在 Tailscale IP 就会强制把扫码页签切回 Tailscale，用户手动选中的「局域网扫码」数秒内被覆盖。现记录用户的手动选择：自动预选仅在用户从未手动切换时生效。
- **修复：移动端样式片段启用后设置弹窗被困在侧边栏内**。设置面板内联渲染于侧边栏 DOM 中，其全屏遮罩层为 `position:fixed`；而官方在侧边栏列上遗留的恒等 transform（`matrix(1,0,0,1,0,0)`）会把 fixed 后代的包含块困在该列内，叠加官方 `overflow:hidden` 后弹窗被裁剪成抽屉宽度（表现为「弹窗出现在侧边栏里面」）。`preset-sidebar` 现显式清除侧边栏列上全部包含块触发属性（`transform` / `filter` / `backdrop-filter` / `perspective` / `will-change`），并将 body 直挂的模态 portal 容器统一抬升层级，两类弹窗均恢复正常全屏居中。
- **修复：移动端侧边栏抽屉内外层宽度不一致**。官方响应式脚本会给内层根节点写入固定内联宽度（如 `280px`），与外层抽屉实际宽度（官方 `min(88vw, 320px)`）不一致，在抽屉右缘留下约 40px 无法交互的空白条；现强制内层根节点铺满抽屉（`width:100% !important` 覆盖内联样式），内外对齐无死区。
- **修复：移动端侧边栏抽屉层级过高压住官方弹层**。抽屉原采用 `z-index:99999`，高于官方模态弹窗（1000）与下拉菜单（1100，portal 到 body），导致设置面板的操作菜单弹出后被盖在抽屉之下无法交互。现整体下调：抽屉 `900`、悬浮把手 `901`——仍稳定覆盖正文内容，同时让位官方全部弹层。
- **修复：官方 frame::after 全屏点击遮罩罩住抽屉内容**。抽屉降层级后，官方窄屏抽屉的全屏遮罩（`[data-dsh-frame]::after`，fixed、rgba 黑纱、`z-index:1050`、可拦截点击）反过来压在抽屉之上；现将其压制到 `899`——低于抽屉、高于正文，暗化背景与「点外部收回抽屉」能力保留。
- **修复：移动端抽屉内点击次级操作图标（更多操作 ⋯ / 展开箭头等）后抽屉被误关**。生态插件（如 @linxin666/dsh-web-ui-all）的「点条目自动收回抽屉」增强会把条目内 `role=treeitem` 下的所有点击一律视为选中，下一帧程序化点击收起按钮，导致 ⋯ 菜单未弹出抽屉先被收起。现注入防误收起守卫：记录对条目内按钮/箭头的触摸，900ms 内的程序化收起调用被忽略；真实点击收起按钮、点条目主体回主区的官方行为均保持不变。
- **修复：触屏点击展开把手后官方 Tooltip 气泡永久滞留**（黑底「收起侧边栏」）。官方气泡显示依赖 `mouseenter`/`focus`、消失只认 `mouseleave`/`blur`，触屏点击后这两个事件永远不会到来；现移动端 UA 下整体隐藏官方 Tooltip 气泡（按钮均保留 `aria-label`，可访问性不受影响），PC 窄窗口悬停提示不受影响。

---

## [1.3.1] - 2026-08-24

### Security Hardening (安全加固)
- **回环 CSRF / drive-by 防御**：变更类插件 API（非 GET 的 `/api/remote-mobile/*`）在门禁层校验浏览器同源信号——`Origin` 与 Host 不一致、`Origin: null` 或 `Sec-Fetch-Site: cross-site` 的写请求直接返回 403。恶意网页无法再驱使已登录用户的浏览器（现代浏览器对跨站请求必携带 `Origin` / `Sec-Fetch-Site` 信号）向 `127.0.0.1` 发起免认证的跨站写操作（如开启局域网免密、清除密码、注销设备）。curl / 本机脚本等不带浏览器信号的客户端保持完全兼容；本机面板与手机端均为同源请求，行为不变。
- **回环上下文不再洗白**：Host / Origin / Sec-Fetch-Site 虚拟化改写仅作用于外部来源流量；本机回环 socket（127.0.0.1 / ::1）保留原始头，仅将 `localhost` / `[::1]` 变体归一化为 `127.0.0.1`；`socket.remoteAddress` 的统一虚拟化仍保留（仅对外部来源流量产生实际效果——真实回环请求本就是 `127.0.0.1`，该改写为 no-op）。此前对全部请求统一改写会顺带拆掉底层 WebServer 自带的 DNS-Rebinding 防护，恶意域名解析到 127.0.0.1 时可借道读写本机接口，现已恢复该防护对外部域名的效力（外部合法流量的虚拟化放行不受影响）。
- **SSE 事件流收紧**：移除 `/api/remote-mobile/events` 响应中的 `Access-Control-Allow-Origin: *`。前端 Bundle 与接口同源，无需 CORS 头；该头曾允许任意网页通过 EventSource 持续读取设备接入与安全告警事件流。
- **devices.json 权限收紧为 0o600**：会话持久化文件内含 365 天长效访问 Token（即完整凭证），落盘权限与 `rsa-keys.json` 对齐，仅当前用户可读写（已有旧文件会在下次写盘时自动修正）。

---

## [1.3.0] - 2026-08-23

### Mobile Style Snippets (移动端样式片段 / 样式小插件)
- **全新模块 `src/styles/style-snippets.ts`**：插件内部独立的「样式小插件」注册表，将 DSH 界面样式拆分为可独立启停的 CSS 片段。
- **按界面区域划分的三段内置预设**：`preset-sidebar` 侧边栏抽屉导航（折叠 0 宽度 + 可拖拽悬浮把手）、`preset-settings` 设置面板适配（弹窗居中微缩 + 遮罩锁滚动）、`preset-main` 对话正文**高密度排版**（小字号 12.5px + 紧凑行距 + 收紧边距，每行展示更多内容；字号规则基于稳定 HTML 元素与 CSS Modules localName 后缀，不做布局缩放——zoom 会挤压 1fr 网格轨道产生右侧空白甚至破版，已弃用），默认移动端启用、PC 关闭。
- **PC / 移动端分别启停**：每个片段（内置与自定义）均支持 `pcEnabled` / `mobileEnabled` 双开关，注入层按视口宽度档选择对应端生效（窄屏 ≤900px / 宽屏 >900px，详见下条）；存储升级为 v2（`presetStates` + 双端字段）并自动迁移 v1 旧数据。
- **内置预设状态分组齐全落盘**：`presetStates` 恒含 `preset-sidebar` / `preset-settings` / `preset-main` 三个分组，每组 `pc/mobile` 写当前有效值（用户覆盖 ?? 代码默认值），文件自包含、三组一目了然。
- **设置面板页签分组导航**：远程与移动端设置按「接入 / 设备与安全 / 样式覆写 / 本地数据」四个页签分组，消除长页面；全组保持挂载、仅 display 切换，切页不重置配对码/表单状态，页签选择 localStorage 记忆。
- **PC / 移动端开关改为按视口宽度生效（不再按设备 UA 过滤）**：`mobileEnabled` 的片段包 `@media (max-width: 900px)`（窄视口生效，**PC 浏览器拉小窗口同样生效**），`pcEnabled` 包 `@media (min-width: 901px)`（宽视口生效），两端都开则全宽度；内置预设 CSS 不再写死媒体查询外壳，由注入层按开关包装；修复了此前「只勾移动端时 PC 拉小屏幕不生效」的问题。
- **用户自定义片段**：支持在设置面板（设置 ⚙️ → 远程与移动端 → 🎨 移动端样式片段）或 API（`GET/POST /api/remote-mobile/styles` 等）中动态新增/编辑/删除/启停，持久化于 `~/.dsh/remote-mobile/style-snippets.json`，无需修改插件代码、无需重启。
- **按 UA 注入 + `data-dsh-mobile` 标记**：网关响应层按 User-Agent 判定移动端，向主工作区 index.html 与 /auth 登录页注入 `<style id="dsh-remote-mobile-style-snippets">`，并给 `<html>` 打上 `data-dsh-mobile` 属性作为稳定作用域选择器钩子；桌面端启用片段时同样按需注入（建议片段不依赖 `data-dsh-mobile` 作用域）。
- **悬浮把手拖拽脚本（全端注入 + 折叠状态自守卫）**：`dsh-draggable-nav` 支持拖动侧边栏展开把手并记忆位置，配合 `preset-sidebar` 使用；脚本对所有请求注入，运行时仅在侧边栏处于折叠状态时生效（桌面端未折叠时不工作，PC 窄窗口拉出折叠侧边栏时同样可拖动）。
- **存储卡片展示真实跨平台绝对路径**：设置面板「本地数据与密钥持久化存储说明」中的三个文件路径（devices.json / rsa-keys.json / style-snippets.json）改由 `/api/remote-mobile/status` 动态下发（服务端用 `join(homedir(), ...)` 跨平台拼接），不再硬编码 `~/.dsh/...` 形式。
- **构建脚本健壮性**：`scripts/build-client.js` 自动同步到 DSH 运行目录失败时仅告警不再中断构建。
- **修复：`beforeExit` 兜底落盘真正生效**：`StyleSnippetStore` 构造函数补充 `activeStores.add(this)`（与 `SessionStore` 保持一致），此前文件末尾的遍历集合恒为空（死代码）。
- **修复：样式路由双注册冲突**：`/api/remote-mobile/styles` 收敛为「单 path 内按 method 分发」，规避 webserver 精确路由同 path 重复注册冲突。
- **修复：自定义片段 id 冲突**：拒绝使用内置预设 id / `preset-` 保留前缀作为自定义片段 id，避免列表、启停与删除语义歧义。
- **修复：内置预设名称本地化**：`GET /api/remote-mobile/styles` 按请求语言返回预设名称/描述，英文界面不再显示中文。
- **加固：`Content-Length` 防截断守卫**：注入 `<style>`/Polyfill 改写响应体后、且响应头尚未发出时移除显式 `Content-Length`，交由 Node 按最终 body 重新计算，规避 `ERR_CONTENT_LENGTH_MISMATCH` 截断风险（`writeHead` 已发出头部属不可挽救场景）。
- **加固：`</style` 转义**：`buildMobileStyleTag` 将片段中的 `</style` 转义为 `</style` 的反斜杠形式（`<\/style`），防止用户 CSS 意外/恶意提前闭合 `<style>` 标签（与 dsh-host-webserver 对 `IndexInjection` `'style'` 行「text 不得包含 `</style`」的约束一致）。

---

## [1.2.1] - 2026-08-23

### Documentation & UI Polish (文档与界面微调)
- **名称规范化**：全项目与 npm 包元数据统一将 DSH 全称规范为 **DeepSeek Harness**。
- **配置说明优化**：完善 README 中关于禁用内置远程插件的注释说明（防止功能冲突）。
- **设置界面精简**：控制台设置页 GitHub 仓库徽标文字精简为 `dsh-remote-mobile`。

---

## [1.2.0] - 2026-08-22

### Security & Cryptography (安全与加密)
- **Web Crypto 原生 OAEP 与 CSPRNG 增强**：手机登录页在现代浏览器/安全上下文中优先使用原生 `window.crypto.subtle.encrypt({ name: 'RSA-OAEP' })` 进行 2048 位 RSA 加密；回退纯 JS 垫片中使用 `crypto.getRandomValues()` 进行密码学安全随机填充。
- **URL Token 验证行为安全收敛**：移除从 URL `?token=xxx` 自动发起 `verify` 的逻辑，改为仅回填输入框，杜绝社工链接消耗受害者失败配额的间接 DoS 风险。
- **智能静态扩展名放行机制**：收敛 `/plugins/` 门禁放行规则为合法前端静态扩展名白名单（`.js`, `.css`, `.png`, `.svg`, `.woff2`, `.map` 等 20+ 种），彻底堵死未授权调用第三方插件后台动态 API 的漏洞，对用户零负担、免手动维护。

### Robustness & Performance (健壮性与性能)
- **写盘分级与 Debounce 防抖**：拆分写盘策略，高频访问记录（`recordAuthVisit`、活跃时间戳更新）引入 500ms 防抖合并；关键路径（配对成功、密码认证、撤销、改密）保持同步即时写盘；配套 `beforeExit` 广播与 `flushPersistedData` 保证进程退出不丢数据。
- **配置一致性与反向覆盖防御**：`loadPersistedData` 完全移除对历史 `devices.json` 中 `data.config` 的读取，确保 `~/.dsh/settings.yaml` 为唯一配置权威来源，杜绝重启时的配置回滚。
- **YAML 原子性持久化**：`writeBackToSettingsYaml` 引入临时文件原子替换（`renameSync`），防止异常中断导致 `settings.yaml` 文件半写损坏。
- **RSA 密钥按需懒加载**：移除模块顶层同步生成密钥逻辑，改为在首次调用时懒加载单例，消除启动阻塞。
- **SSE 幂等注销与双向 Close 监听**：优化服务端 SSE 事件通道，同时监听 `req.on('close')` 与 `res.on('close')`，引入 `cleanup()` 幂等保护，杜绝监听器与定时器泄漏。

### Testing & Code Hygiene (测试与代码清理)
- **测试覆盖率提升**：新增 5 项边缘场景测试用例（含设备撤销审计归因回退、URL Token 提取、data.config 忽略防覆盖、高频写盘防抖、SSE 幂等断连清理），全套测试扩展至 66 项并全部通过。
- **冗余代码清理**：移除已废弃未引用的 `src/types/auth.ts`。

---

## [1.1.0] - 2026-08-22
- 初始稳定版发布：Tailscale & LAN 免密直连、RSA 端到端加密、6 位动态配对码、加盐哈希密码存储、IP 5次防暴破锁定与 SSE 实时事件推送。
