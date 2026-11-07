/**
 * 探测目标策略（连通性检测前置校验）。
 * 扩展只声明 optional_host_permissions，运行时按用户操作对具体域名申请权限；
 * 同时拦截内网/本机地址，避免扩展被用来探测用户本地网络。
 * 纯函数：不访问 chrome.permissions / fetch，便于单测。
 */

/** 是否为可探测的 http(s) 绝对地址 */
export function isProbeableUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * 是否为内网 / 本机 / 链路本地地址（默认不探测）。
 * 覆盖：localhost、127/8、::1、10/8、172.16/12、192.168/16、169.254/16、
 * 0.0.0.0、以及常见的 docker/私有网段变体主机名。
 */
export function isPrivateHost(raw: string): boolean {
  let host: string
  try {
    host = new URL(raw).hostname.toLowerCase()
  } catch {
    return true // 解析失败视为不可探测
  }
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]' || host === '0.0.0.0') return true
  if (/^(127\.|10\.|169\.254\.|192\.168\.|0\.0\.0\.0)/.test(host)) return true
  if (/^172\.(1[6-9]|2[0-9]|3[01])\./.test(host)) return true
  // IPv6 私有/链路本地（URL.hostname 会保留方括号）
  if (/^\[?(fe80|fc00|fd00)::/.test(host)) return true
  return false
}

/**
 * 从 URL 得到 host permission 的匹配模式（仅 scheme + host，不含路径）。
 * chrome.permissions.request({ origins: [pattern] }) 使用。
 */
export function originPatternOf(raw: string): string | null {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return `${u.protocol}//${u.hostname}/*`
  } catch {
    return null
  }
}

export type ProbeBlockReason = 'invalid' | 'private' | 'no-permission'

/** 探测前置判定结果：ok=true 可继续；否则给出原因 */
export type ProbeGate =
  | { ok: true; pattern: string }
  | { ok: false; reason: ProbeBlockReason }

/**
 * 探测门禁（纯判定，不发起权限申请）：URL 合法 → 非内网 → 已获得对应 host 权限。
 * 权限申请需用户手势，由 store/UI 层在 requestPermissions 中完成。
 */
export function gateProbe(raw: string, hasPermission: (pattern: string) => boolean): ProbeGate {
  if (!isProbeableUrl(raw)) return { ok: false, reason: 'invalid' }
  if (isPrivateHost(raw)) return { ok: false, reason: 'private' }
  const pattern = originPatternOf(raw)
  if (!pattern) return { ok: false, reason: 'invalid' }
  if (!hasPermission(pattern)) return { ok: false, reason: 'no-permission' }
  return { ok: true, pattern }
}
