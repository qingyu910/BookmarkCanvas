/**
 * 书签搜索（I2）：标题 + URL 大小写不敏感子串匹配，只搜书签。
 * 结果按树 DFS 先序（与表格/侧边栏的原始顺序视觉一致）。
 * 纯函数，可直接单测。
 */
import type { BookmarkTree } from './tree'

/** 归一：小写 + NFKC（全半角归一） */
function norm(s: string): string {
  return s.toLowerCase().normalize('NFKC')
}

export function searchBookmarks(tree: BookmarkTree, rootId: string | null, query: string): string[] {
  const q = norm(query.trim())
  if (!q) return []
  const out: string[] = []
  const walk = (dirId: string): void => {
    for (const c of tree.childIds[dirId] ?? []) {
      const n = tree.nodes[c]
      if (!n) continue
      if (n.url == null) {
        walk(c)
      } else if (norm(n.title).includes(q) || norm(n.url).includes(q)) {
        out.push(c)
      }
    }
  }
  walk(rootId ?? '')
  return out
}
