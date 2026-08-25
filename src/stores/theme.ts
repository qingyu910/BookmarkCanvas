/**
 * 主题 store：日间 / 夜间（深灰）双主题。
 * 默认跟随系统 prefers-color-scheme，手动切换后持久化到 fb_theme。
 */

import { defineStore } from 'pinia'
import { StorageKeys, chromeStorage, readJson, writeJson, type Theme } from '../lib/storage'

export const useThemeStore = defineStore('theme', {
  state: () => ({
    theme: 'light' as Theme,
    loaded: false,
  }),

  actions: {
    async init() {
      const saved = await readJson<Theme>(chromeStorage, StorageKeys.THEME_KEY)
      if (saved === 'light' || saved === 'dark') {
        this.theme = saved
      } else if (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches) {
        this.theme = 'dark'
      }
      this.apply()
      this.loaded = true
    },

    toggle() {
      this.theme = this.theme === 'dark' ? 'light' : 'dark'
      this.apply()
      void writeJson(chromeStorage, StorageKeys.THEME_KEY, this.theme)
    },

    /** 挂到 <html data-theme="...">，CSS 变量按此切换 */
    apply() {
      document.documentElement.dataset.theme = this.theme
    },
  },
})
