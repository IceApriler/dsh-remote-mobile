/**
 * DSH 目录选择器（Directory Picker）配置检测与幂等补丁管理模块
 *
 * 【背景与问题】
 * DSH 官方默认的 `id: directory-picker`（`@deepseek-ai/dsh-host-directory-picker-auto`）
 * 仅在进程启动时根据 `webServer.host` 是否为 127.0.0.1 回环地址来判断“本机 / 远程”：
 * - 本插件默认采用安全接入代理模式（DSH 核心保持 127.0.0.1:3080 回环，由 3081 代理对外）；
 * - `auto` 因此将所有来自手机端 3081 的请求误判为“本机桌面操作”，直接调用 PC 的系统原生文件选择窗（native）；
 * - 最终导致弹窗出现在 PC 屏幕上，手机浏览器一直转圈等待，无法在手机端选择文件夹或添加工作区。
 *
 * 【解决方案】
 * 1. 运行时检测：结合 Cordis loader 激活树与 `~/.dsh/profiles/web/cordis.patch.yml` 配置文件，
 *    精准判断当前是否已启用网页内目录选择器（`browse` 模式）；
 * 2. 幂等补丁写入：支持在设置页一键开启/恢复，写入时对 `directory-picker`、`directory-picker-browse`、
 *    `ui-directory-picker-browse` 三项分别执行严格结构化去重，绝不产生重复条目，且完整保留用户其它配置。
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DSH_HOME } from '../auth/token.js'

export const AUTO_DIRECTORY_PICKER_ID = 'directory-picker'
export const AUTO_DIRECTORY_PICKER_PKG = '@deepseek-ai/dsh-host-directory-picker-auto'
export const HOST_DIRECTORY_PICKER_BROWSE_ID = 'directory-picker-browse'
export const HOST_DIRECTORY_PICKER_BROWSE_PKG = '@deepseek-ai/dsh-host-directory-picker-browse'
export const UI_DIRECTORY_PICKER_BROWSE_ID = 'ui-directory-picker-browse'
export const UI_DIRECTORY_PICKER_BROWSE_PKG = '@deepseek-ai/dsh-client-ui-directory-picker-browse'
export const UI_DIRECTORY_PICKER_NATIVE_ID = 'ui-directory-picker-native'
export const UI_DIRECTORY_PICKER_NATIVE_PKG = '@deepseek-ai/dsh-client-ui-directory-picker-native'

/** 标准可复制/可注入的 YAML 配置片段 */
export const DIRECTORY_PICKER_YAML_SNIPPET = [
  '# 远程手机访问时固定使用应用内目录浏览器。',
  '#    DSH 的 dsh-host-directory-picker-auto 只根据 DSH 核心是否绑定 127.0.0.1 来判断“本机/远程”；',
  '#    本插件让核心保持回环、由 3081 代理对外，因此手机请求也被 auto 误判成“本机”，于是 native 选择器弹在 PC 上。',
  '#    可以用下面配置强制使用网页目录选择器。',
  '- id: directory-picker',
  '  disabled: true',
  '- insert:',
  '    - id: directory-picker-browse',
  "      name: '@deepseek-ai/dsh-host-directory-picker-browse'",
  '    - id: ui-directory-picker-browse',
  "      name: '@deepseek-ai/dsh-client-ui-directory-picker-browse'",
].join('\n')

export interface DirectoryPickerPatchInspection {
  /** `- id: directory-picker` 是否已设置 `disabled: true` */
  autoDisabled: boolean
  /** 是否存在 `- id: directory-picker` 条目 */
  hasAutoEntry: boolean
  /** `@deepseek-ai/dsh-host-directory-picker-browse` 是否已插入且未禁用 */
  hostBrowseInserted: boolean
  /** `@deepseek-ai/dsh-client-ui-directory-picker-browse` 是否已插入且未禁用 */
  uiBrowseInserted: boolean
  /** 三项配置是否已在 patch 文件中全部就绪 */
  configured: boolean
  /** 是否仅配置了其中一部分（缺失其余项） */
  partial: boolean
}

export interface DirectoryPickerRuntimeInspection {
  /** 是否能够从 Cordis loader 或 directoryPicker 服务探测到目录选择器状态 */
  detected: boolean
  /** 运行时中 `browse` 目录选择器是否已激活生效 */
  browseActive: boolean
  /** 运行时中 `auto` 目录选择器是否仍处于启用状态 */
  autoActive: boolean
  /** 运行时中 `auto` 目录选择器是否被显式禁用（通常由本插件补丁写入 disabled: true 引起） */
  autoDisabledInRuntime?: boolean
  /** 运行时中 `ui-directory-picker-browse` 是否已激活（DSH 0.2.3+ web-app bundle 默认自带） */
  uiBrowseActive?: boolean
  /** 运行时中 `ui-directory-picker-native` 是否已激活（DSH ≥ 0.2.3-alpha.3 与 browse 同时常驻注册为 Factory） */
  uiNativeActive?: boolean
  /** 是否处于 DSH ≥ 0.2.3-alpha.3 常驻双 Factory 架构（禁用 auto 会导致创建工作区入口消失） */
  alwaysRegisteredFactory?: boolean
}

