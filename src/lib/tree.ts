/**
 * 书签树扁平化（F1）。
 * chrome.bookmarks.getTree() 返回的嵌套树 -> 统一节点表 + 统一子项表。
 * 书签（url != null）与目录（url == null）共用 BookmarkNode；
 * childIds 保留 chrome 原始混合顺序（= chrome.bookmarks API 的统一 index 语义）。
 * B2「书签在前、子目录在后」是渲染层的派生规则，不在数据模型层处理。
 */

export interface BookmarkNode {
  id: string
  parentId: string | null
  title: string
  /** null = 目录 */
  url: string | null
  /** 在父级 childIds 中的位置（= chrome API 统一 index） */
  index: number
  /** 目录：不含自身的完整父路径，如 "书签栏/工作"；书签恒为 '' */
  path: string
  /** 创建时间戳（ms，chrome API 自带；去重「保留最新」K3 与导出 L2 使用）。缺失时为 0 */
  dateAdded: number
}

export interface BookmarkTree {
  nodes: Record<string, BookmarkNode>
  /** 每个目录的直接子节点 id（混合书签+子目录，chrome 原始顺序） */
  childIds: Record<string, string[]>
}

interface RawNode {
  id: string
  parentId?: string
  title: string
  url?: string
  index?: number
  dateAdded?: number
  children?: RawNode[]
}

/** 单个节点是否为书签（非文件夹） */
export function isBookmarkNode(node: RawNode): boolean {
  return typeof node.url === 'string'
}

/**
 * 扁平化整棵树。childIds 保留 chrome 原始混合顺序（与 API 的 index 语义一致）；
 * 「书签在前、子目录在后」（B2）由 store 派生 getter 处理。
 */
export function flattenTree(root: RawNode): BookmarkTree {
  const nodes: Record<string, BookmarkNode> = {}
  const childIds: Record<string, string[]> = {}

  const walk = (node: RawNode, parentPath: string): void => {
    const isBookmark = isBookmarkNode(node)
    nodes[node.id] = {
      id: node.id,
      parentId: node.parentId ?? null,
      title: node.title,
      url: isBookmark ? (node.url ?? '') : null,
      index: node.index ?? 0,
      path: isBookmark ? '' : parentPath,
      dateAdded: node.dateAdded ?? 0,
    }

    if (!node.children?.length) return

    if (!isBookmark) {
      const seen = new Set<string>()
      childIds[node.id] = node.children
        .filter((c) => !seen.has(c.id) && seen.add(c.id))
        .map((c) => c.id)
    }

    const selfPath = isBookmark ? parentPath : parentPath ? `${parentPath}/${node.title}` : node.title
    for (const child of node.children) walk(child, selfPath)
  }

  walk(root, '')
  return { nodes, childIds }
}

/** 根目录 id（parentId 为 null 的唯一节点） */
export function rootIdOf(tree: BookmarkTree): string | null {
  for (const node of Object.values(tree.nodes)) {
    if (node.parentId === null) return node.id
  }
  return null
}
