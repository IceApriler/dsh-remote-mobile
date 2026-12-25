/**
 * 国际化多语言字典与辅助函数 (中英文双语支持)
 */

export var translations = {
  zh: {
    // 主面板
    title: "远程与移动端",
    subtitle: "支持 Tailscale 虚拟私网与本地局域网 (Wi-Fi) 接入，提供扫码快速配对与长期访问密码。",

    // 卡片 1: 网络与直连
    netCardTitle: "网络接入地址与免密直连管理",
    netCardDesc: "在手机浏览器中直接输入下列地址，或通过下方二维码扫码配对。若您处于可信安全网络环境中，可开启免密直连功能。",
    tailscaleSectionTitle: "Tailscale 虚拟私网接入 (推荐)",
    tailscaleBadge: "Tailscale IP",
    tailscaleNotConnected: "未检测到 Tailscale 虚拟私网 IP",
    tailscaleGuide: "请确保本机已安装并登录 Tailscale。通过虚拟私网访问既安全又无需公网映射。",
    lanSectionTitle: "本地局域网接入 (LAN / Wi-Fi)",
    lanBadge: "局域网 IP",
    lanNotConnected: "未检测到可用的本地局域网 IP",
    lanInterfaceLabel: "局域网网卡",
    lanInterfaceAuto: "自动推荐",
    lanInterfaceVirtualTag: "虚拟",
    lanInterfaceSavedToast: "已切换局域网网卡并更新二维码地址！",
    lanInterfaceResetToast: "已恢复自动推荐局域网网卡！",
    lanInterfaceMissingTip: "已保存的网卡「{name}」当前未连接，已自动回退到可用网卡。",
    copyUrlBtn: "📋 复制链接",
    copiedTip: "已成功复制链接到剪贴板！",
    directBypassToggle: "免密直连模式 (直达页面)",
    directBypassOn: "已开启免密直连",
    directBypassOff: "已关闭免密直连",
    tailscaleBypassDesc: "开启后，所有通过 Tailscale 私网访问的设备无需输入密码或配对码即可直接进入控制台（推荐在个人 Tailnet 私网中开启）。",
    lanBypassWarningTitle: "🚨 极高风险警示：局域网免密控制风险",
    lanBypassDesc: "开启局域网免密后，连接同一 Wi-Fi 路由器的任意设备（包括家庭访客、公共蹭网者）均无需密码即可直接控制和执行本服务！强烈建议仅在完全私有可信的网络中谨慎开启。",
    lanBypassConfirm: "【🚨 极高安全风险操作确认】\n\n确定要开启「局域网免密直连」吗？\n\n⚠️ 开启后果：\n同一 Wi-Fi 下的任何其他设备（手机/电脑/访客设备）无需输入任何密码或配对码，就能直接接管并控制您的 DSH 工作区与终端服务！\n\n请务必确认您当前连接的是完全可信的家庭私有 Wi-Fi，切勿在公共网络（咖啡厅/酒店/公司 Wi-Fi）中开启！",

    // 卡片 2: 配对码与二维码
    pairingCardTitle: "手机快速配对与扫码接入",
    pairingCardDesc: "手机与电脑连接同一网络后，使用手机微信或相机直接扫描下方二维码，或手动输入 6 位短期配对码即可快速完成身份授权与设备绑定。",
    shortCodeTitle: "6 位短期动态配对码",
    codeValidUntil: "有效期剩余：",
    codeExpired: "配对码已过期，请点击刷新重新生成",
    clickToReveal: "点击查看 6 位配对码",
    clickToHide: "点击隐藏",
    refreshCodeBtn: "🔄 刷新配对码",
    qrTitle: "扫码免输密码直连",
    toggleQrShow: "显示配对二维码",
    toggleQrHide: "收起二维码",
    switchTailscaleTab: "Tailscale 扫码",
    switchLanTab: "局域网 (Wi-Fi) 扫码",
    copyDirectAuthLink: "📋 复制带配对码直链",

    // 卡片 3: 长期密码
    secretCardTitle: "设置长期访问密码 (可选)",
    secretCardDesc: "如果不希望每次使用 6 位短期配对码，可在此设置一个固定密码。在手机端输入此密码也可完成验证并换取持久授权。",
    secretConfigured: "✅ 当前已配置长期访问密码 (已安全加盐加密落盘存储)",
    secretNotConfigured: "⚪ 当前未配置长期访问密码 (仅能通过临时配对码授权)",
    secretInputPlaceholder: "请输入 6 位以上字母与数字组合密码",
    secretInputLabel: "长期密码：",
    showPassword: "👁️ 显示密码",
    hidePassword: "🙈 隐藏密码",
    saveSecretBtn: "💾 保存密码",
    clearSecretBtn: "🗑️ 清除密码",
    secretWeakTip: "密码必须至少 6 位，且同时包含字母和数字",
    clearSecretConfirm: "确定要清除已设置的长期密码吗？清除后将无法再使用固定密码登录。",

    // 卡片 4: 设备列表
    deviceCardTitle: "已授权接入设备列表",
    deviceCardDesc: "所有已通过短期配对码、长期密码或免密直连成功接入的移动设备。您可以随时撤销单个设备，或一键注销全部设备。",
    authDevicesCount: "台设备已授权",
    revokeAllBtn: "🗑️ 一键注销所有设备",
    revokeAllConfirm: "确定要撤销并踢下线所有已授权的设备吗？",
    noDevices: "暂无已授权设备，使用手机扫码配对后将在此自动列出。",
    deviceOnlineNow: "在线",
    deviceOffline: "离线",
    deviceBypassLabel: "免密直连",
    devicePasscodeLabel: "配对码授权",
    deviceSecretLabel: "长期密码",
    deviceFirstSeen: "首次授权：",
    deviceLastSeen: "最近活跃：",
    revokeDeviceBtn: "踢下线",
    revokeDeviceConfirm: "确定要撤销这台设备的访问权限吗？",

    // 卡片 5: 防暴力破解与审计
    securityCardTitle: "防暴力破解与 IP 安全审计",
    securityCardDesc: "实时监控所有外部访问 IP 的请求频率与认证失败次数。连续输错 5 次将自动锁定 IP，防止密码被恶意暴力枚举。",
    securityNormal: "✅ 所有外部访问 IP 状态正常，未检测到暴力破解或异常爆破风险。",
    unlockIpBtn: "🔓 解除锁定",
    unlockIpConfirm: "确定要为 IP {ip} 解除封锁吗？",
    clearSecurityLogBtn: "🗑️ 清空审计日志",
    clearSecurityLogConfirm: "确定要清空所有 IP 访问与安全审计日志吗？",
    thIp: "访问来源 IP",
    thStatus: "当前状态",
    thFailed: "失败/总次数",
    thLastSeen: "最近访问",
    thAction: "操作",
    statusLocked: "🚫 已被锁定",
    statusNormal: "🟢 正常",

    // 卡片 6: 本地存储说明
    storageCardTitle: "本地数据与密钥持久化存储说明",
    storageCardDesc: "所有敏感凭证均在本地经过加盐哈希或非对称加密保护，不依赖任何第三方云端鉴权中心。",
    storageDeviceFile: "已授权设备与会话缓存文件：",
    storageRsaFile: "服务端 RSA 私钥文件 (0o600 权限保护)：",
    storageStylesFile: "移动端样式片段文件 (可独立启停的 CSS 小插件)：",

    // 卡片 7: 全局高级配置
    configCardTitle: "全局高级安全参数配置",
    configCardDesc: "调整单 IP 访问频率限制、输错封禁阈值与锁定持续时间。点击保存将立即生效并保存到 ~/.dsh/remote-mobile/settings.json。",
    copySettingsPathBtn: "📋 复制 settings.json 路径",
    fieldVisitsLimit: "⏱️ 每分钟访问上限 (次/分)",
    fieldVisitsLimitHint: "单 IP 1分钟内打开登录页超过此值将触发限频",
    fieldFailedLimit: "🛡️ 输错密码封禁阈值 (次)",
    fieldFailedLimitHint: "连续输错配对码/密码达到此值将封锁该 IP",
    fieldLockDuration: "🚫 触发封锁持续时间 (分钟)",
    fieldLockDurationHint: "IP 被锁定后的冷却等待时长 (默认 15 分钟)",
    restoreDefaultsBtn: "🔄 恢复默认参数",
    saveConfigBtn: "💾 保存参数配置",
    savingConfigBtn: "正在保存...",
    saveConfigConfirm: "确定要保存当前高级安全参数配置吗？保存后将立即生效并保存到 ~/.dsh/remote-mobile/settings.json。",
    restoreDefaultsConfirm: "确定要将安全参数恢复为系统默认值（60次/分、5次失败、锁定15分钟）吗？确认后将直接生效并自动同步。",
    saveConfigSuccessToast: "高级安全参数已成功保存并同步到 settings.json！",
    restoreDefaultsSuccessToast: "已成功恢复默认安全参数并立即生效！",
    saveConfigFailTip: "参数必须为大于 0 的有效整数",

    // 卡片 9: 接入代理配置
    proxyConfigCardTitle: "接入代理配置",
    proxyConfigCardDesc: "控制接入模式、代理监听地址与受信任域名。保存后需重启 DSH 生效。",
    proxyModeLabel: "接入模式",
    proxyModeHint: "proxy：核心回环，由插件转发；direct：不启动代理，直接访问核心",
    proxyModeProxy: "安全接入代理（proxy）",
    proxyModeDirect: "直连核心（direct）",
    proxyPortLabel: "代理端口",
    proxyPortHint: "默认 3081；端口占用时会自动递增",
    proxyHostLabel: "代理监听地址",
    proxyHostHint: "推荐保持 0.0.0.0（所有网卡）；127.0.0.1 仅本机。绑定 Tailscale 等动态虚拟网卡 IP 在休眠唤醒时可能触发 EADDRNOTAVAIL",
    proxyTrustedHostsLabel: "受信任域名",
    proxyTrustedHostsHint: "每行一个，例如 xxx.tailnet.ts.net；自定义反代域名必须加入",
    proxyRestartNote: "保存后需重启 DSH 才会重新绑定监听地址/端口。",
    proxySaveBtn: "💾 保存接入配置",
    proxySavingBtn: "正在保存...",
    proxyResetBtn: "🔄 恢复默认",
    proxySaveConfirm: "确定保存接入配置吗？保存后需重启 DSH 生效。",
    proxyResetConfirm: "确定恢复默认接入配置（proxy、3081、0.0.0.0、无受信任域名）吗？",
    proxySavedToast: "接入配置已保存；重启 DSH 后生效。",
    proxyResetToast: "已恢复默认接入配置；重启 DSH 后生效。",
    proxySaveFailTip: "请检查端口、监听地址与受信任域名格式",
    proxyCurrentRuntime: "当前运行",
    proxyNotReady: "安全接入代理未就绪，请先启动代理",

    // 卡片 8: 移动端样式片段（样式小插件）
    tabAccess: "接入",
    tabDevices: "设备与安全",
    tabStyle: "样式覆写",
    tabStorage: "本地数据",
    stylesCardTitle: "移动端样式片段（样式小插件）",
    stylesCardDesc: "以可独立启停的 CSS 片段方式适配 DSH Web 界面。内置预设按界面区域分为侧边栏、设置面板与正文三段，每段均可分别设置 PC / 移动端是否启用；你也可以粘贴自己的 CSS 小插件，保存后下一次页面加载立即生效，无需重启。",
    stylesPresetsTitle: "🧩 内置预设片段",
    stylesCustomTitle: "✍️ 自定义片段",
    stylesPcShort: "PC",
    stylesMobileShort: "移动端",
    stylesBothDevices: "PC + 移动端",
    stylesMobileOnlyBadge: "仅移动端",
    stylesPcOnlyBadge: "仅 PC",
    stylesDisabled: "已停用",
    stylesViewCss: "查看 CSS",
    stylesHideCss: "收起 CSS",
    stylesCopyCss: "📋 复制样式",
    stylesCopyCssDone: "样式已复制到剪贴板！",
    stylesNamePlaceholder: "片段名称（必填）",
    stylesCssPlaceholder: "粘贴或编写 CSS 代码片段…（移动端可用 html[data-dsh-mobile] 作为作用域选择器）",
    stylesAddNew: "＋ 新增自定义片段",
    stylesSave: "💾 保存片段",
    stylesCancelEdit: "取消",
    stylesEditBtn: "编辑",
    stylesDeleteBtn: "删除",
    stylesResetAll: "🔄 恢复默认启停",
    stylesEmptyCustom: "暂无自定义片段，点击「新增自定义片段」开始。",
    stylesLoadFail: "加载样式片段失败，请稍后重试",
    stylesSaveSuccess: "样式片段已保存，刷新页面即可看到效果",
    stylesDeleteConfirm: "确定要删除该自定义样式片段吗？",
    stylesResetConfirm: "确定要恢复所有片段的默认启停状态吗？（内置预设：PC 关闭、移动端启用；自定义片段：PC 关闭、移动端启用）",
    stylesFieldsRequired: "请填写片段名称与 CSS 内容",
    stylesHint: "💡 提示：每段预设与自定义片段都支持 PC / 移动端分别启用。移动端请求会给 <html> 打上 data-dsh-mobile 标记；内置预设面向移动端优化（默认 PC 关闭），在 PC 上启用时请确保片段不依赖 data-dsh-mobile 作用域。",

    // 插件共存警示横幅
    conflictBannerTitle: "检测到其他远程接入插件",
    conflictUnknownPlugin: "另一款远程接入类插件",
    conflictBannerBody: "检测到 {plugin} 已占用配对共享服务（remoteWebUiPairing），本插件已自动让出以保证正常启动。两套远程接入功能并存可能出现重复入口与状态不一致，建议只保留其一。可复制下方诊断信息，粘贴给 AI 助手按步骤处理。",
    conflictCopyBtn: "📋 复制诊断与修复信息",
    conflictCopiedTip: "诊断信息已复制，可直接粘贴给 AI 助手协助处理",
    conflictReportText: "[DSH 插件冲突诊断报告]\n现象：dsh-remote-mobile 设置面板提示「检测到其他远程接入插件」。\n原因：另一款远程/Web 接入类插件占用了 Cordis 共享服务 remoteWebUiPairing，dsh-remote-mobile 为保证正常启动已自动让出该服务，当前两套远程接入功能并存。\n占用方插件包名：{plugin}\n占用方 loader entry id：{entryId}\n处理方案（二选一）：\n方案 A（保留 dsh-remote-mobile，禁用占用方）：\n1. 打开配置文件 ~/.dsh/profiles/web/cordis.patch.yml\n2. 在文件末尾追加以下两行（注意 YAML 缩进，第二行前有两个空格）：\n- id: {entryId}\n  disabled: true\n3. 结束当前正在运行的 dsh web 进程，重新执行 dsh web --no-open\n方案 B（保留占用方，卸载 dsh-remote-mobile）：\n执行命令 dsh plugin --profile web remove dsh-remote-mobile 后重启 dsh web",
    conflictReportNoEntryIdText: "[DSH 插件冲突诊断报告]\n现象：dsh-remote-mobile 设置面板提示「检测到其他远程接入插件」。\n原因：另一款远程/Web 接入类插件占用了 Cordis 共享服务 remoteWebUiPairing，dsh-remote-mobile 为保证正常启动已自动让出该服务，当前两套远程接入功能并存。\n占用方插件包名：{plugin}\n占用方 loader entry id：未能自动识别\n处理方案（二选一）：\n方案 A（保留 dsh-remote-mobile，禁用占用方）：\n1. 执行 dsh --dump-config 查看全部 loader entry，找到占用方插件对应的条目 id\n2. 打开配置文件 ~/.dsh/profiles/web/cordis.patch.yml，在文件末尾追加（注意 YAML 缩进）：\n- id: <占用方条目id>\n  disabled: true\n3. 结束当前正在运行的 dsh web 进程，重新执行 dsh web --no-open\n方案 B（保留占用方，卸载 dsh-remote-mobile）：\n执行命令 dsh plugin --profile web remove dsh-remote-mobile 后重启 dsh web",
    conflictBannerDismiss: "知道了",

    // 移动端目录选择器（添加工作区 / 选择文件夹）提醒与一键配置
    dirPickerBannerTitle: "手机端「添加工作区 / 选择文件夹」受限提醒",
    dirPickerBannerBody: "当前 DSH 核心绑定在本地回环（127.0.0.1），官方目录选择器（dsh-host-directory-picker-auto）会将来自 3081 代理的手机请求误判为「本机操作」，从而把文件夹选择窗口弹在电脑屏幕上，导致手机端一直等待、无法添加工作区。\n可点击下方按钮一键写入网页内目录选择器（browse 模式，已内置防重复去重），开启后手机与电脑均可直接在网页内浏览并选择文件夹。",
    dirPickerEnableBtn: "⚡ 一键开启网页目录选择器",
    dirPickerEnablingBtn: "正在写入配置...",
    dirPickerCopyYamlBtn: "📋 复制 YAML 配置",
    dirPickerCopiedYamlTip: "已复制目录选择器 YAML 配置，可粘贴到 cordis.patch.yml",
    dirPickerBannerDismiss: "暂不处理",
    dirPickerRestartBannerTitle: "网页目录选择器配置已写入（等待生效）",
    dirPickerRestartBannerBody: "已将网页内目录选择器配置写入 {path}。若 DSH 未自动热重载，请重启 dsh web 并刷新手机页面，即可在手机端正常添加工作区。",
    dirPickerEnabledToast: "已成功写入网页目录选择器配置！若未自动热重载，请重启 dsh web 生效。",
    dirPickerDisabledToast: "已移除网页目录选择器配置（恢复 PC 原生弹窗），重启 dsh web 后生效。",
    dirPickerDisableConfirm: "确定要恢复为 PC 原生系统目录选择器吗？\n\n恢复后，电脑端将重新弹出 macOS / Windows 原生文件夹窗口，但手机端点击「添加工作区 / 选择文件夹」时会弹在电脑桌面上，导致手机端无法独立添加工作区。",
    dirPickerSectionTitle: "📁 移动端添加工作区（目录选择器模式）",
    dirPickerSectionDesc: "控制点击「添加工作区 / 选择文件夹」时使用网页内目录浏览器（手机+电脑通用）还是电脑系统原生弹窗（仅电脑可用）。插件在写入 cordis.patch.yml 时会自动执行严格幂等去重。",
    dirPickerStatusActive: "🟢 已启用网页内目录选择器（手机端可正常添加工作区）",
    dirPickerStatusPendingRestart: "⏳ 已写入配置（重启 DSH 或热重载后生效）",
    dirPickerStatusCleanedPendingRestart: "⏳ 已清理旧补丁（重启 DSH 或热重载后恢复入口）",
    dirPickerStatusNativeWarn: "⚠️ 当前为系统原生弹窗（手机端无法选择文件夹）",
    dirPickerStatusLegacyConflict: "🚨 检测到不兼容的旧补丁（会导致创建工作区入口消失）",
    dirPickerRestoreNativeBtn: "🔄 恢复 PC 原生目录选择器",
    dirPickerPatchFileLabel: "目标配置文件：",
    dirPickerLegacyConflictBannerTitle: "检测到不兼容的旧版目录选择器补丁（会导致创建工作区入口消失）",
    dirPickerLegacyConflictBannerBody: "当前 DSH（≥ 0.2.3-alpha.3）已将目录选择器改为常驻 Factory 架构，在 cordis.patch.yml 中禁用 directory-picker 会导致 GUI 中创建/添加工作区入口直接消失。\n请点击下方按钮一键清理残留旧补丁并重启 DSH；如需在手机端使用网页目录选择器，请改为在 DSH 启动参数添加 --trusted-host <局域网IP/Tailscale IP/域名>、配置 DSH 的 connection.trustedHosts，或将本插件切换为 direct 模式。",
    dirPickerLegacyCleanBtn: "🧹 一键清理旧补丁",
    dirPickerLegacyCleaningBtn: "正在清理旧补丁...",
    dirPickerLegacyCleanedToast: "已清理旧版目录选择器补丁！请重启 DSH 或等待热重载以恢复创建工作区入口。",
    dirPickerLegacyRestartBannerTitle: "旧版目录选择器补丁已清理（等待重启生效）",
    dirPickerLegacyRestartBannerBody: "已从 {path} 移除了不兼容的旧版目录选择器补丁。若 DSH 未自动热重载，请重启 DSH 并刷新页面，即可恢复创建/添加工作区入口。",
    dirPickerNewArchBannerBody: "当前 DSH（≥ 0.2.3-alpha.3）处于本机回环（127.0.0.1）模式，官方目录选择器（auto）会判定为电脑系统原生弹窗，手机端无法弹出文件夹选择窗口。\n新版 DSH 已不再支持通过禁用 directory-picker 的补丁强制切换（写入旧补丁会导致创建工作区入口消失）。请使用以下任一官方支持方式让 auto 自动启用网页目录选择器：\n1. 启动 DSH 时传入 --trusted-host <局域网IP / Tailscale IP / 域名>，或在 DSH 自身 connection.trustedHosts 中信任非回环主机；\n2. 将本插件接入模式切换为 direct 并绑定具体非回环网卡 IP；\n3. 通过 SSH 启动 DSH。",
    dirPickerSectionDescNewArch: "当前 DSH（≥ 0.2.3-alpha.3）由官方 directory-picker（auto）统一接管工作区目录流程，不再支持禁用 auto 的旧补丁。如需手机端使用网页内目录浏览器，请为 DSH 配置 --trusted-host / connection.trustedHosts（支持局域网 IP、Tailscale IP 或域名）或改用 direct 模式。",

    // Toast 提示
    toastDeviceConnected: "🎉 新设备接入成功：{name} ({ip})",
    toastDeviceOnline: "📶 设备重新上线：{name} ({ip})",
    toastIpLocked: "🚫 触发安全警报：IP {ip} 连续认证失败已被锁定！"
  },

  en: {
    // Main
    title: "Remote & Mobile Access",
    subtitle: "Enable access via Tailscale private network and local Wi-Fi, featuring QR code pairing and persistent passwords.",

    // Card 1: Network & Bypass
    netCardTitle: "Network Access & Bypass Management",
    netCardDesc: "Enter the address below in your mobile browser, or scan the QR code to pair. You can enable direct bypass if you are in a trusted private network.",
    tailscaleSectionTitle: "Tailscale Private Network (Recommended)",
    tailscaleBadge: "Tailscale IP",
    tailscaleNotConnected: "No Tailscale private IP detected",
    tailscaleGuide: "Please ensure Tailscale is installed and logged in on this machine for secure access without port forwarding.",
    lanSectionTitle: "Local Area Network (LAN / Wi-Fi)",
    lanBadge: "LAN IP",
    lanNotConnected: "No available local LAN IP detected",
    lanInterfaceLabel: "LAN Interface",
    lanInterfaceAuto: "Auto (Recommended)",
    lanInterfaceVirtualTag: "Virtual",
    lanInterfaceSavedToast: "LAN interface updated and QR code refreshed!",
    lanInterfaceResetToast: "Restored automatic LAN interface selection!",
    lanInterfaceMissingTip: "Saved interface \"{name}\" is currently unavailable; automatically fell back to an active interface.",
    copyUrlBtn: "📋 Copy Link",
    copiedTip: "Link copied to clipboard!",
    directBypassToggle: "Direct Bypass Mode (Passwordless)",
    directBypassOn: "Bypass Enabled",
    directBypassOff: "Bypass Disabled",
    tailscaleBypassDesc: "When enabled, any device connecting via Tailscale can directly access the console without passwords or pairing codes.",
    lanBypassWarningTitle: "🚨 HIGH RISK SECURITY WARNING: LAN BYPASS",
    lanBypassDesc: "Enabling LAN Bypass allows ANY device connected to the same Wi-Fi router (including guest/shared users) to execute commands and control DSH without any authentication. ONLY enable this in completely trusted home private networks!",
    lanBypassConfirm: "[🚨 CRITICAL SECURITY RISK CONFIRMATION]\n\nAre you sure you want to enable LAN Passwordless Bypass?\n\n⚠️ Consequences:\nANY device on the same Wi-Fi network (smartphones, PCs, guests) will gain FULL access and control over your DSH workspace without passwords or codes!\n\nDo NOT enable this on public networks (Cafes, Hotels, Office Wi-Fi)!",

    // Card 2: Pairing & QR
    pairingCardTitle: "Quick Pairing & QR Code Access",
    pairingCardDesc: "When both devices are on the same network, scan the QR code or enter the 6-digit dynamic pairing code to authenticate.",
    shortCodeTitle: "6-Digit Dynamic Pairing Code",
    codeValidUntil: "Expires in: ",
    codeExpired: "Pairing code expired. Click refresh to generate a new one.",
    clickToReveal: "Click to reveal 6-digit code",
    clickToHide: "Click to hide",
    refreshCodeBtn: "🔄 Refresh Code",
    qrTitle: "Scan QR Code for Instant Access",
    toggleQrShow: "Show QR Code",
    toggleQrHide: "Hide QR Code",
    switchTailscaleTab: "Tailscale QR",
    switchLanTab: "LAN (Wi-Fi) QR",
    copyDirectAuthLink: "📋 Copy Link with Code",

    // Card 3: Persistent Password
    secretCardTitle: "Configure Persistent Password (Optional)",
    secretCardDesc: "If you prefer not using 6-digit short codes every time, set a fixed password here. Entering this password on mobile grants persistent access.",
    secretConfigured: "✅ Persistent password is configured (securely salted & encrypted)",
    secretNotConfigured: "⚪ No persistent password set (authentication via temporary codes only)",
    secretInputPlaceholder: "Enter a password with at least 6 alphanumeric characters",
    secretInputLabel: "Password:",
    showPassword: "👁️ Show Password",
    hidePassword: "🙈 Hide Password",
    saveSecretBtn: "💾 Save Password",
    clearSecretBtn: "🗑️ Clear Password",
    secretWeakTip: "Password must be at least 6 characters and contain both letters and numbers",
    clearSecretConfirm: "Are you sure you want to clear the persistent password? You will no longer be able to log in with a fixed password.",

    // Card 4: Device List
    deviceCardTitle: "Authorized Devices List",
    deviceCardDesc: "All mobile devices successfully authorized via pairing code, persistent password, or bypass. You can revoke access at any time.",
    authDevicesCount: "device(s) authorized",
    revokeAllBtn: "🗑️ Revoke All Devices",
    revokeAllConfirm: "Are you sure you want to disconnect and revoke all authorized devices?",
    noDevices: "No authorized devices yet. Scan the QR code with your mobile device to connect.",
    deviceOnlineNow: "Online",
    deviceOffline: "Offline",
    deviceBypassLabel: "Bypass",
    devicePasscodeLabel: "Code",
    deviceSecretLabel: "Password",
    deviceFirstSeen: "Authorized: ",
    deviceLastSeen: "Last active: ",
    revokeDeviceBtn: "Revoke",
    revokeDeviceConfirm: "Are you sure you want to revoke access for this device?",

    // Card 5: Security & Audit
    securityCardTitle: "Brute-Force Defense & IP Audit",
    securityCardDesc: "Real-time monitoring of external access IP request frequencies and failure rates. Automatically locks IPs after 5 consecutive failures.",
    securityNormal: "✅ All external IPs are in good standing. No brute-force attacks detected.",
    unlockIpBtn: "🔓 Unlock IP",
    unlockIpConfirm: "Are you sure you want to unlock IP {ip}?",
    clearSecurityLogBtn: "🗑️ Clear Audit Logs",
    clearSecurityLogConfirm: "Are you sure you want to clear all IP access and security audit logs?",
    thIp: "Client IP",
    thStatus: "Status",
    thFailed: "Fail / Total",
    thLastSeen: "Last Seen",
    thAction: "Actions",
    statusLocked: "🚫 Locked",
    statusNormal: "🟢 Normal",

    // Card 6: Storage
    storageCardTitle: "Local Storage & Key Persistence",
    storageCardDesc: "All sensitive credentials are protected locally via slow salt hashing and asymmetric RSA cryptography, without cloud dependencies.",
    storageDeviceFile: "Authorized devices & session cache:",
    storageRsaFile: "Server RSA private key (0o600 protected):",
    storageStylesFile: "Mobile style snippets file (toggleable CSS mini-plugins):",

    // Card 7: Advanced Security Config
    configCardTitle: "Global Security Policy Configuration",
    configCardDesc: "Configure per-IP rate limits, brute-force failure thresholds, and lockout durations. Changes take effect immediately and are saved to ~/.dsh/remote-mobile/settings.json.",
    copySettingsPathBtn: "📋 Copy settings.json Path",
    fieldVisitsLimit: "⏱️ Max Visits per Minute (visits/min)",
    fieldVisitsLimitHint: "Rate limit triggered when a single IP opens login page more than this value",
    fieldFailedLimit: "🛡️ Max Failed Password Attempts (times)",
    fieldFailedLimitHint: "IP locked after consecutive incorrect pairing codes or passwords",
    fieldLockDuration: "🚫 Lockout Duration (minutes)",
    fieldLockDurationHint: "Cool-down lock period for blocked IPs (default: 15 minutes)",
    restoreDefaultsBtn: "🔄 Restore Defaults",
    saveConfigBtn: "💾 Save Configuration",
    savingConfigBtn: "Saving...",
    saveConfigConfirm: "Are you sure you want to save the current security policy? It will take effect immediately and be saved to ~/.dsh/remote-mobile/settings.json.",
    restoreDefaultsConfirm: "Are you sure you want to restore security policies to default values (60 visits/min, 5 failed attempts, 15m lockout)? It will take effect immediately.",
    saveConfigSuccessToast: "Security policy successfully saved and synced to settings.json!",
    restoreDefaultsSuccessToast: "Default security policies restored and applied immediately!",
    saveConfigFailTip: "Parameters must be valid integers greater than 0",

    // Card 9: Access Proxy Configuration
    proxyConfigCardTitle: "Access Proxy Configuration",
    proxyConfigCardDesc: "Configure the access mode, proxy listener, and trusted hosts. Restart DSH after saving.",
    proxyModeLabel: "Access mode",
    proxyModeHint: "proxy: core stays on loopback and the plugin forwards; direct: no proxy, access the core directly",
    proxyModeProxy: "Secure access proxy (proxy)",
    proxyModeDirect: "Direct core (direct)",
    proxyPortLabel: "Proxy port",
    proxyPortHint: "Default 3081; automatically increments if occupied",
    proxyHostLabel: "Proxy listen address",
    proxyHostHint: "Recommended: 0.0.0.0 (all interfaces); 127.0.0.1 is local only. Binding a dynamic Tailscale/virtual NIC IP may fail with EADDRNOTAVAIL after sleep/resume",
    proxyTrustedHostsLabel: "Trusted hosts",
    proxyTrustedHostsHint: "One per line, e.g. xxx.tailnet.ts.net; custom reverse-proxy domains must be listed",
    proxyRestartNote: "Restart DSH after saving to rebind the listen address/port.",
    proxySaveBtn: "💾 Save Access Config",
    proxySavingBtn: "Saving...",
    proxyResetBtn: "🔄 Restore Defaults",
    proxySaveConfirm: "Save the access configuration? A DSH restart is required.",
    proxyResetConfirm: "Restore defaults (proxy, 3081, 0.0.0.0, no trusted hosts)?",
    proxySavedToast: "Access configuration saved; restart DSH to apply.",
    proxyResetToast: "Default access configuration restored; restart DSH to apply.",
    proxySaveFailTip: "Check the port, listen address, and trusted-host format",
    proxyCurrentRuntime: "Current runtime",
    proxyNotReady: "Secure access proxy is not ready. Start the proxy first.",

    // Card 8: Mobile Style Snippets (style mini-plugin)
    tabAccess: "Access",
    tabDevices: "Devices & Security",
    tabStyle: "Style Overrides",
    tabStorage: "Local Data",
    stylesCardTitle: "Mobile Style Snippets",
    stylesCardDesc: "Adapt the DSH web UI via toggleable CSS snippets. Built-in presets are split by UI area: sidebar, settings panel and conversation. Each can be enabled per device (PC / Mobile). You can also add your own CSS mini-plugins; changes take effect on the next page load without restart.",
    stylesPresetsTitle: "🧩 Built-in Presets",
    stylesCustomTitle: "✍️ Custom Snippets",
    stylesPcShort: "PC",
    stylesMobileShort: "Mobile",
    stylesBothDevices: "PC + Mobile",
    stylesMobileOnlyBadge: "Mobile only",
    stylesPcOnlyBadge: "PC only",
    stylesDisabled: "Disabled",
    stylesViewCss: "View CSS",
    stylesHideCss: "Hide CSS",
    stylesCopyCss: "📋 Copy CSS",
    stylesCopyCssDone: "CSS copied to clipboard!",
    stylesNamePlaceholder: "Snippet name (required)",
    stylesCssPlaceholder: "Paste or write CSS here… (html[data-dsh-mobile] can be used as a mobile scope selector)",
    stylesAddNew: "＋ Add Custom Snippet",
    stylesSave: "💾 Save Snippet",
    stylesCancelEdit: "Cancel",
    stylesEditBtn: "Edit",
    stylesDeleteBtn: "Delete",
    stylesResetAll: "🔄 Reset Defaults",
    stylesEmptyCustom: "No custom snippets yet. Click \"Add Custom Snippet\" to start.",
    stylesLoadFail: "Failed to load style snippets, please try again later",
    stylesSaveSuccess: "Style snippet saved. Refresh to see the effect.",
    stylesDeleteConfirm: "Are you sure you want to delete this custom style snippet?",
    stylesResetConfirm: "Reset all snippets to default states? (Built-ins: PC off / Mobile on. Custom: PC off / Mobile on.)",
    stylesFieldsRequired: "Please fill in both the snippet name and CSS content",
    stylesHint: "💡 Tip: every preset and custom snippet has separate PC / Mobile toggles. Mobile requests add a data-dsh-mobile attribute to <html>. Built-ins target mobile (PC off by default); when enabling them on PC, make sure they do not depend on the data-dsh-mobile scope.",

    // Plugin coexistence banner
    conflictBannerTitle: "Another remote-access plugin detected",
    conflictUnknownPlugin: "another remote-access plugin",
    conflictBannerBody: "{plugin} has already registered the shared pairing service (remoteWebUiPairing); this plugin has automatically yielded it to keep startup safe. Running two remote-access features side by side may cause duplicated entries and inconsistent state — keeping only one is recommended. Copy the diagnosis below and paste it to an AI assistant for step-by-step help.",
    conflictCopyBtn: "📋 Copy diagnosis & fix",
    conflictCopiedTip: "Diagnosis copied! Paste it to your AI assistant",
    conflictReportText: "[DSH plugin conflict diagnosis]\nSymptom: the dsh-remote-mobile settings panel shows \"Another remote-access plugin detected\".\nCause: another remote/Web access plugin registered the shared Cordis service remoteWebUiPairing first; dsh-remote-mobile yielded it to keep startup safe, so both remote features now run in parallel.\nConflicting plugin package: {plugin}\nConflicting loader entry id: {entryId}\nFix (choose ONE):\nOption A (keep dsh-remote-mobile, disable the other):\n1. Open ~/.dsh/profiles/web/cordis.patch.yml\n2. Append these two lines at the end (mind YAML indentation, two spaces before disabled):\n- id: {entryId}\n  disabled: true\n3. Stop the running dsh web process, then run dsh web --no-open again\nOption B (keep the other, remove dsh-remote-mobile):\nRun dsh plugin --profile web remove dsh-remote-mobile and restart dsh web",
    conflictReportNoEntryIdText: "[DSH plugin conflict diagnosis]\nSymptom: the dsh-remote-mobile settings panel shows \"Another remote-access plugin detected\".\nCause: another remote/Web access plugin registered the shared Cordis service remoteWebUiPairing first; dsh-remote-mobile yielded it to keep startup safe, so both remote features now run in parallel.\nConflicting plugin package: {plugin}\nConflicting loader entry id: could not be detected automatically\nFix (choose ONE):\nOption A (keep dsh-remote-mobile, disable the other):\n1. Run dsh --dump-config to list all loader entries and find the entry id of the conflicting plugin\n2. Open ~/.dsh/profiles/web/cordis.patch.yml and append at the end (mind YAML indentation):\n- id: <the conflicting entry id>\n  disabled: true\n3. Stop the running dsh web process, then run dsh web --no-open again\nOption B (keep the other, remove dsh-remote-mobile):\nRun dsh plugin --profile web remove dsh-remote-mobile and restart dsh web",
    conflictBannerDismiss: "Got it",

    // Mobile directory picker (Add Workspace / Select Folder) reminder & one-click patch
    dirPickerBannerTitle: "Mobile \"Add Workspace / Select Folder\" Limitation",
    dirPickerBannerBody: "Because the DSH core stays on loopback (127.0.0.1), the official auto directory picker (dsh-host-directory-picker-auto) mistakes mobile requests via proxy 3081 for local desktop sessions and opens the native OS folder dialog on your PC screen — leaving your phone stuck waiting and unable to add workspaces.\nClick below to enable the in-app web directory browser (browse mode, with strict deduplication) so both mobile and PC can pick folders directly inside the web UI.",
    dirPickerEnableBtn: "⚡ Enable In-App Directory Browser",
    dirPickerEnablingBtn: "Applying patch...",
    dirPickerCopyYamlBtn: "📋 Copy YAML Snippet",
    dirPickerCopiedYamlTip: "YAML snippet copied! Paste it into cordis.patch.yml",
    dirPickerBannerDismiss: "Dismiss",
    dirPickerRestartBannerTitle: "In-App Directory Browser Configured (Pending Reload)",
    dirPickerRestartBannerBody: "Configuration has been written to {path}. If DSH does not hot-reload automatically, please restart dsh web and refresh your mobile browser to add workspaces on mobile.",
    dirPickerEnabledToast: "In-app directory browser enabled! Restart dsh web if HMR did not reload automatically.",
    dirPickerDisabledToast: "Restored PC native directory picker; restart dsh web to apply.",
    dirPickerDisableConfirm: "Restore the PC native OS folder dialog?\n\nOnce restored, PC will open the native macOS / Windows folder window again, but mobile devices will NOT be able to pick folders or add workspaces.",
    dirPickerSectionTitle: "📁 Mobile Workspace Directory Picker Mode",
    dirPickerSectionDesc: "Choose between the in-app web directory browser (works on both mobile and PC) and the native OS folder dialog (PC only). Writing to cordis.patch.yml automatically deduplicates entries.",
    dirPickerStatusActive: "🟢 In-App Web Directory Browser Enabled (Mobile Ready)",
    dirPickerStatusPendingRestart: "⏳ Configured in patch file (Restart DSH or wait for HMR)",
    dirPickerStatusCleanedPendingRestart: "⏳ Legacy patch cleaned (Restart DSH or wait for HMR)",
    dirPickerStatusNativeWarn: "⚠️ Native OS Dialog Active (Mobile cannot add workspaces)",
    dirPickerStatusLegacyConflict: "🚨 Incompatible Legacy Patch Detected (Hides Add Workspace Entry)",
    dirPickerRestoreNativeBtn: "🔄 Restore PC Native Picker",
    dirPickerPatchFileLabel: "Target patch file: ",
    dirPickerLegacyConflictBannerTitle: "Incompatible Legacy Directory-Picker Patch Detected (Hides Workspace Entry)",
    dirPickerLegacyConflictBannerBody: "This DSH version (≥ 0.2.3-alpha.3) uses always-registered Factory surfaces for directory picking. Disabling directory-picker in cordis.patch.yml leaves workspace directory-flow slots unclaimed and causes the Create/Add Workspace entry to disappear.\nClick below to remove the legacy patch and restart DSH. To use the in-app web directory browser on mobile, pass --trusted-host <LAN IP / Tailscale IP / domain> to DSH, configure DSH's connection.trustedHosts, or switch this plugin to direct mode.",
    dirPickerLegacyCleanBtn: "🧹 Clean Legacy Patch",
    dirPickerLegacyCleaningBtn: "Cleaning legacy patch...",
    dirPickerLegacyCleanedToast: "Legacy directory-picker patch removed! Restart DSH (or wait for HMR) to restore the Add Workspace entry.",
    dirPickerLegacyRestartBannerTitle: "Legacy Directory-Picker Patch Removed (Pending Restart)",
    dirPickerLegacyRestartBannerBody: "The incompatible legacy patch has been removed from {path}. If DSH did not hot-reload automatically, please restart DSH and refresh the page to restore the Create/Add Workspace entry.",
    dirPickerNewArchBannerBody: "DSH (≥ 0.2.3-alpha.3) is running on loopback (127.0.0.1), so the official auto directory picker resolves to the PC native OS dialog and cannot open on mobile.\nNewer DSH versions no longer support forcing browse mode by disabling directory-picker (applying the legacy patch causes the Add Workspace entry to disappear). Use any official host fact instead so auto resolves to browse:\n1. Start DSH with --trusted-host <LAN IP / Tailscale IP / domain>, or add a non-loopback authority to DSH's own connection.trustedHosts;\n2. Switch this plugin to direct mode bound to a non-loopback NIC IP;\n3. Launch DSH over SSH.",
    dirPickerSectionDescNewArch: "On DSH ≥ 0.2.3-alpha.3, the official directory-picker (auto) owns the workspace directory flows and legacy patches that disable auto are incompatible. To enable the in-app web browser for mobile, configure DSH's --trusted-host / connection.trustedHosts (accepts LAN IP, Tailscale IP, or domain) or use direct mode.",

    // Toast
    toastDeviceConnected: "🎉 New device connected: {name} ({ip})",
    toastDeviceOnline: "📶 Device reconnected: {name} ({ip})",
    toastIpLocked: "🚫 Security Alert: IP {ip} locked due to consecutive failures!"
  }
};

