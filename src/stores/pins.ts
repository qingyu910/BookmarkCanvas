/**
 * 固定书签 store（popup 快速取用区 / 画布右键菜单共用）。
 * 状态 = pinned id 列表（fb_pins），展示顺序 = 固定先后。
 * 持久化走 chrome.storage.local，失败降级内存态（沿用 F3/G3 约定，不抛错）。
 * 跨页面同步（popup ↔ canvas）：storage.onChanged 对账，双向 toggle 即时一致。
 */

import { defineStore } from 'pinia'
import { StorageKeys, chromeStorage, readJson, writeJson } from '../lib/storage'
import { normalizePins, sanitizePins, togglePin as toggleInList } from '../lib/pins'
import { useBookmarksStore } from './bookmarks'

export const usePinsStore = defineStore('pins', {
  state: () => ({
    ids: [] as string[],
    loaded: false,
  }),

  getters: {
    has(state) {
      return (id: string): boolean => state.ids.includes(id)
    },
    /** 固定书签节点（随书签树对账：失效 id 自动消失，保固定顺序） */
    pinned(state) {
      const bookmarks = useBookmarksStore()
      return sanitizePins(state.ids, bookmarks.tree).flatMap((id) => {
        const n = bookmarks.bookmark(id)
        return n ? [n] : []
      })
    },
  },

  actions: {
    async load() {
      const saved = await readJson<unknown>(chromeStorage, StorageKeys.PINS_KEY)
      this.ids = normalizePins(saved)
      this.loaded = true
    },

    /** 切换固定；返回切换后是否处于固定态。未加载时先读盘再切换 */
    async toggle(id: string): Promise<boolean> {
      if (!this.loaded) await this.load()
      this.ids = toggleInList(this.ids, id)
      // 写失败降级内存态（writeJson 内部已 console.warn）
      await writeJson(chromeStorage, StorageKeys.PINS_KEY, this.ids)
      return this.ids.includes(id)
    },

    /** storage.onChanged 对账：非本 key 忽略；跨页面（popup ↔ canvas）双向一致 */
    reconcile(key: string, newValue: unknown) {
      if (key !== StorageKeys.PINS_KEY) return
      this.ids = normalizePins(newValue)
    },

    /** 挂载 storage 监听（popup / canvas 打开期间）。返回解绑函数 */
    attachStorageListener(): () => void {
      const cb = (changes: Record<string, { newValue?: unknown }>, area: string) => {
        if (area !== 'local') return
        const change = changes[StorageKeys.PINS_KEY]
        if (change) this.reconcile(StorageKeys.PINS_KEY, change.newValue)
      }
      chrome.storage.onChanged.addListener(cb)
      return () => chrome.storage.onChanged.removeListener(cb)
    },
  },
})
