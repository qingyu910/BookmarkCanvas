/**
 * 设置 store：删除确认开关 + 图标主题 + 专注模式。
 * skipDeleteConfirm = true 时删除直接执行不再弹窗；可在右下角控件随时改回。
 * iconTheme 控制全局图标风格（见 lib/iconThemes.ts），持久化到 chrome.storage.local。
 * focusMode = true 时收起左侧栏 + 右上簇（搜索/操作）+ 右下视图栏，画布全屏沉浸（M 域）。
 */

import { defineStore } from 'pinia'
import { StorageKeys, chromeStorage, readJson, writeJson } from '../lib/storage'
import { isIconThemeId, type IconThemeId } from '../lib/iconThemes'

export const useSettingsStore = defineStore('settings', {
  state: () => ({
    skipDeleteConfirm: false,
    iconTheme: 'fa' as IconThemeId,
    focusMode: false,
    loaded: false,
  }),

  actions: {
    async load() {
      const saved = await readJson<boolean>(chromeStorage, StorageKeys.SKIP_DELETE_CONFIRM_KEY)
      this.skipDeleteConfirm = saved === true
      const savedTheme = await readJson<IconThemeId>(chromeStorage, StorageKeys.ICON_THEME_KEY)
      this.iconTheme = isIconThemeId(savedTheme) ? savedTheme : 'fa'
      const savedFocus = await readJson<boolean>(chromeStorage, StorageKeys.FOCUS_MODE_KEY)
      this.focusMode = savedFocus === true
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

    setIconTheme(id: IconThemeId) {
      this.iconTheme = id
      void writeJson(chromeStorage, StorageKeys.ICON_THEME_KEY, id)
    },

    /** 专注模式：收起侧边栏 + 右上簇 + 右下视图栏（M 域） */
    setFocusMode(value: boolean) {
      this.focusMode = value
      void writeJson(chromeStorage, StorageKeys.FOCUS_MODE_KEY, value)
    },

    toggleFocusMode() {
      this.setFocusMode(!this.focusMode)
    },
  },
})