/**
 * 获取当前界面的语言标识 ('zh' 或 'en')
 */
export function resolveLocale(ctx, status) {

  if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
    return document.documentElement.lang.toLowerCase().startsWith('en') ? 'en' : 'zh';
  }

  if (status && typeof status.locale === 'string') {
    return status.locale.toLowerCase().startsWith('en') ? 'en' : 'zh';
  }

  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'zh';
  }

  return 'zh';
}

/**
 * 翻译文本函数
 */
export function t(key, lang, params) {
  var currentLang = (lang && (lang.startsWith('en') || lang === 'en')) ? 'en' : 'zh';
  var dict = translations[currentLang] || translations.zh;
  var text = dict[key] || translations.zh[key] || key;

  if (params && typeof params === 'object') {
    for (var p in params) {
      if (Object.prototype.hasOwnProperty.call(params, p)) {
        text = text.replace(new RegExp('\\{' + p + '\\}', 'g'), String(params[p]));
      }
    }
  }
  return text;
}

/**
 * 翻译设备名称 (中英双语自适应)
 */
export function formatDeviceName(name, lang) {
  if (!name) return lang === 'en' ? 'Mobile Device' : '移动端设备';
  if (lang !== 'en') return name;

  return name
    .replace(/手机/g, 'Phone')
    .replace(/移动设备/g, 'Mobile Device')
    .replace(/微信内置浏览器/g, 'WeChat Browser')
    .replace(/局域网免密临时设备/g, 'LAN Bypass Device')
    .replace(/Tailscale免密临时设备/g, 'Tailscale Bypass Device');
}

