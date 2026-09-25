/**
 * 书签去重纯逻辑（K 域）。
 * 匹配规则（K1）：URL 归一化后精确匹配 —— NFKC 归一 + trim + 协议统一（http/https 不区分）
 * + 去尾部斜杠。不做 hash/查询参数剥离、不做标题/模糊匹配（v1 从简，误判最少）。
 * 分组（K2）：按归一 URL 分组，组内按 DFS 先序；外部依赖一律参数注入，便于单测。
 */

import type { BookmarkNode, BookmarkTree } from './tree'

/** 保留策略（K3）：DFS 首个 / dateAdded 最新 */
export type KeepStrategy = 'first' | 'latest'

/**
 * URL 归一化（K1）。非字符串或空串返回 null（调用方跳过）。
 * 步骤：NFKC -> trim -> 协议统一（http/https 不区分）-> host 小写（域名不区分大小写，
 * 路径区分，保持原样）-> 去尾部斜杠。
 */
export function normalizeUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null
  let s = raw.normalize('NFKC').trim()
  if (!s) return null
  const m = /^https?:\/\//i.exec(s)
  if (m) {
    const rest = s.slice(m[0].length)
    const slash = rest.indexOf('/')
    const host = slash >= 0 ? rest.slice(0, slash) : rest
    const tail = slash >= 0 ? rest.slice(slash) : ''
    s = `https://${host.toLowerCase()}${tail}`
  }
  // 协议相对与无协议形式不做补全；仅去尾斜杠（根斜杠与路径尾斜杠等价处理）
  while (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1)
  return s
}

/** 单个重复成员 */
export interface DuplicateMember {
  id: string
  title: string
  url: string
  /** 所在目录路径（父目录 path + 父目录名；顶层目录下的书签为「书签栏」等） */
  path: string
  dateAdded: number
  /** 组内 DFS 序（0 = 第一项） */
  order: number
}

/** 一个重复组：同一归一 URL 的全部书签，keepId 为按策略建议保留项 */
export interface DuplicateGroup {
  /** 归一化后的 URL（组键） */
  key: string
  /** 展示用 URL（组内首个成员的原始 URL） */
  url: string
  members: DuplicateMember[]
  /** 按当前策略建议保留的成员 id */
  keepId: string
}

/**
 * 按策略计算建议保留项：first = DFS 序最小；latest = dateAdded 最大（平局取 DFS 序小者）。
 * 内部工具函数，供 findDuplicates 与策略切换复用。
 */
export function pickKeepId(members: DuplicateMember[], strategy: KeepStrategy): string {
  let best = members[0]
  for (const m of members) {
    if (strategy === 'first') {
      if (m.order < best.order) best = m
    } else if (m.dateAdded > best.dateAdded || (m.dateAdded === best.dateAdded && m.order < best.order)) {
      best = m
    }
  }
  return best.id
}

/**
 * 全树扫描重复书签（K2）。只看书签（url != null）；目录不参与。
 * 组内按 DFS 先序（与 chrome 树一致）；组间按组内首个成员的 DFS 序排列。
 * 返回 members.length > 1 的组。
 */
export function findDuplicates(tree: BookmarkTree, strategy: KeepStrategy = 'first'): DuplicateGroup[] {
  // DFS 先序遍历，根从 parentId === null 开始
  const root = Object.values(tree.nodes).find((n) => n.parentId === null)
  const groups = new Map<string, DuplicateMember[]>()

  let order = 0
  const walk = (dirId: string): void => {
    for (const childId of tree.childIds[dirId] ?? []) {
      const node: BookmarkNode | undefined = tree.nodes[childId]
      if (!node) continue
      if (node.url == null) {
        walk(childId)
        continue
      }
      const key = normalizeUrl(node.url)
      if (!key) continue
      const parent = node.parentId != null ? tree.nodes[node.parentId] : undefined
      const path = parent ? (parent.path ? `${parent.path}/${parent.title}` : parent.title) : ''
      let list = groups.get(key)
      if (!list) {
        list = []
        groups.set(key, list)
      }
      list.push({
        id: node.id,
        title: node.title,
        url: node.url,
        path,
        dateAdded: node.dateAdded,
        order: order++,
      })
    }
  }
  if (root) walk(root.id)

  const out: DuplicateGroup[] = []
  for (const [key, members] of groups) {
    if (members.length < 2) continue
    const url = members[0].url
    out.push({ key, url, members, keepId: pickKeepId(members, strategy) })
  }
  out.sort((a, b) => a.members[0].order - b.members[0].order)
  return out
}

/**
 * 导入预检（L4）：给定导入侧的 URL 列表与现有树，返回已存在的归一 URL 集合。
 * 导入侧每项调 normalizeUrl 后查询；existingKeys 由 buildNormalizedKeySet 生成。
 */
export function buildNormalizedKeySet(tree: BookmarkTree): Set<string> {
  const keys = new Set<string>()
  const root = Object.values(tree.nodes).find((n) => n.parentId === null)
  const walk = (dirId: string): void => {
    for (const childId of tree.childIds[dirId] ?? []) {
      const node = tree.nodes[childId]
      if (!node) continue
      if (node.url == null) {
        walk(childId)
        continue
      }
      const key = normalizeUrl(node.url)
      if (key) keys.add(key)
    }
  }
  if (root) walk(root.id)
  return keys
}