export interface DirectoryPickerStatus {
  /** 配置文件中是否已完整开启 browse 补丁 */
  patchEnabled: boolean
  /** 配置文件中是否仅开启了部分项 */
  patchPartial: boolean
  /** 当前运行时中网页目录选择器是否已生效 */
  runtimeActive: boolean
  /** 配置已变更但当前进程尚未生效（需要重启 DSH 或等待 HMR 重载） */
  restartRequired: boolean
  /** 当前是否需要向用户展示醒目提醒（回环核心且未开启 browse 时为 true） */
  needsWarning: boolean
  /** 当前 DSH 运行在 ≥ 0.2.3-alpha.3 常驻 Factory 架构下，禁用 auto 的旧补丁不再适用 */
  legacyPatchUnsupported: boolean
  /** 在新版常驻 Factory 架构下检测到旧补丁残留或 auto 被禁用（会导致创建工作区入口消失） */
  legacyPatchConflict: boolean
  /** 目标 cordis.patch.yml 的绝对路径 */
  patchFilePath: string
  /** 标准可复制的 YAML 配置片段（新版架构下返回空字符串以避免误用旧补丁） */
  yamlSnippet: string
}

/** 运行时上下文绑定状态（由插件主入口 apply 注入） */
let boundCtx: any = null
let boundIsLoopbackCore: () => boolean = () => true

/**
 * 绑定 Cordis 运行时上下文与回环核心判定函数（供 /status 路由实时查询）
 */
export function bindDirectoryPickerRuntime(ctx: any, isLoopbackCore?: () => boolean): void {
  boundCtx = ctx
  if (typeof isLoopbackCore === 'function') {
    boundIsLoopbackCore = isLoopbackCore
  }
}

/**
 * 定位当前运行中 DSH Profile 的 `cordis.patch.yml` 路径
 *
 * 优先级：
 * 1. 显式传入的 customPath；
 * 2. 运行时官方服务 `ctx.get('profileContext')` 提供的 `patchPath` / `dir`（兼容 web / desktop / 自定义 profile）；
 * 3. 环境变量 `DSH_PROFILE_DIR`（`<DSH_PROFILE_DIR>/cordis.patch.yml`）；
 * 4. 环境变量 `DSH_PROFILE`（`<DSH_HOME>/profiles/<DSH_PROFILE>/cordis.patch.yml`）；
 * 5. 兜底 `~/.dsh/profiles/web/cordis.patch.yml` 或已存在的其他单 profile。
 */
export function resolveDirectoryPickerPatchPath(customPath?: string, ctx: any = boundCtx): string {
  if (customPath && typeof customPath === 'string') return customPath

  // 1. 优先从 Cordis 运行时 profileContext 读取当前 profile 的精确 patch 路径
  try {
    const profileCtx = typeof ctx?.get === 'function' ? ctx.get('profileContext') : undefined
    if (profileCtx && typeof profileCtx === 'object') {
      if (typeof profileCtx.patchPath === 'string' && profileCtx.patchPath.trim()) {
        return profileCtx.patchPath.trim()
      }
      if (typeof profileCtx.dir === 'string' && profileCtx.dir.trim()) {
        return join(profileCtx.dir.trim(), 'cordis.patch.yml')
      }
    }
  } catch {}

  // 2. 其次读取启动环境变量 DSH_PROFILE_DIR / DSH_PROFILE
  const envProfileDir = process.env.DSH_PROFILE_DIR?.trim()
  if (envProfileDir) {
    return join(envProfileDir, 'cordis.patch.yml')
  }
  const envProfileName = process.env.DSH_PROFILE?.trim()
  if (envProfileName) {
    return join(DSH_HOME, 'profiles', envProfileName, 'cordis.patch.yml')
  }

  // 3. 兜底默认 web profile 或已有单 profile
  const webPatch = join(DSH_HOME, 'profiles', 'web', 'cordis.patch.yml')
  if (existsSync(webPatch)) return webPatch

  try {
    const profilesDir = join(DSH_HOME, 'profiles')
    if (existsSync(profilesDir)) {
      const dirs = readdirSync(profilesDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
      if (dirs.includes('web')) return webPatch
      for (const d of dirs) {
        const candidate = join(profilesDir, d, 'cordis.patch.yml')
        if (existsSync(candidate)) return candidate
      }
    }
  } catch {}

  return webPatch
}

/**
 * 去除 YAML 标量值两端的单双引号与行尾注释
 */
function stripYamlScalar(raw: string): string {
  let val = raw.trim()
  // 若未加引号且带注释，剥离 # 注释
  if (!val.startsWith("'") && !val.startsWith('"') && val.includes('#')) {
    val = val.split('#')[0].trim()
  }
  if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
    val = val.slice(1, -1).trim()
  }
  return val
}