/**
 * 翻译认证类型徽章 (中英双语自适应)
 */
export function formatAuthType(authType, lang) {
  if (!authType) return lang === 'en' ? '⚪ Pending' : '⚪ 待认证';
  if (lang !== 'en') return authType;

  if (authType.includes('扫码配对') || authType.includes('配对码')) {
    if (authType.includes('365')) return '📱 QR Pairing (365d)';
    return '📱 QR Authenticated';
  }
  if (authType.includes('长期密码') || authType.includes('密码验证')) {
    if (authType.includes('365')) return '🔑 Password Auth (365d)';
    return '🔑 Password Auth';
  }
  if (authType.includes('局域网') || authType.includes('LAN')) {
    return '⚡ LAN Direct Bypass';
  }
  if (authType.includes('Tailscale')) {
    return '⚡ Tailscale Bypass';
  }
  if (authType.includes('待认证') || authType.includes('未认证')) {
    return '⚪ Pending';
  }
  return authType;
}

/**
 * 格式化输错次数 (单复数兼容)
 */
export function formatFailedAttempts(count, lang) {
  if (lang === 'en') {
    return count === 1 ? '⚠️ 1 failed attempt' : `⚠️ ${count} failed attempts`;
  }
  return `⚠️ 曾失败 ${count} 次`;
}

