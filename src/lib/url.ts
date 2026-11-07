/**
 * URL 展示辅助（P0-1）。
 * 行内只显示 host：判断「要不要打开」看的是站点，而不是完整路径；
 * 完整 URL 由悬停卡（BookmarkRow 的 bm-hover-card）承担，不丢信息。
 */

/**
 * 是否允许写入书签的 URL。
 * Chrome 允许保存任意 scheme，但把 javascript:/data: 等写入书签会让后续点击
 * 变成不可控跳转；这里只放行常见可导航协议（http/https + 明确的浏览器内协议）。
 */
const ALLOWED_PROTOCOLS = new Set([
  'http:',
  'https:',
  'ftp:',
  'file:',
  'chrome:',
  'edge:',
  'about:',
  'view-source:',
])

export function isAllowedBookmarkUrl(raw: string): boolean {
  const s = (raw ?? '').trim()
  if (!s) return false
  try {
    const u = new URL(s)
    return ALLOWED_PROTOCOLS.has(u.protocol)
  } catch {
    return false
  }
}

/** 去 www. 前缀的 host；无法解析时退回原串（截断由 CSS 负责） */
export function hostOf(raw: string): string {
  const s = (raw || '').trim()
  if (!s) return ''
  try {
    const u = new URL(s)
    const host = u.hostname.replace(/^www\./i, '')
    // chrome:// / file:// 等无 hostname 的协议：退回协议名，避免空行
    return host || u.protocol.replace(/:$/, '')
  } catch {
    return s
      .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
      .replace(/^www\./i, '')
      .split(/[/?#\s]/)[0] || s
  }
}
