import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isTailscaleIp,
  isLanIp,
  getClientIp,
  getLocalLanIp,
  getAllNetworkIps,
  selectBestLanIp,
  isLikelyVirtualInterface,
  isLikelyPhysicalInterface,
  setMockNetworkIps,
} from '../lib/auth/tailscale.js'

test('Tailscale IP 与网络判定测试', async (t) => {
  await t.test('Tailscale CGNAT 网段 (100.64.0.0/10) 判定', () => {
    assert.equal(isTailscaleIp('100.81.241.49'), true)
    assert.equal(isTailscaleIp('100.64.0.1'), true)
    assert.equal(isTailscaleIp('100.127.255.254'), true)

    // 非 Tailscale IP
    assert.equal(isTailscaleIp('100.63.255.255'), false)
    assert.equal(isTailscaleIp('100.128.0.1'), false)
    assert.equal(isTailscaleIp('192.168.1.100'), false)
    assert.equal(isTailscaleIp('10.10.1.13'), false)
    assert.equal(isTailscaleIp('127.0.0.1'), false)
  })

  await t.test('局域网私有 IP (RFC 1918 规范: 10.x / 172.16-31.x / 192.168.x) 判定', () => {
    assert.equal(isLanIp('10.10.1.13'), true)
    assert.equal(isLanIp('10.0.0.1'), true)
    assert.equal(isLanIp('192.168.1.100'), true)
    assert.equal(isLanIp('172.16.0.5'), true)
    assert.equal(isLanIp('172.31.255.255'), true)

    // 非局域网 IP
    assert.equal(isLanIp('127.0.0.1'), false)
    assert.equal(isLanIp('100.81.241.49'), false)
    assert.equal(isLanIp('8.8.8.8'), false)
    assert.equal(isLanIp('172.32.0.1'), false)
  })

  await t.test('客户端真实 IP 提取（基于 Socket，忽略不可信伪造头并规范 IPv6-mapped）', () => {
    const mockReq1 = { socket: { remoteAddress: '100.81.241.50' }, headers: {} }
    assert.equal(getClientIp(mockReq1), '100.81.241.50')

    // 拒绝 X-Forwarded-For 伪造，始终取真实连接地址
    const mockReq2 = {
      socket: { remoteAddress: '127.0.0.1' },
      headers: { 'x-forwarded-for': '100.81.241.52, 127.0.0.1' },
    }
    assert.equal(getClientIp(mockReq2), '127.0.0.1')

    const mockReq3 = {
      socket: { remoteAddress: '::ffff:127.0.0.1' },
      headers: {},
    }
    assert.equal(getClientIp(mockReq3), '127.0.0.1')
  })

  await t.test('跨平台局域网网卡打分：Windows Hyper-V / ICS 虚拟网卡排在物理网卡之后', () => {
    // 复现 issue #15 真实 Windows 11 网卡枚举顺序
    const winInterfaces = {
      'vEthernet (Default Switch)': [{ family: 'IPv4', internal: false, address: '172.20.96.1' }],
      '本地连接* 2': [{ family: 'IPv4', internal: false, address: '192.168.137.1' }],
      '以太网': [{ family: 'IPv4', internal: false, address: '192.168.1.6' }],
    }
    assert.equal(isLikelyVirtualInterface('vEthernet (Default Switch)'), true)
    assert.equal(isLikelyVirtualInterface('本地连接* 2'), true)
    assert.equal(isLikelyPhysicalInterface('以太网'), true)
    assert.equal(selectBestLanIp(winInterfaces), '192.168.1.6')

    // Windows 英文带编号网卡 + WSL 虚拟网卡
    const winEnInterfaces = {
      'vEthernet (WSL (Hyper-V firewall))': [{ family: 'IPv4', internal: false, address: '172.28.112.1' }],
      'Wi-Fi 2': [{ family: 'IPv4', internal: false, address: '192.168.50.88' }],
    }
    assert.equal(selectBestLanIp(winEnInterfaces), '192.168.50.88')
  })

  await t.test('跨平台局域网网卡打分：Linux systemd 命名与 macOS 多网卡场景', () => {
    const linuxInterfaces = {
      docker0: [{ family: 'IPv4', internal: false, address: '172.17.0.1' }],
      'br-9a8b7c6d': [{ family: 'IPv4', internal: false, address: '172.18.0.1' }],
      virbr0: [{ family: 'IPv4', internal: false, address: '192.168.122.1' }],
      enp3s0: [{ family: 'IPv4', internal: false, address: '10.0.1.25' }],
    }
    assert.equal(selectBestLanIp(linuxInterfaces), '10.0.1.25')

    const macInterfaces = {
      bridge100: [{ family: 'IPv4', internal: false, address: '192.168.64.1' }],
      utun4: [{ family: 'IPv4', internal: false, address: '100.81.241.49' }],
      en0: [{ family: 'IPv4', internal: false, address: '192.168.3.18' }],
    }
    assert.equal(selectBestLanIp(macInterfaces), '192.168.3.18')
  })

  await t.test('仅存在虚拟网卡时仍可兜底返回，且支持首选网卡覆盖与断连自动回退', () => {
    const onlyVirtual = {
      'vEthernet (Default Switch)': [{ family: 'IPv4', internal: false, address: '172.20.96.1' }],
    }
    assert.equal(selectBestLanIp(onlyVirtual), '172.20.96.1')

    const multiPhysical = {
      'vEthernet (Default Switch)': [{ family: 'IPv4', internal: false, address: '172.20.96.1' }],
      '以太网': [{ family: 'IPv4', internal: false, address: '192.168.1.6' }],
      'WLAN': [{ family: 'IPv4', internal: false, address: '192.168.1.28' }],
    }
    // 显式指定首选网卡
    assert.equal(selectBestLanIp(multiPhysical, 'WLAN'), '192.168.1.28')
    // 显式指定的网卡已断开时，自动回退到打分最高物理网卡
    assert.equal(selectBestLanIp(multiPhysical, '已拔出的网卡'), '192.168.1.6')
  })

  await t.test('getLocalLanIp 与 getAllNetworkIps 遵循排序规则与首选网卡覆盖', () => {
    try {
      setMockNetworkIps([
        { name: 'vEthernet (Default Switch)', ip: '172.20.96.1', isTailscale: false, isLan: true },
        { name: '本地连接* 2', ip: '192.168.137.1', isTailscale: false, isLan: true },
        { name: '以太网', ip: '192.168.1.6', isTailscale: false, isLan: true },
        { name: 'utun3', ip: '100.81.241.49', isTailscale: true, isLan: false },
      ])

      assert.equal(getLocalLanIp(), '192.168.1.6')
      assert.equal(getLocalLanIp('本地连接* 2'), '192.168.137.1')

      const ranked = getAllNetworkIps()
      assert.equal(ranked[0].name, '以太网')
      assert.equal(ranked[0].isVirtual, false)
      assert.equal(ranked.find((i) => i.name === 'vEthernet (Default Switch)')?.isVirtual, true)
    } finally {
      setMockNetworkIps(null)
    }
  })
})
