/**
 * 回收站纯逻辑（E 域扩展）。
 * chrome.bookmarks 无原生回收站：删除前把节点子树序列化为快照存档，
 * 恢复时按 DFS 用 chrome.bookmarks.create 重建（拿新 id）。
 * 本模块仅含纯函数（序列化 / TTL / 容量淘汰 / 恢复计划），外部依赖（Date、chrome API）由调用方注入。
 */

import type { BookmarkTree } from './tree'

/** 序列化节点：书签 url!=null 且无 children；目录 url==null 可有 children（保留 childIds 顺序） */
export interface SerializedNode {
  title: string
  url: string | null
  children?: SerializedNode[]
}

/** 回收站条目：删除前捕获的快照，供恢复重建 */
export interface TrashEntry {
  /** 扩展生成的条目 id（非 chrome id） */
  id: string
  /** 删除时间戳（ms）；用于 TTL 过滤与 LRU 淘汰 */
  deletedAt: number
  /** 原父目录 chrome id（恢复目标；不存在时 fallback 到根） */
  originParentId: string
  /** 原 childIds 下标（恢复插入位置，越界由 planRestore clamp） */
  originIndex: number
  /** 序列化子树根（含后代结构） */
  subtree: SerializedNode
}

/** 一天的毫秒数 */
export const DAY_MS = 86_400_000

/** 默认 TTL（天）；用户可在回收站视图调整 */
export const DEFAULT_TTL_DAYS = 7

/** 可选 TTL 预设（天） */
export const TTL_PRESETS = [7, 30, 60, 90] as const

/** 回收站条目数上限（LRU 淘汰保护，防止 storage.local 无限增长） */
export const MAX_ENTRIES = 500

/** 永不过期的哨兵值（setTtl 用） */
export const TTL_NEVER = 0

/**
 * 序列化 tree 中以 id 为根的子树为可重建结构。
 * 目录递归保留子项顺序（= childIds 顺序）；书签为叶（无 children）。
 * id 不存在返回 null。
 */
export function serializeSubtree(tree: BookmarkTree, id: string): SerializedNode | null {
  const node = tree.nodes[id]
  if (!node) return null
  const isDir = node.url == null
  const children: SerializedNode[] = []
  if (isDir) {
    for (const cid of tree.childIds[id] ?? []) {
      const c = serializeSubtree(tree, cid)
      if (c) children.push(c)
    }
  }
  return {
    title: node.title,
    url: node.url,
    children: isDir ? children : undefined,
  }
}

/** 统计 SerializedNode 子树内节点总数（含根；UI 显示「N 项」用） */
export function countSubtree(node: SerializedNode): number {
  let n = 1
  for (const c of node.children ?? []) n += countSubtree(c)
  return n
}

/** 子树根是否为目录（决定 UI 图标与「恢复到原父」语义） */
export function isDirNode(node: SerializedNode): boolean {
  return node.url == null
}

/**
 * 过滤已过期条目。now 为当前时间戳；ttlDays<=0（TTL_NEVER）表示永不过期。
 * 返回新数组，不修改入参顺序。
 */
export function filterExpired(entries: TrashEntry[], ttlDays: number, now: number): TrashEntry[] {
  if (ttlDays <= 0) return entries
  const limit = ttlDays * DAY_MS
  return entries.filter((e) => now - e.deletedAt < limit)
}

/**
 * 超容量时按删除时间最早优先淘汰（保留较新的）。保留入参原始顺序。
 */
export function enforceCap(entries: TrashEntry[], maxCount: number): TrashEntry[] {
  if (entries.length <= maxCount) return entries
  // 升序取最新的 maxCount 个 id，再按原顺序保留
  const keep = new Set(
    [...entries]
      .sort((a, b) => a.deletedAt - b.deletedAt)
      .slice(entries.length - maxCount)
      .map((e) => e.id),
  )
  return entries.filter((e) => keep.has(e.id))
}

/**
 * 计算条目恢复目标。原父目录仍存在且为目录时恢复到原父、原 index（clamp 到当前 childIds 长度）；
 * 否则 fallback 到 rootId、index 取末尾（追加）。
 */
export function planRestore(
  entry: TrashEntry,
  tree: BookmarkTree,
  rootId: string | null,
): { targetParentId: string; index: number; fellBack: boolean } {
  const origin = tree.nodes[entry.originParentId]
  if (origin && origin.url == null) {
    const childCount = (tree.childIds[entry.originParentId] ?? []).length
    const index = Math.max(0, Math.min(entry.originIndex, childCount))
    return { targetParentId: entry.originParentId, index, fellBack: false }
  }
  // fallback：恢复到根目录末尾
  const rootChildCount = rootId ? (tree.childIds[rootId] ?? []).length : 0
  return { targetParentId: rootId ?? entry.originParentId, index: rootChildCount, fellBack: true }
}

/** 距过期剩余天数（向上取整；<0 表示已过期；ttlDays<=0 返回 Infinity） */
export function daysUntilExpiry(entry: TrashEntry, ttlDays: number, now: number): number {
  if (ttlDays <= 0) return Infinity
  const remain = entry.deletedAt + ttlDays * DAY_MS - now
  return Math.ceil(remain / DAY_MS)
}
