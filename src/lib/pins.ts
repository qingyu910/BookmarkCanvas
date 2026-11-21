/**
 * 固定书签纯逻辑（popup 快速取用区）。
 * pinned id 列表持久化到 chrome.storage.local（fb_pins），只存书签 id；
 * 顺序 = 固定先后（popup 展示顺序），树对账（sanitize）剔除已删除/非书签 id。
 * 本模块仅含纯函数，外部依赖（storage、Date）由调用方注入，可直接单测。
 */

import type { BookmarkTree } from './tree'

/**
 * 归一存储值：仅保留非空字符串 id、去重、保序。
 * 运行时形状不可信（storage 可能被旧版本/其他来源写入），一律走此入口。
 * 兼容旧版落盘损坏：chrome.storage 曾把 Proxy 数组写成无 length 的数字键对象
 * （{0:'id',1:'id'}），按数字键顺序还原。
 */
export function normalizePins(raw: unknown): string[] {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Object.keys(raw as Record<string, unknown>)
          .filter((key) => /^\d+$/.test(key))
          .sort((a, b) => Number(a) - Number(b))
          .map((key) => (raw as Record<string, unknown>)[key])
      : []
  const out: string[] = []
  for (const v of list) {
    if (typeof v === 'string' && v && !out.includes(v)) out.push(v)
  }
  return out
}

/** 切换固定状态：已固定则移除，否则追加到末尾。返回新数组，不改入参 */
export function togglePin(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
}

/** 与树对账：剔除不存在或已不是书签（url == null，含目录/根容器）的 id，保序 */
export function sanitizePins(ids: string[], tree: BookmarkTree): string[] {
  return ids.filter((id) => tree.nodes[id]?.url != null)
}
