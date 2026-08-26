/**
 * 主题 store：日间 / 夜间（深灰）双主题。
 * 默认跟随系统 prefers-color-scheme，手动切换后持久化到 fb_theme 并停止跟随系统。
 */

import { defineStore } from 'pinia'
import { StorageKeys, chromeStorage, readJson, writeJson, type Theme } from '../lib/storage'

// 系统主题监听（模块级，避免进入 Pinia 响应式状态）
let mql: MediaQueryList | null = null
let systemHandler: ((e: MediaQueryListEvent) => void) | null = null

function detachSystemListener() {
  if (mql && systemHandler) mql.removeEventListener('change', systemHandler)
  mql = null
  systemHandler = null
}

export const useThemeStore = defineStore('theme', {
  state: () => ({
    theme: 'light' as Theme,
    loaded: false,
  }),

  actions: {
    async init() {
      const saved = await readJson<Theme>(chromeStorage, StorageKeys.THEME_KEY)
      let followingSystem = false
      if (saved === 'light' || saved === 'dark') {
        this.theme = saved
      } else if (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches) {
        this.theme = 'dark'
        followingSystem = true
      } else if (typeof matchMedia === 'function') {
        followingSystem = true
      }
      this.apply()
      this.loaded = true
      // 无手动偏好时跟随系统主题变化
      if (followingSystem) this.attachSystemListener()
    },

    attachSystemListener() {
      if (typeof matchMedia !== 'function') return
      detachSystemListener()
      mql = matchMedia('(prefers-color-scheme: dark)')
      systemHandler = (e) => {
        this.theme = e.matches ? 'dark' : 'light'
        this.apply()
      }
      mql.addEventListener('change', systemHandler)
    },

    toggle() {
      // 用户手动切换后不再跟随系统
      detachSystemListener()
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
