/**
 * 设置 store：删除书签时是否二次确认（E1 的扩展）。
 * skipDeleteConfirm = true 时删除直接执行不再弹窗；可在右下角控件随时改回。
 */

import { defineStore } from 'pinia'
import { StorageKeys, chromeStorage, readJson, writeJson } from '../lib/storage'

export const useSettingsStore = defineStore('settings', {
  state: () => ({
    skipDeleteConfirm: false,
    loaded: false,
  }),

  actions: {
    async load() {
      const saved = await readJson<boolean>(chromeStorage, StorageKeys.SKIP_DELETE_CONFIRM_KEY)
      this.skipDeleteConfirm = saved === true
      this.loaded = true
    },

    setSkipDeleteConfirm(value: boolean) {
      this.skipDeleteConfirm = value
      void writeJson(chromeStorage, StorageKeys.SKIP_DELETE_CONFIRM_KEY, value)
    },

    /** 右下角按钮：切换「删除确认」开关 */
    toggleDeleteConfirm() {
      this.setSkipDeleteConfirm(!this.skipDeleteConfirm)
    },
  },
})
