/**
 * 语言 store（以 theme store 为模板）。
 * 持久化键 fb_locale；初始化优先用持久化值，其次按 navigator.language 前缀匹配，
 * 最后回退 DEFAULT_LOCALE。切换时同步 vue-i18n 全局 locale 并写 <html lang>。
 */

import { defineStore } from 'pinia'
import i18n, { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '../i18n'
import { StorageKeys, chromeStorage, readJson, writeJson } from '../lib/storage'

const SUPPORTED = SUPPORTED_LOCALES as readonly string[]

/** 运行时校验持久化/外部传入的字符串是否为受支持 locale（收窄到 Locale 联合） */
function isLocale(value: string): value is Locale {
  return SUPPORTED.includes(value)
}

export const useLocaleStore = defineStore('locale', {
  state: () => ({
    locale: DEFAULT_LOCALE,
    loaded: false,
  }),

  actions: {
    async init() {
      const saved = await readJson<string>(chromeStorage, StorageKeys.LOCALE_KEY)
      this.apply(this.resolve(saved))
      this.loaded = true
    },

    /** 解析有效 locale：持久化值 -> navigator.language 前缀匹配 -> 默认 */
    resolve(saved?: string | null): Locale {
      if (saved && isLocale(saved)) return saved
      if (typeof navigator !== 'undefined' && navigator.language) {
        const nav = navigator.language.toLowerCase()
        const match = SUPPORTED_LOCALES.find((l) => nav.startsWith(l.split('-')[0]))
        if (match) return match
      }
      return DEFAULT_LOCALE
    },

    /** 切换 vue-i18n 全局 locale + <html lang>（不持久化，供 setLocale/init 复用） */
    apply(loc: Locale) {
      this.locale = loc
      i18n.global.locale.value = loc
      if (typeof document !== 'undefined') document.documentElement.lang = loc
    },

    async setLocale(loc: string) {
      if (!isLocale(loc) || loc === this.locale) return
      this.apply(loc)
      void writeJson(chromeStorage, StorageKeys.LOCALE_KEY, loc)
    },
  },
})
