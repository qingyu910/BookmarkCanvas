/**
 * 侧边栏 store：宽度 / 折叠状态 / 展开的目录集合。
 * 持久化 fb_sidebar；读写失败降级内存态（沿用 storage 约定）。
 * 展开语义（显式展开集合）：未列出的目录默认收起；
 * 全新安装或旧版数据迁移时默认展开第一级（顶层目录中未被旧版折叠者），
 * 该初始化需书签树就绪，由 App 在 bookmarks.load() 后调 initExpansion()。
 */

import { defineStore } from 'pinia'
import { StorageKeys, chromeStorage, readJson, writeJson, type SidebarState } from '../lib/storage'
import { useBookmarksStore } from './bookmarks'

const SAVE_DEBOUNCE_MS = 400
export const SIDEBAR_MIN_WIDTH = 200
export const SIDEBAR_MAX_WIDTH = 520
const DEFAULT_WIDTH = 280

function clampWidth(w: number): number {
  if (!Number.isFinite(w)) return DEFAULT_WIDTH
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, w))
}

/**
 * 解析持久化的 id 列表。
 * 兼容旧版落盘损坏：chrome.storage 曾把 Proxy 数组写成无 length 的数字键对象，
 * 此时按数字键顺序还原；非数组/非对象返回 null。
 */
function toStringArray(raw: unknown): string[] | null {
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === 'string')
  if (!raw || typeof raw !== 'object') return null
  return Object.keys(raw as Record<string, unknown>)
    .filter((key) => /^\d+$/.test(key))
    .sort((a, b) => Number(a) - Number(b))
    .map((key) => (raw as Record<string, unknown>)[key])
    .filter((x): x is string => typeof x === 'string')
}

export const useSidebarStore = defineStore('sidebar', {
  state: () => ({
    width: DEFAULT_WIDTH,
    collapsed: false,
    /** 处于展开状态的目录 id（未列出的默认收起） */
    expandedDirIds: [] as string[],
    loaded: false,
    /** 书签树就绪后是否已应用默认展开（内部状态，不持久化） */
    _expansionInitialized: false,
    /** 旧版折叠集合（迁移用；书签树就绪前暂存） */
    _legacyCollapsedDirIds: [] as string[],
    _saveTimer: null as ReturnType<typeof setTimeout> | null,
  }),

  getters: {
    isDirExpanded(state): (dirId: string) => boolean {
      return (dirId: string) => state.expandedDirIds.includes(dirId)
    },
  },

  actions: {
    async load() {
      const saved = await readJson<SidebarState>(chromeStorage, StorageKeys.SIDEBAR_KEY)
      if (saved && typeof saved === 'object') {
        if (typeof saved.width === 'number') this.width = clampWidth(saved.width)
        if (typeof saved.collapsed === 'boolean') this.collapsed = saved.collapsed
        const expanded = toStringArray(saved.expandedDirIds)
        if (expanded !== null) {
          // 新版数据：直接恢复展开集合
          this.expandedDirIds = expanded
          this._expansionInitialized = true
        } else {
          // 旧版（折叠集合语义）或字段缺失：暂存，待书签树就绪后迁移
          this._legacyCollapsedDirIds = toStringArray(saved.collapsedDirIds) ?? []
        }
      }
      this.loaded = true
    },

    /**
     * 应用默认展开（书签树就绪后由 App 调用，幂等）：
     * 展开第一级目录，其中旧版数据已收起的顶层目录尊重原状。
     */
    initExpansion() {
      if (this._expansionInitialized) return
      this._expansionInitialized = true
      const bookmarks = useBookmarksStore()
      const rootId = bookmarks.rootId
      if (!rootId) return
      const collapsed = new Set(this._legacyCollapsedDirIds)
      this._legacyCollapsedDirIds = []
      this.expandedDirIds = bookmarks.childSubdirs(rootId).filter((id) => !collapsed.has(id))
    },

    toggleCollapse() {
      this.collapsed = !this.collapsed
      this.scheduleSave()
    },

    setWidth(w: number) {
      this.width = clampWidth(w)
      this.scheduleSave()
    },

    /** 切换某目录的展开/折叠 */
    toggleDir(dirId: string) {
      const i = this.expandedDirIds.indexOf(dirId)
      if (i >= 0) this.expandedDirIds.splice(i, 1)
      else this.expandedDirIds.push(dirId)
      this.scheduleSave()
    },

    /** 确保某目录展开（定位时调用，便于其表可见） */
    ensureExpanded(dirId: string) {
      if (this.expandedDirIds.includes(dirId)) return
      this.expandedDirIds.push(dirId)
      this.scheduleSave()
    },

    /** 一键折叠：清空展开集合（全部收起） */
    collapseAll() {
      if (this.expandedDirIds.length === 0) return
      this.expandedDirIds = []
      this.scheduleSave()
    },

    /** 一键展开：将给定目录集合全部置为展开态（去重） */
    expandAll(ids: string[]) {
      this.expandedDirIds = [...new Set(ids)]
      this.scheduleSave()
    },

    scheduleSave() {
      if (this._saveTimer) clearTimeout(this._saveTimer)
      this._saveTimer = setTimeout(() => {
        this._saveTimer = null
        void writeJson(chromeStorage, StorageKeys.SIDEBAR_KEY, {
          width: this.width,
          collapsed: this.collapsed,
          expandedDirIds: this.expandedDirIds,
        } satisfies SidebarState)
      }, SAVE_DEBOUNCE_MS)
    },
  },
})
