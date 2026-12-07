import { execSync } from 'node:child_process'
import { networkInterfaces } from 'node:os'

/**
 * 判断 IP 是否为 Tailscale 官方虚拟私网 IP (CGNAT 网段 100.64.0.0/10)
 * 范围: 100.64.0.0 ~ 100.127.255.255
 */
export function isTailscaleIp(rawIp?: string): boolean {
  if (!rawIp) return false
  // 规范化 IPv4 (处理 ::ffff:100.x.y.z 格式)
  const ip = rawIp.replace(/^::ffff:/, '').trim()
  if (!ip.startsWith('100.')) return false
  const parts = ip.split('.')
  if (parts.length !== 4) return false
  const second = parseInt(parts[1], 10)
  return second >= 64 && second <= 127
}

/**
 * 判断 IP 是否为局域网私有 IP (RFC 1918 规范: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16)
 */
export function isLanIp(rawIp?: string): boolean {
  if (!rawIp) return false
  const ip = rawIp.replace(/^::ffff:/, '').trim()
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost' || isTailscaleIp(ip)) return false

  const parts = ip.split('.').map((p) => parseInt(p, 10))
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) return false

  const [a, b] = parts
  // 10.0.0.0/8
  if (a === 10) return true
  // 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) return true
  // 192.168.0.0/16
  if (a === 192 && b === 168) return true

  return false
}

/**
 * 获取底层物理连接的真实 Socket IP（严格基于底座物理连接，绝不受任何请求头篡改，仅去除 IPv6 映射前缀）
 * 专用于底座与网关内部的物理信任边界判定（如 isLoopbackSocket）
 */
export function getPhysicalSocketIp(req: { socket?: { remoteAddress?: string } }): string {
  const raw = req?.socket?.remoteAddress
  return raw ? raw.replace(/^::ffff:/, '').trim() : '127.0.0.1'
}

/**
 * 判断 IP / 主机名是否为本机回环地址
 * 仅接受 127.0.0.1、::1 与 localhost，避免把 127.0.0.0/8 的其他地址误当成本机操作者。
 */
export function isLoopbackIp(rawIp?: string): boolean {
  if (!rawIp) return false
  const ip = rawIp.replace(/^::ffff:/, '').trim().toLowerCase()
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost'
}

/**
 * 提取请求的物理 Socket 来源 IP（兼容历史接口，保持物理连接语义）
 */
export function getClientIp(req: { socket?: { remoteAddress?: string; __dsh_real_remote_address__?: string }; headers?: Record<string, string | string[] | undefined> }): string {
  const realAddress = req.socket?.__dsh_real_remote_address__ || req.socket?.remoteAddress
  return realAddress?.replace(/^::ffff:/, '').trim() || '127.0.0.1'
}



/**
 * 获取当前本机的 Tailscale IP
 */