interface ParsedSubItem {
  startLine: number
  endLine: number
  id: string
  name: string
  disabled: boolean | null
}

interface ParsedTopBlock {
  kind: 'entry' | 'insert' | 'other'
  startLine: number
  endLine: number
  id: string
  name: string
  disabled: boolean | null
  disabledLineIndex: number
  hasOtherKeys: boolean
  subItems: ParsedSubItem[]
}

/**
 * 将 cordis.patch.yml 按顶层列表项（`- ...`）解析为结构化块，便于精确检查、去重与移除
 */
function parsePatchBlocks(lines: string[]): ParsedTopBlock[] {
  const topIndices: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (/^-\s+/.test(lines[i])) {
      topIndices.push(i)
    }
  }

  const blocks: ParsedTopBlock[] = []

  for (let idx = 0; idx < topIndices.length; idx++) {
    const startLine = topIndices[idx]
    let endLine = idx + 1 < topIndices.length ? topIndices[idx + 1] - 1 : lines.length - 1

    // 末尾的注释或空行如果不属于当前块（例如紧贴下一个块上方的注释），剥离出来
    while (endLine > startLine) {
      const l = lines[endLine].trim()
      if (l === '' || l.startsWith('#')) {
        endLine--
      } else {
        break
      }
    }

    const firstLine = lines[startLine]
    if (/^-\s*insert\s*:\s*(?:#.*)?$/.test(firstLine)) {
      // 解析 - insert: 下的子列表项
      const subStartIndices: number[] = []
      for (let i = startLine + 1; i <= endLine; i++) {
        if (/^\s+-\s+/.test(lines[i])) {
          subStartIndices.push(i)
        }
      }

      const subItems: ParsedSubItem[] = []
      for (let sIdx = 0; sIdx < subStartIndices.length; sIdx++) {
        const sStart = subStartIndices[sIdx]
        let sEnd = sIdx + 1 < subStartIndices.length ? subStartIndices[sIdx + 1] - 1 : endLine
        while (sEnd > sStart && (lines[sEnd].trim() === '' || lines[sEnd].trim().startsWith('#'))) {
          sEnd--
        }

        let itemId = ''
        let itemName = ''
        let itemDisabled: boolean | null = null

        for (let k = sStart; k <= sEnd; k++) {
          const text = lines[k].replace(/^\s*-\s*/, '').trim()
          const idMatch = text.match(/^id\s*:\s*(.+)$/)
          if (idMatch) itemId = stripYamlScalar(idMatch[1])
          const nameMatch = text.match(/^name\s*:\s*(.+)$/)
          if (nameMatch) itemName = stripYamlScalar(nameMatch[1])
          const disMatch = text.match(/^disabled\s*:\s*(.+)$/)
          if (disMatch) {
            const v = stripYamlScalar(disMatch[1]).toLowerCase()
            if (v === 'true') itemDisabled = true
            else if (v === 'false') itemDisabled = false
          }
        }

        subItems.push({
          startLine: sStart,
          endLine: sEnd,
          id: itemId,
          name: itemName,
          disabled: itemDisabled,
        })
      }

      blocks.push({
        kind: 'insert',
        startLine,
        endLine,
        id: '',
        name: '',
        disabled: null,
        disabledLineIndex: -1,
        hasOtherKeys: false,
        subItems,
      })
    } else {
      // 普通顶层条目（如 `- id: directory-picker`）
      let entryId = ''
      let entryName = ''
      let entryDisabled: boolean | null = null
      let disabledLineIndex = -1
      let hasOtherKeys = false

      for (let k = startLine; k <= endLine; k++) {
        const rawLine = lines[k]
        const trimmed = rawLine.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        const clean = k === startLine ? rawLine.replace(/^-\s*/, '').trim() : trimmed
        const idMatch = clean.match(/^id\s*:\s*(.+)$/)
        if (idMatch) {
          entryId = stripYamlScalar(idMatch[1])
          continue
        }
        const nameMatch = clean.match(/^name\s*:\s*(.+)$/)
        if (nameMatch) {
          entryName = stripYamlScalar(nameMatch[1])
          continue
        }
        const disMatch = clean.match(/^disabled\s*:\s*(.+)$/)
        if (disMatch) {
          const v = stripYamlScalar(disMatch[1]).toLowerCase()
          if (v === 'true') entryDisabled = true
          else if (v === 'false') entryDisabled = false
          disabledLineIndex = k
          continue
        }
        hasOtherKeys = true
      }

      blocks.push({
        kind: entryId || entryName ? 'entry' : 'other',
        startLine,
        endLine,
        id: entryId,
        name: entryName,
        disabled: entryDisabled,
        disabledLineIndex,
        hasOtherKeys,
        subItems: [],
      })
    }
  }

  return blocks
}

