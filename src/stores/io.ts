/**
 * 导入导出 store（L 域）。
 * 导出：lib/io/export 生成内容，Blob + <a download> 触发浏览器下载（画布页内，无需 downloads 权限）。
 * 导入：解析（loadPreview）→ 预览（统计 + 重复预检计数）→ 确认执行（runImport）。
 * runImport 逐棵 chrome.bookmarks.create（复用 E4 重建模式），分批让出主线程 + 进度；
 * 不做逐条乐观更新，树状态以 onCreated 事件对账为准（F4 双通道约定）；
 * 新目录画布位置由 App 的 directoryIds watcher -> positions.syncToLiveDirs() 自动补槽（F2）。
 */

import { defineStore } from 'pinia'
import i18n from '../i18n'
import { buildNormalizedKeySet, normalizeUrl } from '../lib/dedupe'
import { buildBackupFile, buildNetscapeHtml, suggestFilename } from '../lib/io/export'
import {
  countImportNodes,
  parseJsonBackup,
  parseNetscapeHtml,
  planImport,
  type ImportNode,
  type ImportStats,
} from '../lib/io/import'
import { useBookmarksStore } from './bookmarks'
import { useToastStore } from './toast'

/** 每创建多少节点让出一次主线程（避免大批量导入冻结 UI） */
const BATCH_SIZE = 20

export type PreviewError = 'invalidFile' | 'invalid-json' | 'unsupported-version'

export interface ImportPreview {
  /** 解析出的根直接子项（未做重复过滤；过滤在 runImport 按 skipDuplicates 执行） */
  nodes: ImportNode[]
  stats: ImportStats
  /** 与现有书签树重复（归一 URL 相同）的书签数 */
  duplicates: number
  source: 'html' | 'json'
}

