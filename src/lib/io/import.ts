/**
 * 导入纯逻辑（L3/L4）。
 * Netscape 书签 HTML 解析（DOMParser 由调用方注入，保持纯逻辑可测）；
 * JSON 快照解析与版本校验（L3）；对现有书签树的重复预检（L4，复用 dedupe.normalizeUrl）。
 */

import { normalizeUrl } from '../dedupe'
import { BACKUP_VERSION, type BackupFile, type BackupNode } from './export'

/** 导入侧节点（与 BackupNode 同构；HTML/JSON 解析的共同产物） */
export type ImportNode = BackupNode

/** H3/DL 元素的最小形状（DOMParser 兼容子集，单测注入用） */
export interface El {
  tagName?: string
  getAttribute(name: string): string | null
  textContent?: string | null
  children?: ArrayLike<El>
}

/** HTML 解析器接口（browser DOMParser 兼容子集，便于单测注入） */
export interface HtmlParser {
  parseFromString(html: string, type: string): { querySelectorAll(selector: string): ArrayLike<El> }
}

/** 导入统计（预览弹窗展示用） */
export interface ImportStats {
  /** 目录数（含嵌套） */
  dirs: number
  /** 书签数 */
  bookmarks: number
}

/**
 * 解析 Netscape 书签 HTML（L3）为「根的直接子项」列表。
 * 结构约定：<DT><H3> 目录后跟同层嵌套 <DL>；<DT><A> 书签；
 * 顶级目录若带 PERSONAL_TOOLBAR_FOLDER="true"（浏览器「书签栏」语义），其子项上提合并到外层，
 * 避免导入后再多套一层同名文件夹。
 * 结构不可解析 / 无条目时返回空数组（调用方提示文件无效）。
 */
export function parseNetscapeHtml(html: string, parser: HtmlParser): ImportNode[] {
  let doc: ReturnType<HtmlParser['parseFromString']>
  try {
    doc = parser.parseFromString(html, 'text/html')
  } catch {
    return []
  }
  const dls = doc.querySelectorAll('dl')
  const outer = dls[0] // 外层 DL = 文档序第一个；嵌套 DL 在其后
  if (!outer) return []
  return parseDlChildren(outer)
}

/** 读取单个 <A> / <H3> 元素为 ImportNode；非此二者返回 null */
function readElement(el: El): { node: ImportNode; toolbar: boolean } | null {
  const tag = (el.tagName ?? '').toUpperCase()
  if (tag === 'A') {
    const url = el.getAttribute('href')
    if (!url) return null
    const add = Number(el.getAttribute('add_date') ?? '')
    return {
      node: {
        title: (el.textContent ?? '').trim(),
        url,
        dateAdded: Number.isFinite(add) && add > 0 ? add * 1000 : undefined,
      },
      toolbar: false,
    }
  }
  if (tag === 'H3') {
    return {
      node: { title: (el.textContent ?? '').trim(), url: null, children: [] },
      toolbar: (el.getAttribute('personal_toolbar_folder') ?? '').toLowerCase() === 'true',
    }
  }
  return null
}

/**
 * 遍历 DL 元素的直接子节点：<DT><A|H3>，及其后的嵌套 <DL>。
 * 嵌套 DL 有两种落位，都需兼容：
 * - Netscape 原文形态：未闭合标签下 DL 是前一 <DT> 的兄弟节点；
 * - HTML5 解析后形态（DOMParser 实际产物）：DL 被收进前一个 <DT> 内部
 *   （<DL> 不会闭合未闭合的 <DT>），真实浏览器导入文件全部是这一形态。
 */
