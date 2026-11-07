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
  /** Chrome 134+ 的文件夹类型；旧版本或普通目录为 undefined */
  folderType?: 'bookmarks-bar' | 'other' | 'mobile' | 'managed'
  /** 节点被策略锁定（如企业受管）时不可修改 */
  unmodifiable?: 'managed'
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
  folderType?: BookmarkNode['folderType']
  unmodifiable?: BookmarkNode['unmodifiable']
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
      ...(node.folderType ? { folderType: node.folderType } : {}),
      ...(node.unmodifiable ? { unmodifiable: node.unmodifiable } : {}),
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

/**
 * 书签栏（Bookmarks bar）目录 id。
 * 优先用 Chrome 134+ 的 folderType；旧版无该字段时退回根的第一个目录子级
 * （Chrome 固定顺序：书签栏 / 其他书签 / 移动设备书签）。
 */
export function bookmarkBarIdOf(tree: BookmarkTree, rootId: string | null): string | null {
  if (!rootId) return null
  for (const node of Object.values(tree.nodes)) {
    if (node.url == null && node.folderType === 'bookmarks-bar') return node.id
  }
  for (const id of tree.childIds[rootId] ?? []) {
    if (tree.nodes[id]?.url == null) return id
  }
  return null
}

/**
 * 不可写入容器 id 集合（不能作为新建/移动落点）：根节点 + 受管目录。
 * 与「自身不可改名/移动/删除」不同：书签栏与其他书签本身受保护，
 * 但允许向其中添加内容。
 */
export function unwritableContainerIdsOf(tree: BookmarkTree, rootId: string | null): Set<string> {
  const out = new Set<string>()
  if (rootId) out.add(rootId)
  for (const node of Object.values(tree.nodes)) {
    if (node.url == null && node.unmodifiable === 'managed') out.add(node.id)
  }
  return out
}

/**
 * 浏览器固定容器 / 策略锁定目录（不可改名、移动、删除）。
 * - folderType 为 bookmarks-bar / other（Chrome 明确禁止修改这两个特殊文件夹）
 * - unmodifiable === 'managed'（企业策略锁定）
 * 旧版 Chrome 无 folderType 时，用根的直接子目录中固定 id '1'、'2' 兜底。
 */
export function protectedDirIdsOf(tree: BookmarkTree, rootId: string | null): Set<string> {
  const out = new Set<string>()
  let hasFolderType = false
  for (const node of Object.values(tree.nodes)) {
    if (node.url != null) continue
    if (node.folderType) hasFolderType = true
    if (node.folderType === 'bookmarks-bar' || node.folderType === 'other') out.add(node.id)
    if (node.unmodifiable === 'managed') out.add(node.id)
  }
  if (!hasFolderType && rootId) {
    // 旧版兜底：Chrome 根节点固定子目录 id
    for (const legacyId of ['1', '2']) {
      if (tree.nodes[legacyId]?.url == null) out.add(legacyId)
    }
  }
  return out
}