function isHostBrowseItem(item: { id: string; name: string }): boolean {
  return item.name === HOST_DIRECTORY_PICKER_BROWSE_PKG || item.id === HOST_DIRECTORY_PICKER_BROWSE_ID
}

function isUiBrowseItem(item: { id: string; name: string }): boolean {
  return item.name === UI_DIRECTORY_PICKER_BROWSE_PKG || item.id === UI_DIRECTORY_PICKER_BROWSE_ID
}

function isAutoPickerBlock(block: ParsedTopBlock): boolean {
  return (
    block.kind === 'entry' &&
    (block.id === AUTO_DIRECTORY_PICKER_ID || block.name === AUTO_DIRECTORY_PICKER_PKG)
  )
}

/**
 * 解析 `cordis.patch.yml` 文本内容，检查目录选择器相关配置状态
 */
export function inspectDirectoryPickerPatchContent(content: string): DirectoryPickerPatchInspection {
  if (!content || typeof content !== 'string') {
    return {
      autoDisabled: false,
      hasAutoEntry: false,
      hostBrowseInserted: false,
      uiBrowseInserted: false,
      configured: false,
      partial: false,
    }
  }

  const lines = content.split(/\r?\n/)
  const blocks = parsePatchBlocks(lines)

  let hasAutoEntry = false
  let autoDisabled = false
  let hostBrowseInserted = false
  let uiBrowseInserted = false

  for (const block of blocks) {
    if (isAutoPickerBlock(block)) {
      hasAutoEntry = true
      autoDisabled = block.disabled === true
    } else if (block.kind === 'entry') {
      if (isHostBrowseItem(block) && block.disabled !== true) {
        hostBrowseInserted = true
      }
      if (isUiBrowseItem(block) && block.disabled !== true) {
        uiBrowseInserted = true
      }
    } else if (block.kind === 'insert') {
      for (const sub of block.subItems) {
        if (isHostBrowseItem(sub) && sub.disabled !== true) {
          hostBrowseInserted = true
        }
        if (isUiBrowseItem(sub) && sub.disabled !== true) {
          uiBrowseInserted = true
        }
      }
    }
  }

  const configured = autoDisabled && hostBrowseInserted && uiBrowseInserted
  const partial = !configured && (autoDisabled || hostBrowseInserted || uiBrowseInserted)

  return {
    autoDisabled,
    hasAutoEntry,
    hostBrowseInserted,
    uiBrowseInserted,
    configured,
    partial,
  }
}

/**
 * 检查 Cordis 运行时目录选择器的真实激活状态：
 * 1. 优先读取官方服务 `ctx.get('directoryPicker')?.capability()?.kind`（最权威真源，
 *    覆盖 auto 按 `connection.trustedHosts` / 非回环绑定 / SSH 自动解析为 `browse` 的所有场景）；
 * 2. 结合 `loader.entries()` 识别 `auto`、`directory-picker-browse`、`ui-directory-picker-browse` 条目状态；
 *    注意：`auto` 在 DSH 0.2.3+ 解析为 `browse` 时会在内存树中动态挂载 `directory-picker-browse`
 *    同时保持 `auto` 自身启用，因此不能再将 `autoActive === true` 等同于 `native`。
 */
