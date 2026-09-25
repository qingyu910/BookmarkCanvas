/**
 * 导出纯逻辑（L1/L2）。
 * Netscape 书签 HTML：与 Chrome/Edge/Firefox 书签管理器的「导出书签」格式互通；
 * JSON：带版本号的高保真快照（含 dateAdded），供 BookmarkCanvas 内再导入。
 * 本模块仅含纯函数（树转快照 / HTML 生成 / 文件名建议），时间戳由调用方注入。
 */

import type { BookmarkTree } from '../tree'

/** 备份节点（JSON 快照与 HTML 生成共用的中间结构；书签 url!=null，目录 url==null） */
export interface BackupNode {
  title: string
  url: string | null
  dateAdded?: number
  children?: BackupNode[]
}

/** JSON 快照文件结构（version 不为 1 时导入侧拒绝） */
export interface BackupFile {
  app: 'BookmarkCanvas'
  version: 1
  exportedAt: number
  /** 根目录的直接子项列表（书签栏 / 其他书签 / 散书签…） */
  tree: BackupNode[]
}

/** 当前 JSON 快照版本 */
export const BACKUP_VERSION = 1 as const

/**
 * 把树中以 rootId 为根的目录的直接子项转为快照节点列表。
 * 目录递归保留 childIds 顺序（= chrome 原始混合顺序）；书签为叶。
 */
export function buildBackupNodes(tree: BookmarkTree, rootId: string): BackupNode[] {
  const out: BackupNode[] = []
  const walk = (id: string): BackupNode[] => {
    const list: BackupNode[] = []
    for (const childId of tree.childIds[id] ?? []) {
      const node = tree.nodes[childId]
      if (!node) continue
      if (node.url == null) {
        list.push({
          title: node.title,
          url: null,
          dateAdded: node.dateAdded,
          children: walk(childId),
        })
      } else {
        list.push({ title: node.title, url: node.url, dateAdded: node.dateAdded })
      }
    }
    return list
  }
  if (tree.nodes[rootId]) out.push(...walk(rootId))
  return out
}

/** 生成 JSON 快照文件对象。now = 当前时间戳（ms） */
export function buildBackupFile(tree: BookmarkTree, rootId: string, now: number): BackupFile {
  return {
    app: 'BookmarkCanvas',
    version: BACKUP_VERSION,
    exportedAt: now,
    tree: buildBackupNodes(tree, rootId),
  }
}

// ---- HTML 转义（属性值与文本节点分别处理）----

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** ms -> Netscape ADD_DATE（秒）；缺省 0 */
function addDateSec(dateAddedMs?: number): number {
  return Math.floor((dateAddedMs ?? 0) / 1000)
}

/**
 * 生成 Netscape 书签 HTML（L1）。
 * 结构与 Chrome 导出一致：外层 <DL> 为根的直接子项；目录为 <DT><H3> + 嵌套 <DL>，书签为 <DT><A>。
 * 目录追加 PERSONAL_TOOLBAR_FOLDER 标记只在首个顶级目录（书签栏语义）上，
 * 便于再导入时正确归位；此处为通用性不写该标记（导入侧已做无标记兼容）。
 */
export function buildNetscapeHtml(tree: BookmarkTree, rootId: string): string {
  const nodes = buildBackupNodes(tree, rootId)
  const lines: string[] = []
  const walk = (list: BackupNode[], depth: number): void => {
    const pad = '    '.repeat(depth)
    for (const node of list) {
      if (node.url == null) {
        lines.push(`${pad}<DT><H3 ADD_DATE="${addDateSec(node.dateAdded)}">${escapeText(node.title)}</H3>`)
        lines.push(`${pad}<DL><p>`)
        walk(node.children ?? [], depth + 1)
        lines.push(`${pad}</DL><p>`)
      } else {
        lines.push(
          `${pad}<DT><A HREF="${escapeAttr(node.url)}" ADD_DATE="${addDateSec(node.dateAdded)}">${escapeText(node.title)}</A>`,
        )
      }
    }
  }
  lines.push('<!DOCTYPE NETSCAPE-Bookmark-file-1>')
  lines.push('<!-- This is an automatically generated file. It will be read and overwritten. DO NOT EDIT! -->')
  lines.push('<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">')
  lines.push('<TITLE>Bookmarks</TITLE>')
  lines.push('<H1>Bookmarks</H1>')
  lines.push('<DL><p>')
  walk(nodes, 1)
  lines.push('</DL><p>')
  return `${lines.join('\n')}\n`
}

/** 导出文件名建议：bookmarkcanvas-YYYY-MM-DD.{json|html}。now 由调用方注入 */
export function suggestFilename(kind: 'html' | 'json', now: number): string {
  const d = new Date(now)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `bookmarkcanvas-${y}-${m}-${day}.${kind}`
}
