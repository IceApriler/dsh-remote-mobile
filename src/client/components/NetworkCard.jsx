import React from 'react';
import { resolveAccessPort } from '../utils/access.js';
import { t } from '../i18n.js';

/**
 * 卡片 1: 网络接入地址与免密直连管理 (支持中英文国际化与高危醒目警示)
 */
export function NetworkCard({ status, toggleTailscale, toggleLan, changeLanInterface, retryGateway, isRetryingGateway, copyText, lang }) {
  const tsHost = status.tailscaleIp || '100.x.y.z';
  const lanHost = status.lanIp || '127.0.0.1';
  const port = resolveAccessPort(status);
  const portReady = port !== null;
  const tailscaleAddress = portReady ? `http://${tsHost}:${port}` : null;
  const lanAddress = portReady ? `http://${lanHost}:${port}` : null;
  const lanCandidates = Array.isArray(status.networkIps)
    ? status.networkIps.filter((item) => item && item.isLan)
    : [];
  const preferredLanInterface = status.preferredLanInterface || '';
  const hasPreferredMatch = preferredLanInterface
    ? lanCandidates.some((item) => item.name === preferredLanInterface)
    : true;
  const showLanSelector = lanCandidates.length > 1 || Boolean(preferredLanInterface);

  return (
    <div
      style={{
        background: 'var(--dsw-alias-bg-layer-3, rgba(128,128,128,0.06))',
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.15))',
        borderRadius: '12px',
        padding: '14px 14px',
      }}
    >
      <div
        style={{
          fontSize: '15px',
          fontWeight: '600',
          color: 'var(--dsw-alias-label-primary, inherit)',
          marginBottom: '4px',
        }}
      >
        {t('netCardTitle', lang)}
      </div>
      <div
        style={{
          fontSize: '12px',
          color: 'var(--dsw-alias-label-tertiary, #888)',
          marginBottom: '16px',
        }}
      >
        {t('netCardDesc', lang)}
      </div>

      {/* 安全接入代理未就绪或启动失败提示横幅（区分启动重试中 / EADDRNOTAVAIL / EADDRINUSE） */}
      {status?.proxy?.mode === 'proxy' && status.proxy.running === false ? (() => {
        const isStartingOnly = Boolean(status.proxy.retrying) && !status.proxy.error;
        const isAddrNotAvail =
          status.proxy.errorCode === 'EADDRNOTAVAIL' ||
          String(status.proxy.error || '').includes('EADDRNOTAVAIL');
        const tipText = isAddrNotAvail
          ? (lang === 'en'
              ? 'Tip: The configured listen address is not currently assigned to this host (e.g. Tailscale/virtual NIC is still initializing). Auto-recovery is running in the background; we recommend setting listen address to 0.0.0.0 and restricting access via firewall.'
              : '排查建议：当前监听地址尚未分配到本机网卡（可能是 Tailscale / 虚拟网卡休眠唤醒尚未就绪），后台会自动检测并恢复；建议将监听地址改回 0.0.0.0 并通过防火墙限制来源。')
          : (lang === 'en'
              ? 'Tip: Check whether the secure proxy port (default 3081) is in use or inspect background logs.'
              : '排查建议：请检查安全接入代理端口（默认 3081）是否被其他进程占用，或检查后台终端日志。');
        return (
          <div
            style={{
              background: isStartingOnly ? 'rgba(59, 130, 246, 0.12)' : 'rgba(239, 68, 68, 0.12)',
              border: isStartingOnly ? '1px solid rgba(59, 130, 246, 0.35)' : '1px solid rgba(239, 68, 68, 0.35)',
              borderRadius: '8px',
              padding: '10px 12px',
              marginBottom: '16px',
              fontSize: '12px',
              color: isStartingOnly
                ? 'var(--dsw-alias-brand-primary, #3b82f6)'
                : 'var(--dsw-alias-label-error, #ef4444)',
              lineHeight: '1.5',
              textAlign: 'left',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <strong>
                {isStartingOnly
                  ? (lang === 'en' ? '⏳ Secure Proxy Starting...' : '⏳ 安全接入代理正在启动...')
                  : `⚠️ ${lang === 'en' ? 'Secure Proxy Not Ready' : '安全接入代理未就绪'}`}
              </strong>
              {!isStartingOnly && typeof retryGateway === 'function' ? (
                <button
                  type="button"
                  disabled={Boolean(isRetryingGateway)}
                  onClick={retryGateway}
                  style={{
                    padding: '3px 10px',
                    borderRadius: '6px',
                    border: '1px solid currentColor',
                    background: 'transparent',
                    color: 'inherit',
                    fontSize: '11px',
                    fontWeight: '600',
                    cursor: isRetryingGateway ? 'not-allowed' : 'pointer',
                    opacity: isRetryingGateway ? 0.6 : 1,
                  }}
                >
                  {isRetryingGateway
                    ? (lang === 'en' ? 'Retrying...' : '重试中...')
                    : (lang === 'en' ? '🔄 Retry Now' : '🔄 立即重试')}
                </button>
              ) : null}
            </div>
            <div style={{ marginTop: '4px' }}>
              {isStartingOnly
                ? (lang === 'en'
                    ? 'Waiting for the listen address to become ready and binding the secure proxy...'
                    : '正在等待监听地址就绪并自动重试绑定安全接入代理，请稍候...')
                : status.proxy.error
                  ? `${lang === 'en' ? 'Failure reason: ' : '启动失败：'}${status.proxy.error}`
                  : (lang === 'en' ? 'Secure proxy is initializing or failed to bind port. External devices cannot connect currently.' : '安全接入代理正在启动或端口绑定失败，外部手机设备当前暂时无法连接。')}
            </div>
            {!isStartingOnly ? (
              <div style={{ marginTop: '4px', fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, #888)' }}>
                {tipText}
              </div>
            ) : null}
          </div>
        );
      })() : null}

      {/* 网络条目 1: Tailscale 虚拟私网 */}
      <div
        style={{
          paddingBottom: '16px',
          borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.12))',
          marginBottom: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        {/* 顶部 Header：标题区 + 开关区（自适应 flexWrap） */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px 12px',
          }}
        >
          {/* 标题与状态徽标 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '16px', flexShrink: 0 }}>🔒</span>
            <span style={{ fontSize: '14px', fontWeight: '700', color: 'var(--dsw-alias-label-primary, inherit)' }}>
              {t('tailscaleSectionTitle', lang)}
            </span>
            {status.tailscaleIp ? (
              <span
                style={{
                  fontSize: '11px',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  background: 'rgba(16,185,129,0.15)',
                  color: '#10b981',
                  fontWeight: '600',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {lang === 'en' ? 'Connected' : '已连接'}
              </span>
            ) : (
              <span
                style={{
                  fontSize: '11px',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  background: 'rgba(239,68,68,0.15)',
                  color: '#ef4444',
                  fontWeight: '600',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {lang === 'en' ? 'Not Connected' : '未连接'}
              </span>
            )}
          </div>

          {/* 右侧：Tailscale 免密开关（宽屏浮动在右，移动窄屏自适应换行靠右） */}
          {status.tailscaleIp ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0, marginLeft: 'auto' }}>
              <span
                style={{
                  fontSize: '12px',
                  color: status.allowTailscale
                    ? 'var(--dsw-alias-brand-primary, #3b82f6)'
                    : 'var(--dsw-alias-label-secondary, #888)',
                  fontWeight: '600',
                  whiteSpace: 'nowrap',
                }}
              >
                {status.allowTailscale ? t('directBypassOn', lang) : t('directBypassOff', lang)}
              </span>
              <label
                style={{
                  position: 'relative',
                  display: 'inline-block',
                  width: '44px',
                  height: '24px',
                  cursor: 'pointer',
                  userSelect: 'none',
                  flexShrink: 0,
                }}
              >
                <input
                  type="checkbox"
                  checked={!!status.allowTailscale}
                  onChange={toggleTailscale}
                  style={{ opacity: 0, width: 0, height: 0, margin: 0 }}
                />
                <span
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundColor: status.allowTailscale
                      ? 'var(--dsw-alias-brand-primary, #3b82f6)'
                      : 'var(--dsw-alias-border-l2, rgba(128,128,128,0.3))',
                    transition: 'background-color 0.25s ease',
                    borderRadius: '24px',
                  }}
                />
                <span
                  style={{
                    position: 'absolute',
                    top: '3px',
                    left: '3px',
                    width: '18px',
                    height: '18px',
                    backgroundColor: '#ffffff',
                    borderRadius: '50%',
                    boxShadow: '0 2px 4px rgba(0, 0, 0, 0.25)',
                    transform: status.allowTailscale ? 'translateX(20px)' : 'translateX(0px)',
                    transition: 'transform 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                  }}
                />
              </label>
            </div>
          ) : null}
        </div>

        {/* 访问链接胶囊栏 */}
        {status.tailscaleIp ? (
          <div
            style={{
              fontSize: '13px',
              fontFamily: 'monospace',
              color: portReady
                ? 'var(--dsw-alias-brand-primary, #3b82f6)'
                : 'var(--dsw-alias-label-error, #ef4444)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '6px 10px',
              background: 'var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.08))',
              border: '1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.15))',
              borderRadius: '8px',
            }}
          >
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                flex: 1,
                minWidth: 0,
              }}
            >
              {tailscaleAddress || t('proxyNotReady', lang)}
            </span>
            <button
              type="button"
              disabled={!portReady}
              onClick={() => tailscaleAddress && copyText(tailscaleAddress, t('copiedTip', lang))}
              style={{
                padding: '3px 10px',
                background: 'var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.08))',
                border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25))',
                borderRadius: '4px',
                fontSize: '11px',
                cursor: portReady ? 'pointer' : 'not-allowed',
                color: 'var(--dsw-alias-label-secondary, inherit)',
                opacity: portReady ? 1 : 0.4,
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {t('copyUrlBtn', lang)}
            </button>
          </div>
        ) : (
          <div
            style={{
              fontSize: '12px',
              color: 'var(--dsw-alias-label-tertiary, #888)',
              lineHeight: '1.4',
            }}
          >
            {t('tailscaleGuide', lang)}
          </div>
        )}

        {status.tailscaleIp ? (
          <div
            style={{
              fontSize: '12px',
              color: 'var(--dsw-alias-label-tertiary, #888)',
              lineHeight: '1.4',
            }}
          >
            {t('tailscaleBypassDesc', lang)}
          </div>
        ) : null}
      </div>

      {/* 网络条目 2: 局域网 Wi-Fi */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {/* 顶部 Header：标题区 + 开关区（自适应 flexWrap） */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px 12px',
          }}
        >
          {/* 标题与状态徽标 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '16px', flexShrink: 0 }}>🏠</span>
            <span style={{ fontSize: '14px', fontWeight: '700', color: 'var(--dsw-alias-label-primary, inherit)' }}>
              {t('lanSectionTitle', lang)}
            </span>
            <span
              style={{
                fontSize: '11px',
                padding: '2px 6px',
                borderRadius: '4px',
                background: 'rgba(16,185,129,0.15)',
                color: '#10b981',
                fontWeight: '600',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {lang === 'en' ? 'Ready' : '已就绪'}
            </span>
          </div>

          {/* 右侧：局域网免密开关（宽屏浮动在右，移动窄屏自适应换行靠右） */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0, marginLeft: 'auto' }}>
            <span
              style={{
                fontSize: '12px',
                color: status.allowLan ? '#ef4444' : 'var(--dsw-alias-label-secondary, #888)',
                fontWeight: status.allowLan ? '700' : '500',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                whiteSpace: 'nowrap',
              }}
            >
              {status.allowLan
                ? lang === 'en'
                  ? '🚨 LAN Bypass (High Risk)'
                  : '🚨 局域网免密（高危）'
                : t('directBypassOff', lang)}
            </span>
            <label
              style={{
                position: 'relative',
                display: 'inline-block',
                width: '44px',
                height: '24px',
                cursor: 'pointer',
                userSelect: 'none',
                flexShrink: 0,
              }}
            >
              <input
                type="checkbox"
                checked={!!status.allowLan}
                onChange={toggleLan}
                style={{ opacity: 0, width: 0, height: 0, margin: 0 }}
              />
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  backgroundColor: status.allowLan
                    ? '#ef4444'
                    : 'var(--dsw-alias-border-l2, rgba(128,128,128,0.3))',
                  boxShadow: status.allowLan ? '0 0 10px rgba(239, 68, 68, 0.45)' : 'none',
                  transition: 'all 0.25s ease',
                  borderRadius: '24px',
                }}
              />
              <span
                style={{
                  position: 'absolute',
                  top: '3px',
                  left: '3px',
                  width: '18px',
                  height: '18px',
                  backgroundColor: '#ffffff',
                  borderRadius: '50%',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.25)',
                  transform: status.allowLan ? 'translateX(20px)' : 'translateX(0px)',
                  transition: 'transform 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                }}
              />
            </label>
          </div>
        </div>

        {/* 访问链接胶囊栏 */}
        <div
          style={{
            fontSize: '13px',
            fontFamily: 'monospace',
            color: portReady
              ? 'var(--dsw-alias-brand-primary, #3b82f6)'
              : 'var(--dsw-alias-label-error, #ef4444)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '6px 10px',
            background: 'var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.08))',
            border: '1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.15))',
            borderRadius: '8px',
          }}
        >
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flex: 1,
              minWidth: 0,
            }}
          >
            {lanAddress || t('proxyNotReady', lang)}
          </span>
          <button
            type="button"
            disabled={!portReady}
            onClick={() => lanAddress && copyText(lanAddress, t('copiedTip', lang))}
            style={{
              padding: '3px 10px',
              background: 'var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.08))',
              border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25))',
              borderRadius: '4px',
              fontSize: '11px',
              cursor: portReady ? 'pointer' : 'not-allowed',
              color: 'var(--dsw-alias-label-secondary, inherit)',
              opacity: portReady ? 1 : 0.4,
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {t('copyUrlBtn', lang)}
          </button>
        </div>

        {/* 多局域网网卡切换器（当检测到多张局域网网卡或用户已指定首选网卡时显示） */}
        {showLanSelector && typeof changeLanInterface === 'function' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <span
                style={{
                  fontSize: '12px',
                  color: 'var(--dsw-alias-label-secondary, #888)',
                  whiteSpace: 'nowrap',
                }}
              >
                {`${t('lanInterfaceLabel', lang)}:`}
              </span>
              <select
                value={preferredLanInterface}
                onChange={(e) => changeLanInterface(e.target.value)}
                aria-label={t('lanInterfaceLabel', lang)}
                style={{
                  flex: 1,
                  minWidth: '180px',
                  padding: '5px 8px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  background: 'var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.08))',
                  color: 'var(--dsw-alias-label-primary, inherit)',
                  border: '1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.25))',
                  cursor: 'pointer',
                  outline: 'none',
                }}
              >
                <option value="">{t('lanInterfaceAuto', lang)}</option>
                {preferredLanInterface && !hasPreferredMatch ? (
                  <option value={preferredLanInterface}>{preferredLanInterface}</option>
                ) : null}
                {lanCandidates.map((item) => {
                  const tag = item.isVirtual ? ` [${t('lanInterfaceVirtualTag', lang)}]` : '';
                  return (
                    <option key={`${item.name}-${item.ip}`} value={item.name}>
                      {`${item.name} (${item.ip})${tag}`}
                    </option>
                  );
                })}
              </select>
            </div>
            {preferredLanInterface && !hasPreferredMatch ? (
              <div
                style={{
                  fontSize: '11px',
                  color: '#f59e0b',
                  lineHeight: '1.4',
                }}
              >
                {t('lanInterfaceMissingTip', lang, { name: preferredLanInterface })}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 🚨 局域网免密高危醒目警示横幅 */}
        <div
          style={{
            marginTop: '4px',
            padding: '10px 14px',
            borderRadius: '8px',
            background: status.allowLan ? 'rgba(239, 68, 68, 0.12)' : 'rgba(245, 158, 11, 0.08)',
            border: status.allowLan
              ? '1px solid rgba(239, 68, 68, 0.4)'
              : '1px solid rgba(245, 158, 11, 0.25)',
            borderLeft: status.allowLan ? '4px solid #ef4444' : '4px solid #f59e0b',
            boxShadow: status.allowLan ? '0 2px 8px rgba(239, 68, 68, 0.15)' : 'none',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              fontWeight: '700',
              color: status.allowLan ? '#ef4444' : '#f59e0b',
              marginBottom: '4px',
            }}
          >
            <span>{status.allowLan ? '🚨' : '⚠️'}</span>
            <span>{t('lanBypassWarningTitle', lang)}</span>
          </div>
          <div
            style={{
              fontSize: '12px',
              lineHeight: '1.55',
              color: status.allowLan
                ? 'var(--dsw-alias-label-primary, #fca5a5)'
                : 'var(--dsw-alias-label-secondary, #cbd5e1)',
            }}
          >
            {t('lanBypassDesc', lang)}
          </div>
        </div>
      </div>
    </div>
  );
}