export function inspectRuntimeDirectoryPicker(ctx: any = boundCtx): DirectoryPickerRuntimeInspection {
  try {
    // 1. 优先读取 directoryPicker 服务的真实能力声明
    let capabilityKind: string | undefined
    try {
      const pickerService = typeof ctx?.get === 'function' ? ctx.get('directoryPicker') : undefined
      if (pickerService && typeof pickerService.capability === 'function') {
        const cap = pickerService.capability()
        if (cap && typeof cap.kind === 'string') {
          capabilityKind = cap.kind
        }
      }
    } catch {}

    // 2. 同步扫描 loader 条目（兼容旧版及识别 uiBrowseActive / uiNativeActive / autoActive / autoDisabledInRuntime）
    const loader = typeof ctx?.get === 'function' ? ctx.get('loader') : undefined
    let sawPickerEntry = false
    let autoActive = false
    let autoDisabledInRuntime = false
    let hostBrowseActive = false
    let uiBrowseActive = false
    let uiNativeActive = false

    if (loader && typeof loader.entries === 'function') {
      const entries = [...loader.entries()]
      for (const entry of entries) {
        try {
          const id = typeof entry?.id === 'string' ? entry.id : ''
          const name = typeof entry?.options?.name === 'string' ? entry.options.name : ''
          const disabled = Boolean(entry?.disabled)

          if (id === AUTO_DIRECTORY_PICKER_ID || name === AUTO_DIRECTORY_PICKER_PKG) {
            sawPickerEntry = true
            if (disabled) autoDisabledInRuntime = true
            else autoActive = true
          }
          if (id === HOST_DIRECTORY_PICKER_BROWSE_ID || name === HOST_DIRECTORY_PICKER_BROWSE_PKG) {
            sawPickerEntry = true
            if (!disabled) hostBrowseActive = true
          }
          if (id === UI_DIRECTORY_PICKER_BROWSE_ID || name === UI_DIRECTORY_PICKER_BROWSE_PKG) {
            sawPickerEntry = true
            if (!disabled) uiBrowseActive = true
          }
          if (id === UI_DIRECTORY_PICKER_NATIVE_ID || name === UI_DIRECTORY_PICKER_NATIVE_PKG) {
            sawPickerEntry = true
            if (!disabled) uiNativeActive = true
          }
        } catch {}
      }
    }

    // DSH ≥ 0.2.3-alpha.3 中 ui-directory-picker-browse 与 ui-directory-picker-native 同时作为常驻 Factory 注册，
    // 均不再占用 ui-workspace 的 directoryFlow slot，改由 directory-picker (auto) 的浏览器半部占用。
    const alwaysRegisteredFactory = uiBrowseActive && uiNativeActive

    // 3. 若处于新版常驻 Factory 架构且 auto 被禁用，即便 Host 端 directoryPicker-browse 仍声明 capability.kind === 'browse'，
    //    浏览器端 4 个 directoryFlow slot 也会全部空置（创建工作区入口消失），绝不能误报 browseActive: true。
    if (alwaysRegisteredFactory && autoDisabledInRuntime) {
      return {
        detected: true,
        browseActive: false,
        autoActive,
        autoDisabledInRuntime,
        uiBrowseActive,
        uiNativeActive,
        alwaysRegisteredFactory,
      }
    }

    // 4. 若能读取到真实能力声明，以能力声明为准
    if (capabilityKind === 'browse') {
      return {
        detected: true,
        browseActive: true,
        autoActive,
        autoDisabledInRuntime,
        uiBrowseActive,
        uiNativeActive,
        alwaysRegisteredFactory,
      }
    }
    if (capabilityKind === 'native') {
      return {
        detected: true,
        browseActive: false,
        autoActive,
        autoDisabledInRuntime,
        uiBrowseActive,
        uiNativeActive,
        alwaysRegisteredFactory,
      }
    }

    // 5. 若无能力服务，检查 connection.allowsRemoteAuthorities（DSH 0.2.3+ auto 据此解析为 browse）
    let allowsRemoteAuthorities = false
    try {
      const conn = typeof ctx?.get === 'function' ? ctx.get('connection') : undefined
      if (conn && conn.allowsRemoteAuthorities === true) {
        allowsRemoteAuthorities = true
      }
    } catch {}

    if (!sawPickerEntry && !allowsRemoteAuthorities) {
      return { detected: false, browseActive: false, autoActive: false }
    }

    // 只要 hostBrowseActive 与 uiBrowseActive 均激活（含 auto 动态挂载的内存 browse），
    // 或 auto 激活且 connection.allowsRemoteAuthorities 为真，即说明当前已经是 browse 模式。
    const browseActive =
      (hostBrowseActive && uiBrowseActive) ||
      (autoActive && allowsRemoteAuthorities)

    return {
      detected: true,
      browseActive,
      autoActive,
      autoDisabledInRuntime,
      uiBrowseActive,
      uiNativeActive,
      alwaysRegisteredFactory,
    }
  } catch {
    return { detected: false, browseActive: false, autoActive: false }
  }
}

/**
 * 幂等合并网页目录选择器配置到 `cordis.patch.yml` 内容中（严格去重）
 *
 * 去重规则：
 * 1. 若已存在一个或多个 `- id: directory-picker`：就地将其设为 `disabled: true`，合并重复项；
 * 2. 若已存在 `directory-picker-browse` 或 `ui-directory-picker-browse`（无论在哪个 `insert` 块下）：
 *    不重复插入，仅补充缺失的那一项（若原项被设为 `disabled: true` 则移除禁用标记）；
 * 3. 若三项均已就绪，原样返回，`changed: false`。
 */
export interface ApplyDirectoryPickerPatchOptions {
  /** 运行时宿主 bundle 已内置 ui-directory-picker-browse 时跳过插入，避免与官方重复 */
  skipUiBrowse?: boolean
}