export const useIoStore = defineStore('io', {
  state: () => ({
    preview: null as ImportPreview | null,
    previewError: null as PreviewError | null,
    importing: false,
    progress: null as { done: number; total: number } | null,
    /** 最近一次导入结果（成功关闭预览后仍显示于 toast，此状态供 UI 复用） */
    lastResult: null as { created: number; skipped: number; failed: number } | null,
  }),

  actions: {
    /**
     * 解析导入文件文本并生成预览（L3/L4）。格式按内容嗅探：以 { 开头视为 JSON 快照，否则 Netscape HTML。
     * 解析失败 / 无条目时置 previewError（UI 显示对应文案）。
     */
    loadPreview(text: string): void {
      this.preview = null
      this.previewError = null
      const trimmed = text.trim()
      if (!trimmed) {
        this.previewError = 'invalidFile'
        return
      }
      let nodes: ImportNode[]
      let source: 'html' | 'json'
      if (trimmed.startsWith('{')) {
        source = 'json'
        try {
          nodes = parseJsonBackup(trimmed).tree
        } catch (e) {
          this.previewError = e instanceof Error && e.message === 'unsupported-version'
            ? 'unsupported-version'
            : 'invalid-json'
          return
        }
      } else {
        source = 'html'
        try {
          const parser = new DOMParser()
          nodes = parseNetscapeHtml(text, parser as never)
        } catch {
          nodes = []
        }
      }
      const stats = countImportNodes(nodes)
      if (stats.dirs === 0 && stats.bookmarks === 0) {
        this.previewError = 'invalidFile'
        return
      }
      const bookmarks = useBookmarksStore()
      const keys = buildNormalizedKeySet(bookmarks.tree)
      let duplicates = 0
      const countDup = (list: ImportNode[]): void => {
        for (const n of list) {
          if (n.url == null) countDup(n.children ?? [])
          else {
            // 归一化逻辑与去重 K1 一致（normalizeUrl 在 dedupe 内）
            const key = normalizeUrl(n.url)
            if (key && keys.has(key)) duplicates++
          }
        }
      }
      countDup(nodes)
      this.preview = { nodes, stats, duplicates, source }
    },

    /** 关闭预览 / 导入完成后清态 */
    clearPreview() {
      this.preview = null
      this.previewError = null
      this.progress = null
    },

    /**
     * 执行导入（L5~L8）。落点 = 书签栏根（root 的第一个目录子级）；
     * skipDuplicates=true 时剔除重复（含因此变空的目录）。
     * 返回 { created, skipped, failed }。
     */
    async runImport(skipDuplicates: boolean): Promise<{ created: number; skipped: number; failed: number } | null> {
      const preview = this.preview
      if (!preview || this.importing) return null
      const bookmarks = useBookmarksStore()
      const targetDirId = bookmarkBarIdOf(bookmarks)
      if (!targetDirId) {
        useToastStore().show(i18n.global.t('io.importNoTarget'), 'error')
        return null
      }

      const keys = buildNormalizedKeySet(bookmarks.tree)
      const { toCreate, skipped } = planImport(preview.nodes, keys, skipDuplicates)
      const total = countNodes(toCreate)
      this.importing = true
      this.progress = { done: 0, total }
      let created = 0
      let failed = 0
      let sinceYield = 0

      const createOne = async (node: ImportNode, parentId: string): Promise<string | null> => {
        try {
          const arg: chrome.bookmarks.BookmarkCreateArg = { parentId, title: node.title }
          if (node.url != null) arg.url = node.url
          const made = await chrome.bookmarks.create(arg)
          created++
          return made.id
        } catch (e) {
          failed++
          console.warn('[BookmarkCanvas] 导入创建节点失败:', node.title, e)
          return null
        }
      }

      const walk = async (list: ImportNode[], parentId: string): Promise<void> => {
        for (const node of list) {
          const id = await createOne(node, parentId)
          // 子项仅在父创建成功后继续；父失败则整棵跳过（失败计数在下方补记）
          if (id && node.url == null && node.children?.length) {
            await walk(node.children, id)
          }
          if (!id && node.url == null && node.children?.length) {
            failed += countNodes(node.children)
          }
          // 进度 = 已处理节点数（成功 + 失败）；每 BATCH_SIZE 个让出一次主线程
          this.progress = { done: Math.min(total, created + failed), total }
          if (++sinceYield >= BATCH_SIZE) {
            sinceYield = 0
            await new Promise((r) => setTimeout(r, 0))
          }
        }
      }
      await walk(toCreate, targetDirId)

      this.importing = false
      this.progress = null
      this.lastResult = { created, skipped, failed }
      const toast = useToastStore()
      if (failed > 0) {
        toast.show(i18n.global.t('io.importDoneWithFailures', { created, skipped, failed }), 'error')
      } else {
        toast.show(i18n.global.t('io.importDone', { created, skipped }), 'info')
      }
      this.clearPreview()
      return { created, skipped, failed }
    },

    /** 导出（L1/L2）：构建内容并触发浏览器下载 */
    download(kind: 'json' | 'html'): void {
      const bookmarks = useBookmarksStore()
      if (!bookmarks.rootId) return
      const now = Date.now()
      const content =
        kind === 'json'
          ? JSON.stringify(buildBackupFile(bookmarks.tree, bookmarks.rootId, now), null, 2)
          : buildNetscapeHtml(bookmarks.tree, bookmarks.rootId)
      const blob = new Blob([content], { type: kind === 'json' ? 'application/json;charset=utf-8' : 'text/html;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = suggestFilename(kind, now)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      useToastStore().show(i18n.global.t('io.exported'), 'info')
    },
  },
})

/** 书签栏 = 根的第一个目录子级（Chrome 固定顺序：书签栏/其他书签/移动设备书签） */
function bookmarkBarIdOf(bookmarks: ReturnType<typeof useBookmarksStore>): string | null {
  if (!bookmarks.rootId) return null
  for (const id of bookmarks.rawChildren(bookmarks.rootId)) {
    if (bookmarks.tree.nodes[id]?.url == null) return id
  }
  return null
}

/** 统计待创建节点总数（目录 + 书签） */
function countNodes(nodes: ImportNode[]): number {
  let n = 0
  for (const node of nodes) {
    n++
    if (node.url == null) n += countNodes(node.children ?? [])
  }
  return n
}
