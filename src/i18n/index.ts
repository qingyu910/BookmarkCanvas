/**
 * i18n 单例（vue-i18n，legacy: false）。
 * - 模板用全局 $t(key, params)（globalInjection: true）
 * - 非组件 JS（store/composable）用 i18n.global.t(key, params)
 * locale 的实际切换由 useLocaleStore 驱动（持久化 + navigator 兜底）。
 */

import { createI18n } from 'vue-i18n'
import zhCN from './locales/zh-CN'
import zhTW from './locales/zh-TW'
import en from './locales/en'
import ja from './locales/ja'
import ko from './locales/ko'

/** 支持的语言（画布内 locale 用连字符，Chrome _locales 目录用下划线） */
export const SUPPORTED_LOCALES = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko'] as const
export type Locale = (typeof SUPPORTED_LOCALES)[number]
export const DEFAULT_LOCALE: Locale = 'zh-CN'

/** 语言在 UI 下拉中按母语显示 */
export const LOCALE_LABELS: Record<Locale, string> = {
  'zh-CN': '中文',
  'zh-TW': '繁體中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
}

const i18n = createI18n({
  legacy: false,
  locale: DEFAULT_LOCALE,
  fallbackLocale: DEFAULT_LOCALE,
  globalInjection: true,
  messages: {
    'zh-CN': zhCN,
    'zh-TW': zhTW,
    en,
    ja,
    ko,
  },
})

export default i18n
