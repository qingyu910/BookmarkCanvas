/**
 * 图标主题注册表：扩展全局图标可在多套开源图标集间切换。
 * - fa 为现行 Font Awesome（原生 FontAwesomeIcon 渲染，零数据依赖）
 * - 其余主题的 SVG 数据见 iconThemeData.ts（AUTO-GENERATED，已内联无网络依赖）
 * - 线性主题走 currentColor（自动适配明暗主题）；彩色主题保留原生配色
 * - 彩色主题覆盖不全：缺图标时逐个回退到 FA，保证 UI 永远完整
 */

export type IconThemeId =
  | 'fa'
  | 'lucide'
  | 'tabler'
  | 'ph'
  | 'ri'
  | 'bi'
  | 'ms'
  | 'noto'
  | 'fluent'
  | 'twemoji'
  | 'flat'

export interface IconThemeMeta {
  id: IconThemeId
  /** 彩色主题：图标自带配色，不随 currentColor / 明暗主题变化 */
  colorful: boolean
}

export const ICON_THEME_LIST: IconThemeMeta[] = [
  { id: 'fa', colorful: false },
  { id: 'lucide', colorful: false },
  { id: 'tabler', colorful: false },
  { id: 'ph', colorful: false },
  { id: 'ri', colorful: false },
  { id: 'bi', colorful: false },
  { id: 'ms', colorful: false },
  { id: 'noto', colorful: true },
  { id: 'fluent', colorful: true },
  { id: 'twemoji', colorful: true },
  { id: 'flat', colorful: true },
]

const ICON_THEME_IDS = new Set<string>(ICON_THEME_LIST.map((t) => t.id))

export function isIconThemeId(v: unknown): v is IconThemeId {
  return typeof v === 'string' && ICON_THEME_IDS.has(v)
}

/** i18n 键后缀（controls.iconTheme_<id>） */
export function iconThemeLabelKey(id: IconThemeId): string {
  return `controls.iconTheme_${id}`
}
