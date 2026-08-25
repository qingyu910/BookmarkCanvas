/**
 * 书签树扁平化（F1）。
 * chrome.bookmarks.getTree() 返回的嵌套树 -> 扁平的书签/目录两张索引表。
 */

export interface BookmarkItem {
  id: string
  parentId: string
  title: string
  url: string
  /** 在父目录内的原始顺序 */
  index: number
}

export interface DirectoryItem {
  id: string
  parentId: string | null
  title: string
  /** 不含自身的完整路径，如 "书签栏/工作" */
  path: string
}

export interface FlatTree {
  /** 根节点（id 通常为 "0"）也包含在内 */
  directories: Record<string, DirectoryItem>
  bookmarks: Record<string, BookmarkItem>
  /** 每个目录下的直接子项 id，书签在前（真实顺序）、子目录在后（B2） */
  childBookmarkIds: Record<string, string[]>
  childSubdirIds: Record<string, string[]>
}

interface RawNode {
  id: string
  parentId?: string
  title: string
  url?: string
  index?: number
  children?: RawNode[]
}

/** 单个节点是否为书签（非文件夹） */
export function isBookmarkNode(node: RawNode): boolean {
  return typeof node.url === 'string'
}

/**
 * 扁平化整棵树。B2 顺序保证：目录内先按书签真实 index 排序，
 * 子目录排在书签之后（渲染层再按此顺序拼装）。
 */
export function flattenTree(root: RawNode): FlatTree {
  const directories: Record<string, DirectoryItem> = {}
  const bookmarks: Record<string, BookmarkItem> = {}
  const childBookmarkIds: Record<string, string[]> = {}
  const childSubdirIds: Record<string, string[]> = {}

  const walk = (node: RawNode, parentPath: string): void => {
    const isBookmark = isBookmarkNode(node)
    if (isBookmark) {
      bookmarks[node.id] = {
        id: node.id,
        parentId: node.parentId ?? '',
        title: node.title,
        url: node.url ?? '',
        index: node.index ?? 0,
      }
    } else {
      directories[node.id] = {
        id: node.id,
        parentId: node.parentId ?? null,
        title: node.title,
        path: parentPath,
      }
    }

    if (!node.children?.length) return

    const bookmarkChildren: RawNode[] = []
    const dirChildren: RawNode[] = []
    const seen = new Set<string>()
    for (const child of node.children) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      if (isBookmarkNode(child)) bookmarkChildren.push(child)
      else dirChildren.push(child)
    }
    // 书签按真实 index 升序；index 缺失时保持原相对顺序
    bookmarkChildren.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))

    if (!isBookmark) {
      childBookmarkIds[node.id] = bookmarkChildren.map((c) => c.id)
      childSubdirIds[node.id] = dirChildren.map((c) => c.id)
    }

    const selfPath = isBookmark ? parentPath : parentPath ? `${parentPath}/${node.title}` : node.title
    for (const child of node.children) walk(child, selfPath)
  }

  walk(root, '')
  return { directories, bookmarks, childBookmarkIds, childSubdirIds }
}

/** 根目录 id（树的第一层唯一节点） */
export function rootIdOf(tree: FlatTree): string | null {
  for (const dir of Object.values(tree.directories)) {
    if (dir.parentId === null) return dir.id
  }
  return null
}
