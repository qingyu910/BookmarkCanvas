/**
 * 画布整理：级联空目录判定（J1）。
 * 空目录语义（B 案）：childIds 为空的目录为空；子项全为「可清空目录」的目录也为空。
 * 根目录与根的直接子目录是浏览器固定容器（书签栏/其他书签等），永不参与。
 * 纯函数，可直接单测。
 */
import type { BookmarkTree } from './tree'

/**
 * 收集「可清除」的最外层空目录 id（DFS 先序，父先于子）。
 * 返回最小删除集合：对集合逐个 removeTree 即可级联带走内层空壳。
 */
export function collectEmptyDirs(tree: BookmarkTree, rootId: string | null): string[] {
  const exempt = new Set<string>(rootId ? [rootId] : [])
  for (const c of tree.childIds[rootId ?? ''] ?? []) exempt.add(c)

  const isDir = (id: string): boolean => tree.nodes[id]?.url == null
  /** 目录为空 ⇔ 所有子项都是目录且都为空 */
  const isEmpty = (id: string): boolean => {
    for (const c of tree.childIds[id] ?? []) {
      if (!isDir(c) || !isEmpty(c)) return false
    }
    return true
  }

  const out: string[] = []
  const walk = (dirId: string): void => {
    for (const c of tree.childIds[dirId] ?? []) {
      if (!isDir(c)) continue
      if (!exempt.has(c) && isEmpty(c)) {
        out.push(c)
        continue // 最小集合：内层空壳随 removeTree 级联带走，不重复收
      }
      walk(c)
    }
  }
  walk(rootId ?? '')
  return out
}