export function applyDirectoryPickerBrowsePatch(
  rawContent: string,
  options: ApplyDirectoryPickerPatchOptions = {}
): { content: string; changed: boolean } {
  const skipUiBrowse = Boolean(options.skipUiBrowse)
  const initialInspection = inspectDirectoryPickerPatchContent(rawContent)
  const alreadyConfigured = skipUiBrowse
    ? initialInspection.autoDisabled && initialInspection.hostBrowseInserted
    : initialInspection.configured
  if (alreadyConfigured) {
    return { content: rawContent, changed: false }
  }

  const lines = rawContent ? rawContent.split(/\r?\n/) : []
  const blocks = parsePatchBlocks(lines)
  const linesToRemove = new Set<number>()

  // 1. 处理已有的 `- id: directory-picker` 块（就地更新首块，清除多余重复块）
  const autoBlocks = blocks.filter(isAutoPickerBlock)
  let autoHandledInPlace = false

  if (autoBlocks.length > 0) {
    const primary = autoBlocks[0]
    autoHandledInPlace = true
    if (primary.disabled !== true) {
      if (primary.disabledLineIndex !== -1) {
        lines[primary.disabledLineIndex] = '  disabled: true'
      } else {
        lines[primary.startLine] = `${lines[primary.startLine]}\n  disabled: true`
      }
    }
    // 若用户此前手误写了多个重复的 `- id: directory-picker`，清理后续重复项
    for (let i = 1; i < autoBlocks.length; i++) {
      const dup = autoBlocks[i]
      for (let k = dup.startLine; k <= dup.endLine; k++) {
        linesToRemove.add(k)
      }
    }
  }

  // 2. 检查已有的 browse 条目是否有被设为 disabled: true 的，若有则解除禁用
  for (const block of blocks) {
    if (block.kind === 'insert') {
      for (const sub of block.subItems) {
        if ((isHostBrowseItem(sub) || isUiBrowseItem(sub)) && sub.disabled === true) {
          for (let k = sub.startLine; k <= sub.endLine; k++) {
            if (/^\s*disabled\s*:\s*true\b/i.test(lines[k])) {
              linesToRemove.add(k)
            }
          }
        }
      }
    }
  }

  const filteredLines = lines.filter((_, idx) => !linesToRemove.has(idx))
  let intermediate = filteredLines.join('\n')
  const afterInPlace = inspectDirectoryPickerPatchContent(intermediate)

  const needAuto = !autoHandledInPlace && !afterInPlace.autoDisabled
  const needHostBrowse = !afterInPlace.hostBrowseInserted
  const needUiBrowse = !skipUiBrowse && !afterInPlace.uiBrowseInserted

  const appendLines: string[] = []
  const hasHeaderComment = intermediate.includes('dsh-host-directory-picker-auto') ||
    intermediate.includes('远程手机访问时固定使用应用内目录浏览器')

  if ((needAuto || needHostBrowse || needUiBrowse) && !hasHeaderComment) {
    appendLines.push(
      '# 远程手机访问时固定使用应用内目录浏览器。',
      '#    DSH 的 dsh-host-directory-picker-auto 只根据 DSH 核心是否绑定 127.0.0.1 来判断“本机/远程”；',
      '#    本插件让核心保持回环、由 3081 代理对外，因此手机请求也被 auto 误判成“本机”，于是 native 选择器弹在 PC 上。',
      '#    可以用下面配置强制使用网页目录选择器。'
    )
  }

  if (needAuto) {
    appendLines.push('- id: directory-picker', '  disabled: true')
  }

  if (needHostBrowse || needUiBrowse) {
    appendLines.push('- insert:')
    if (needHostBrowse) {
      appendLines.push(
        `    - id: ${HOST_DIRECTORY_PICKER_BROWSE_ID}`,
        `      name: '${HOST_DIRECTORY_PICKER_BROWSE_PKG}'`
      )
    }
    if (needUiBrowse) {
      appendLines.push(
        `    - id: ${UI_DIRECTORY_PICKER_BROWSE_ID}`,
        `      name: '${UI_DIRECTORY_PICKER_BROWSE_PKG}'`
      )
    }
  }

  if (appendLines.length > 0) {
    const trimmedBase = intermediate.replace(/\s+$/, '')
    intermediate = trimmedBase
      ? `${trimmedBase}\n\n${appendLines.join('\n')}\n`
      : `${appendLines.join('\n')}\n`
  } else if (intermediate && !intermediate.endsWith('\n')) {
    intermediate += '\n'
  }

  return {
    content: intermediate,
    changed: intermediate !== rawContent,
  }
}

/**
 * 判断一行注释是否属于目录选择器补丁自带的说明注释
 */
function isDirectoryPickerPatchComment(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.startsWith('#')) return false
  return (
    trimmed.includes('远程手机访问时固定使用应用内目录浏览器') ||
    trimmed.includes('dsh-host-directory-picker-auto') ||
    trimmed.includes('native 选择器弹在 PC 上') ||
    trimmed.includes('强制使用网页目录选择器') ||
    trimmed.includes('directory-picker-browse')
  )
}

