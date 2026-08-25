/**
 * 图标常量：统一单色 Unicode 文本符号，颜色继承 currentColor，随主题自动适配。
 * 注意：CHECK_ALL / THEME_LIGHT 结尾的 U+FE0E 是不可见的 VS15 强制单色字符
 * （此处用可见转义书写），手动编辑时勿删。
 */
export const ICONS = {
  ZOOM_IN: '＋',
  ZOOM_OUT: '－',
  RESET: '⌂',
  FIT: '◱',
  RELAYOUT: '⊞',
  SHUFFLE: '⤨',
  CONFIRM_ON: '⊙', // 删除确认：开（需确认）
  CONFIRM_OFF: '⊘', // 删除确认：关（直接删）
  THEME_LIGHT: '☀\uFE0E', // ☀ + VS15
  THEME_DARK: '☾',
  CHECK_ALL: '⚡\uFE0E', // ⚡ + VS15
  EDIT: '✎',
  DELETE: '✕',
  FOLDER: '🗀',
  STATUS_PENDING: '◌',
  STATUS_CHECKING: '⟳',
  STATUS_REACHABLE: '●',
  STATUS_UNREACHABLE: '✕',
  STATUS_REDIRECT: '↪',
  STATUS_REMAP: '⇄',
  SAVE: '✓',
  CANCEL: '✕',
  CHEVRON_RIGHT: '▸',
  CHEVRON_DOWN: '▾',
  SIDEBAR_HIDE: '◀',
  SIDEBAR_SHOW: '▶',
  BOOKMARK: '★',
} as const
