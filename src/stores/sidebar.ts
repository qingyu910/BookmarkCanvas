/**
 * 侧边栏 store：宽度 / 折叠状态 / 折叠的目录集合。
 * 持久化 fb_sidebar；读写失败降级内存态（沿用 storage 约定）。
 */

import { defineStore } from 'pinia'
import { StorageKeys, chromeStorage, readJson, writeJson, type SidebarState } from '../lib/storage'

const SAVE_DEBOUNCE_MS = 400
export const SIDEBAR_MIN_WIDTH = 200
export const SIDEBAR_MAX_WIDTH = 520
const DEFAULT_WIDTH = 280

function clampWidth(w: number): number {
  if (!Number.isFinite(w)) return DEFAULT_WIDTH
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, w))
}

export const useSidebarStore = defineStore('sidebar', {
  state: () => ({
    width: DEFAULT_WIDTH,
    collapsed: false,
    /** 处于折叠状态的目录 id（默认全展开，仅记被折叠项） */
    collapsedDirIds: [] as string[],
    loaded: false,
    _saveTimer: null as ReturnType<typeof setTimeout> | null,
  }),

  getters: {
    isDirCollapsed(state): (dirId: string) => boolean {
      return (dirId: string) => state.collapsedDirIds.includes(dirId)
    },
  },

  actions: {
    async load() {
      const saved = await readJson<SidebarState>(chromeStorage, StorageKeys.SIDEBAR_KEY)
      if (saved && typeof saved === 'object') {
        if (typeof saved.width === 'number') this.width = clampWidth(saved.width)
        if (typeof saved.collapsed === 'boolean') this.collapsed = saved.collapsed
        if (Array.isArray(saved.collapsedDirIds)) {
          this.collapsedDirIds = saved.collapsedDirIds.filter((x): x is string => typeof x === 'string')
        }
      }
      this.loaded = true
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
      const i = this.collapsedDirIds.indexOf(dirId)
      if (i >= 0) this.collapsedDirIds.splice(i, 1)
      else this.collapsedDirIds.push(dirId)
      this.scheduleSave()
    },

    /** 确保某目录展开（定位时调用，便于其表可见） */
    ensureExpanded(dirId: string) {
      const i = this.collapsedDirIds.indexOf(dirId)
      if (i >= 0) {
        this.collapsedDirIds.splice(i, 1)
        this.scheduleSave()
      }
    },

    /** 一键折叠：将给定目录集合全部置为折叠态（去重） */
    collapseAll(ids: string[]) {
      this.collapsedDirIds = [...new Set(ids)]
      this.scheduleSave()
    },

    /** 一键展开：清空折叠集合 */
    expandAll() {
      if (this.collapsedDirIds.length === 0) return
      this.collapsedDirIds = []
      this.scheduleSave()
    },

    scheduleSave() {
      if (this._saveTimer) clearTimeout(this._saveTimer)
      this._saveTimer = setTimeout(() => {
        this._saveTimer = null
        void writeJson(chromeStorage, StorageKeys.SIDEBAR_KEY, {
          width: this.width,
          collapsed: this.collapsed,
          collapsedDirIds: this.collapsedDirIds,
        } satisfies SidebarState)
      }, SAVE_DEBOUNCE_MS)
    },
  },
})