/**
 * 从 `cordis.patch.yml` 内容中安全移除网页目录选择器补丁（恢复 PC 原生目录选择器）
 *
 * 仅移除与 directory-picker 相关的禁用项与两个 browse 插入项，100% 保留用户其他配置。
 */
export function removeDirectoryPickerBrowsePatch(rawContent: string): { content: string; changed: boolean } {
  if (!rawContent || typeof rawContent !== 'string') {
    return { content: rawContent || '', changed: false }
  }

  const lines = rawContent.split(/\r?\n/)
  const blocks = parsePatchBlocks(lines)
  const linesToRemove = new Set<number>()

  // 1. 移除目录选择器补丁专属的说明注释行
  for (let i = 0; i < lines.length; i++) {
    if (isDirectoryPickerPatchComment(lines[i])) {
      linesToRemove.add(i)
    }
  }

  // 2. 处理各个结构化块
  for (const block of blocks) {
    if (isAutoPickerBlock(block)) {
      if (block.hasOtherKeys) {
        // 如果用户在 directory-picker 下还写了其他属性（如 config），仅移除 disabled 行
        if (block.disabledLineIndex !== -1) {
          linesToRemove.add(block.disabledLineIndex)
        }
      } else {
        for (let k = block.startLine; k <= block.endLine; k++) {
          linesToRemove.add(k)
        }
      }
    } else if (block.kind === 'entry' && (isHostBrowseItem(block) || isUiBrowseItem(block))) {
      for (let k = block.startLine; k <= block.endLine; k++) {
        linesToRemove.add(k)
      }
    } else if (block.kind === 'insert') {
      let remainingSubCount = 0
      for (const sub of block.subItems) {
        if (isHostBrowseItem(sub) || isUiBrowseItem(sub)) {
          for (let k = sub.startLine; k <= sub.endLine; k++) {
            linesToRemove.add(k)
          }
        } else {
          remainingSubCount++
        }
      }
      // 若该 `- insert:` 块下的所有子项均已被移除，则连同 `- insert:` 头一起清理
      if (remainingSubCount === 0 && block.subItems.length > 0) {
        for (let k = block.startLine; k <= block.endLine; k++) {
          linesToRemove.add(k)
        }
      }
    }
  }

  if (linesToRemove.size === 0) {
    return { content: rawContent, changed: false }
  }

  const keptLines = lines.filter((_, idx) => !linesToRemove.has(idx))
  // 折叠连续超过 2 行的空白行，保持文件整洁
  const normalizedLines: string[] = []
  let blankRun = 0
  for (const line of keptLines) {
    if (line.trim() === '') {
      blankRun++
      if (blankRun <= 1) normalizedLines.push('')
    } else {
      blankRun = 0
      normalizedLines.push(line)
    }
  }

  const joined = normalizedLines.join('\n').replace(/^\n+/, '').replace(/\s+$/, '')
  const finalContent = joined ? `${joined}\n` : ''

  return {
    content: finalContent,
    changed: finalContent !== rawContent,
  }
}

/**
 * 原子写入目标 `cordis.patch.yml` 文件
 */
function atomicWritePatchFile(filePath: string, content: string): void {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
  try {
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(tmpPath, content, 'utf8')
    renameSync(tmpPath, filePath)
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath)
    } catch {}
    throw err
  }
}

/**
 * 获取目录选择器当前综合状态（供 `/api/remote-mobile/status` 与设置页消费）
 */