export function getLocalTailscaleIp(): string | null {
  // 1. 尝试通过 CLI 快速获取
  try {
    const out = execSync('tailscale ip -4', { encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (out && isTailscaleIp(out)) {
      return out
    }
  } catch {
    // CLI 不可用或未在 PATH 中，回退到网卡扫描
  }

  // 2. 扫描系统网卡
  try {
    const interfaces = networkInterfaces()
    for (const name of Object.keys(interfaces)) {
      for (const info of interfaces[name] || []) {
        if (info.family === 'IPv4' && !info.internal && isTailscaleIp(info.address)) {
          return info.address
        }
      }
    }
  } catch {}

  return null
}

export interface NetworkIpItem {
  name: string
  ip: string
  isTailscale: boolean
  isLan: boolean
  isVirtual: boolean
}

export interface NetworkInterfaceLike {
  family: string | number
  internal: boolean
  address: string
}

/**
 * 常见虚拟网卡 / 隧道 / 热点 / 蓝牙网卡名称特征（大小写不敏感）
 */
const VIRTUAL_INTERFACE_PATTERNS: RegExp[] = [
  /vethernet/i,
  /hyper-v/i,
  /default switch/i,
  /\bwsl\b/i,
  /docker/i,
  /^br-/i,
  /^veth/i,
  /^virbr/i,
  /^podman/i,
  /^cni/i,
  /^flannel/i,
  /^calico/i,
  /vmware/i,
  /^vmnet/i,
  /vbox/i,
  /virtualbox/i,
  /virtual/i,
  /^tap\d*/i,
  /^tun\d*/i,
  /^utun\d*/i,
  /^wg\d*/i,
  /wireguard/i,
  /tailscale/i,
  /zerotier/i,
  /\bvpn\b/i,
  /clash/i,
  /mihomo/i,
  /sing-box/i,
  /\bmeta\b/i,
  /shadowrocket/i,
  /本地连接\*/,
  /local area connection\*/i,
  /bluetooth/i,
  /蓝牙/,
  /loopback/i,
  /isatap/i,
  /teredo/i,
  /npcap/i,
  /^awdl\d*/i,
  /^llw\d*/i,
  /^bridge\d*/i,
]

/**
 * 常见物理网卡名称特征（覆盖 Windows 中英文、macOS、Linux 传统与 systemd 命名）
 */
const PHYSICAL_INTERFACE_PATTERNS: RegExp[] = [
  /^(以太网|ethernet|wlan|wi-fi|wifi)(\s+\d+|\d+)?$/i,
  /^(en[opsx][a-z0-9]+|wl[opsx][a-z0-9]+|eth\d+|wlan\d+)$/i,
  /^en\d+$/i,
]

/**
 * 常见主物理网卡名（同分时作为微调加分项）
 */
const PRIMARY_PHYSICAL_PATTERN = /^(以太网|ethernet|wlan|wi-fi|wifi|en0|eth0|wlan0)$/i

/**
 * 判断网卡名是否疑似虚拟网卡 / 隧道 / 热点网卡
 */
export function isLikelyVirtualInterface(name: string): boolean {
  const normalized = (name || '').trim()
  if (!normalized) return false
  return VIRTUAL_INTERFACE_PATTERNS.some((re) => re.test(normalized))
}

/**
 * 判断网卡名是否疑似物理网卡（Wi-Fi / 有线以太网）
 */
export function isLikelyPhysicalInterface(name: string): boolean {
  const normalized = (name || '').trim()
  if (!normalized || isLikelyVirtualInterface(normalized)) return false
  return PHYSICAL_INTERFACE_PATTERNS.some((re) => re.test(normalized))
}

/**
 * 为局域网候选网卡打分（分数越高越优先推荐给手机扫码/直连）
 */
export function scoreLanInterface(name: string, ip: string): number {
  const normalizedName = (name || '').trim()
  const normalizedIp = (ip || '').replace(/^::ffff:/, '').trim()
  let score = isLanIp(normalizedIp) ? 100 : 0

  if (isLikelyVirtualInterface(normalizedName)) {
    score -= 60
  } else if (isLikelyPhysicalInterface(normalizedName)) {
    score += 30
    if (PRIMARY_PHYSICAL_PATTERN.test(normalizedName)) {
      score += 5
    }
  }

  // 网段与网关后缀启发式微调（不硬过滤，保证纯虚拟/企业网环境仍可兜底）
  if (normalizedIp.startsWith('192.168.137.')) {
    // Windows ICS / 移动热点默认保留段
    score -= 25
  } else if (normalizedIp.startsWith('192.168.')) {
    score += 6
  } else if (normalizedIp.startsWith('10.')) {
    score += 4
  }

  // 宿主机虚拟网桥/交换机网关地址常以 .1 结尾（如 172.20.96.1、172.17.0.1、192.168.137.1）
  if (normalizedIp.endsWith('.1')) {
    score -= 8
  }

  return score
}

/**
 * 对局域网候选网卡进行稳定排序（可选将用户显式指定的首选网卡置顶）
 */
export function rankLanCandidates<T extends { name: string; ip: string }>(
  items: T[],
  preferredInterface?: string
): T[] {
  const preferred = (preferredInterface || '').trim()
  return items
    .map((item, index) => ({
      item,
      index,
      isPreferred: Boolean(preferred && item.name.trim() === preferred),
      score: scoreLanInterface(item.name, item.ip),
    }))
    .sort((a, b) => {
      if (a.isPreferred !== b.isPreferred) return a.isPreferred ? -1 : 1
      if (b.score !== a.score) return b.score - a.score
      return a.index - b.index
    })
    .map((entry) => entry.item)
}

/**
 * 从系统网卡映射中选择最合适的局域网 IPv4 地址（纯函数，便于多平台单测）
 */
export function selectBestLanIp(
  interfaces: Record<string, NetworkInterfaceLike[] | undefined>,
  preferredInterface?: string
): string | null {
  const candidates: { name: string; ip: string }[] = []
  for (const name of Object.keys(interfaces || {})) {
    for (const info of interfaces[name] || []) {
      const isIpv4 = info.family === 'IPv4' || info.family === 4
      if (isIpv4 && !info.internal && isLanIp(info.address)) {
        candidates.push({ name, ip: info.address })
      }
    }
  }
  if (candidates.length === 0) return null
  const ranked = rankLanCandidates(candidates, preferredInterface)
  return ranked[0].ip
}

/**
 * 获取当前本机局域网 IP（支持跨平台打分排序与可选首选网卡覆盖）
 */
export function getLocalLanIp(preferredInterface?: string): string | null {
  if (mockNetworkIps) {
    const lanItems = mockNetworkIps.filter((item) => item.isLan && isLanIp(item.ip))
    if (lanItems.length === 0) return null
    return rankLanCandidates(lanItems, preferredInterface)[0].ip
  }

  try {
    return selectBestLanIp(networkInterfaces() as Record<string, NetworkInterfaceLike[] | undefined>, preferredInterface)
  } catch {}
  return null
}

let cachedNetworkIps: NetworkIpItem[] | null = null
let cacheExpiresAt = 0
let mockNetworkIps: NetworkIpItem[] | null = null

/**
 * 设置模拟网络网卡 IP（仅供单测模拟切换 Wi-Fi / 新网卡场景）
 */
export function setMockNetworkIps(
  mockList: Array<{ name: string; ip: string; isTailscale: boolean; isLan: boolean; isVirtual?: boolean }> | null
): void {
  mockNetworkIps = mockList
    ? mockList.map((item) => ({
        name: item.name,
        ip: item.ip,
        isTailscale: item.isTailscale,
        isLan: item.isLan,
        isVirtual: item.isVirtual ?? isLikelyVirtualInterface(item.name),
      }))
    : null
  cachedNetworkIps = null
  cacheExpiresAt = 0
}

/**
 * 清除网络网卡 IP 缓存
 */
export function clearNetworkIpCache(): void {
  cachedNetworkIps = null
  cacheExpiresAt = 0
}

/**
 * 对完整网卡列表按推荐优先级排序（局域网网卡按打分降序，其余保持原序）
 */
function sortNetworkIpList(list: NetworkIpItem[], preferredInterface?: string): NetworkIpItem[] {
  const lanItems = rankLanCandidates(
    list.filter((item) => item.isLan),
    preferredInterface
  )
  const nonLanItems = list.filter((item) => !item.isLan)
  return [...lanItems, ...nonLanItems]
}

/**
 * 获取本机所有可用的网络 IP（带 2 秒短缓存，兼顾动态切换 Wi-Fi 响应与高频访问性能）
 */
export function getAllNetworkIps(preferredInterface?: string): NetworkIpItem[] {
  if (mockNetworkIps) {
    return sortNetworkIpList(mockNetworkIps, preferredInterface)
  }

  const now = Date.now()
  if (cachedNetworkIps && now < cacheExpiresAt) {
    return preferredInterface ? sortNetworkIpList(cachedNetworkIps, preferredInterface) : [...cachedNetworkIps]
  }

  const list: NetworkIpItem[] = []
  try {
    const interfaces = networkInterfaces()
    for (const name of Object.keys(interfaces)) {
      for (const info of interfaces[name] || []) {
        const isIpv4 = info.family === 'IPv4' || (info.family as unknown) === 4
        if (isIpv4 && !info.internal) {
          list.push({
            name,
            ip: info.address,
            isTailscale: isTailscaleIp(info.address),
            isLan: isLanIp(info.address),
            isVirtual: isLikelyVirtualInterface(name),
          })
        }
      }
    }
  } catch {}

  cachedNetworkIps = sortNetworkIpList(list)
  cacheExpiresAt = now + 2000
  return preferredInterface ? sortNetworkIpList(cachedNetworkIps, preferredInterface) : [...cachedNetworkIps]
}