function parseDlChildren(dl: El): ImportNode[] {
  const out: ImportNode[] = []
  let pending: { node: ImportNode; toolbar: boolean } | null = null
  const children = dl.children ? Array.from(dl.children) : []
  for (const el of children) {
    const tag = (el.tagName ?? '').toUpperCase()
    if (tag === 'DT') {
      const inner = el.children?.[0]
      pending = inner ? readElement(inner) : null
      if (pending) {
        if (pending.toolbar) (pending.node as ImportNode & { toolbar?: boolean }).toolbar = true
        out.push(pending.node)
      }
      // 解析后形态：嵌套 DL 在 DT 内部，H3 之后的子元素即子层
      const nested = el.children ? Array.from(el.children) : []
      if (pending?.node.url == null && nested.length > 1) {
        for (const sub of nested.slice(1)) {
          if ((sub.tagName ?? '').toUpperCase() === 'DL' && pending) {
            pending.node.children = parseDlChildren(sub)
            pending = null
          }
        }
      }
    } else if (tag === 'DL' && pending) {
      pending.node.children = parseDlChildren(el)
      pending = null
    }
  }
  return hoistToolbarFolders(out)
}

/** 本层「书签栏」（PERSONAL_TOOLBAR_FOLDER）目录：子项上提合并，容器本身丢弃 */
function hoistToolbarFolders(nodes: ImportNode[]): ImportNode[] {
  // 仅在目录确实带 toolbar 标记时上提（Chrome/Firefox 只在顶级标记书签栏）；
  // 普通同名目录不受影响。
  const out: ImportNode[] = []
  for (const node of nodes) {
    if (node.url == null && (node as ImportNode & { toolbar?: boolean }).toolbar) {
      out.push(...(node.children ?? []))
    } else {
      out.push(node)
    }
  }
  return out
}

/**
 * 解析 JSON 快照（L3）。version 非 1 或结构非法时抛错（message 供 UI 显示）。
 * 仅校验必要形状：tree 为数组，节点 title 为 string、url 为 string|null。
 */
export function parseJsonBackup(text: string): BackupFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('invalid-json')
  }
  const file = data as Partial<BackupFile> | null
  if (!file || typeof file !== 'object') throw new Error('invalid-json')
  if (file.app !== 'BookmarkCanvas' || file.version !== BACKUP_VERSION) throw new Error('unsupported-version')
  if (!Array.isArray(file.tree)) throw new Error('invalid-json')
  const check = (nodes: unknown[]): void => {
    for (const n of nodes) {
      const node = n as Partial<BackupNode> | null
      if (!node || typeof node !== 'object' || typeof node.title !== 'string') throw new Error('invalid-json')
      if (node.url !== null && typeof node.url !== 'string') throw new Error('invalid-json')
      if (Array.isArray(node.children)) check(node.children)
      else if (node.url == null && node.children !== undefined) throw new Error('invalid-json')
    }
  }
  check(file.tree)
  return file as BackupFile
}

/** 统计导入节点（预览弹窗展示） */
export function countImportNodes(nodes: ImportNode[]): ImportStats {
  let dirs = 0
  let bookmarks = 0
  const walk = (list: ImportNode[]): void => {
    for (const n of list) {
      if (n.url == null) {
        dirs++
        walk(n.children ?? [])
      } else {
        bookmarks++
      }
    }
  }
  walk(nodes)
  return { dirs, bookmarks }
}

/**
 * 重复预检（L4）。skipDuplicates=true 时剔除与现有树归一 URL 相同的书签；
 * 仅含有被剔除书签的空目录不保留（避免导入空壳）。返回将创建的节点与被跳过数。
 */
export function planImport(
  nodes: ImportNode[],
  existingKeys: Set<string>,
  skipDuplicates: boolean,
): { toCreate: ImportNode[]; skipped: number } {
  if (!skipDuplicates) return { toCreate: nodes, skipped: 0 }
  let skipped = 0
  const walk = (list: ImportNode[]): ImportNode[] => {
    const out: ImportNode[] = []
    for (const n of list) {
      if (n.url == null) {
        const children = walk(n.children ?? [])
        if (children.length === 0) continue // 子项全为重复被剔，空壳不导入
        out.push({ ...n, children })
      } else {
        const key = normalizeUrl(n.url)
        if (key && existingKeys.has(key)) {
          skipped++
          continue
        }
        out.push(n)
      }
    }
    return out
  }
  return { toCreate: walk(nodes), skipped }
}