export function getDirectoryPickerStatus(customPatchPath?: string): DirectoryPickerStatus {
  const patchFilePath = resolveDirectoryPickerPatchPath(customPatchPath)
  let rawContent = ''
  try {
    if (existsSync(patchFilePath)) {
      rawContent = readFileSync(patchFilePath, 'utf8')
    }
  } catch {}

  const patchInfo = inspectDirectoryPickerPatchContent(rawContent)
  const runtimeInfo = inspectRuntimeDirectoryPicker()
  const isLoopback = boundIsLoopbackCore()
  // DSH 0.2.3+ web-app bundle 已默认内置 ui-directory-picker-browse，无需在 patch 中重复声明
  const uiBrowseBuiltIn = Boolean(runtimeInfo.detected && runtimeInfo.uiBrowseActive && !patchInfo.uiBrowseInserted)
  const patchEnabled = uiBrowseBuiltIn
    ? patchInfo.autoDisabled && patchInfo.hostBrowseInserted
    : patchInfo.configured
  const hasAnyPatchEntry = patchInfo.autoDisabled || patchInfo.hostBrowseInserted || patchInfo.uiBrowseInserted
  const patchPartial = !patchEnabled && hasAnyPatchEntry

  // DSH ≥ 0.2.3-alpha.3 中双 surface 均为常驻 Factory，禁用 directory-picker 会导致创建工作区入口消失
  const legacyPatchUnsupported = Boolean(runtimeInfo.detected && runtimeInfo.alwaysRegisteredFactory)
  const legacyPatchConflict =
    legacyPatchUnsupported && (hasAnyPatchEntry || Boolean(runtimeInfo.autoDisabledInRuntime))

  // 若运行时可探测到目录选择器状态，则以运行时实际状态为准；否则以配置文件状态为准
  const runtimeActive = runtimeInfo.detected ? runtimeInfo.browseActive : patchEnabled
  // 仅当配置文件与运行时状态真实不一致时才提示需要重启：
  // 1. 旧版下已写入补丁（patchEnabled）但运行时仍未切到 browse；
  // 2. 旧版下已移除补丁（!patchEnabled）且当前运行时是由补丁禁用 auto 换上的 browse（autoDisabledInRuntime）；
  // 3. 新版下已清理旧补丁（!hasAnyPatchEntry）但当前进程中 auto 仍处于禁用状态（autoDisabledInRuntime）。
  // 若 DSH 自身已解析为 browse（未禁用 auto），则无需补丁也无需重启，restartRequired 为 false。
  const restartRequired = runtimeInfo.detected
    ? legacyPatchUnsupported
      ? !hasAnyPatchEntry && Boolean(runtimeInfo.autoDisabledInRuntime)
      : (patchEnabled && !runtimeInfo.browseActive) ||
        (!patchEnabled && runtimeInfo.browseActive && Boolean(runtimeInfo.autoDisabledInRuntime))
    : false

  // 当核心绑定在本地回环（如默认 proxy 模式）且既未在配置中开启 browse、运行时也未激活 browse 时，展示醒目提醒；
  // 若已命中新版旧补丁冲突（legacyPatchConflict），由前端优先展示高优清理横幅，避免双重告警叠加。
  const needsWarning = !legacyPatchConflict && isLoopback && !patchEnabled && !runtimeActive

  return {
    patchEnabled,
    patchPartial,
    runtimeActive,
    restartRequired,
    needsWarning,
    legacyPatchUnsupported,
    legacyPatchConflict,
    patchFilePath,
    yamlSnippet: legacyPatchUnsupported ? '' : DIRECTORY_PICKER_YAML_SNIPPET,
  }
}

/**
 * 在目标 `cordis.patch.yml` 中一键开启网页目录选择器（幂等去重）
 */
export function enableDirectoryPickerBrowse(customPatchPath?: string): DirectoryPickerStatus & { changed: boolean } {
  const patchFilePath = resolveDirectoryPickerPatchPath(customPatchPath)
  let rawContent = ''
  try {
    if (existsSync(patchFilePath)) {
      rawContent = readFileSync(patchFilePath, 'utf8')
    }
  } catch {}

  const runtimeInfo = inspectRuntimeDirectoryPicker()
  if (runtimeInfo.detected && runtimeInfo.alwaysRegisteredFactory) {
    const err = new Error(
      '当前 DSH（≥ 0.2.3-alpha.3）已改为常驻 Factory 目录选择器架构，禁用 directory-picker 的旧补丁会导致创建工作区入口消失，已阻止写入。请改用 DSH 自身的 --trusted-host / connection.trustedHosts（支持局域网 IP、Tailscale IP 或域名）或切换为 direct 模式。'
    ) as Error & { code?: string }
    err.code = 'LEGACY_PATCH_UNSUPPORTED'
    throw err
  }

  const patchInfo = inspectDirectoryPickerPatchContent(rawContent)
  const skipUiBrowse = Boolean(runtimeInfo.detected && runtimeInfo.uiBrowseActive && !patchInfo.uiBrowseInserted)

  const { content, changed } = applyDirectoryPickerBrowsePatch(rawContent, { skipUiBrowse })
  if (changed || !existsSync(patchFilePath)) {
    atomicWritePatchFile(patchFilePath, content)
  }

  return {
    ...getDirectoryPickerStatus(patchFilePath),
    changed,
  }
}

/**
 * 从目标 `cordis.patch.yml` 中移除网页目录选择器配置（恢复 PC 原生目录选择器）
 */
export function disableDirectoryPickerBrowse(customPatchPath?: string): DirectoryPickerStatus & { changed: boolean } {
  const patchFilePath = resolveDirectoryPickerPatchPath(customPatchPath)
  if (!existsSync(patchFilePath)) {
    return {
      ...getDirectoryPickerStatus(patchFilePath),
      changed: false,
    }
  }

  const rawContent = readFileSync(patchFilePath, 'utf8')
  const { content, changed } = removeDirectoryPickerBrowsePatch(rawContent)
  if (changed) {
    atomicWritePatchFile(patchFilePath, content)
  }

  return {
    ...getDirectoryPickerStatus(patchFilePath),
    changed,
  }
}

