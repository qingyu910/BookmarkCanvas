/**
 * 图标常量：统一使用 FontAwesome（SVG 版），值类型为 IconDefinition。
 * 渲染走全局注册的 `<FontAwesomeIcon>` 组件（见 pages/canvas/main.ts），
 * SVG fill 继承 currentColor、尺寸随容器 font-size（1em），自动适配主题。
 * 新增图标时从 @fortawesome/free-solid-svg-icons 具名导入（v6+ 命名）。
 */
import {
  faAnglesDown,
  faAnglesLeft,
  faAnglesRight,
  faAnglesUp,
  faArrowUpRightFromSquare,
  faBell,
  faBellSlash,
  faBolt,
  faBookmark,
  faBroom,
  faCheckDouble,
  faCheck,
  faChevronRight,
  faCircleCheck,
  faCircleQuestion,
  faCircleXmark,
  faClone,
  faCode,
  faDice,
  faExpand,
  faEye,
  faEyeSlash,
  faFileExport,
  faFileImport,
  faFolder,
  faFolderPlus,
  faGear,
  faGlobe,
  faGrip,
  faHouse,
  faList,
  faMagnifyingGlass,
  faMagnifyingGlassMinus,
  faMagnifyingGlassPlus,
  faMoon,
  faPalette,
  faPencil,
  faRecycle,
  faRightLeft,
  faRotateLeft,
  faShuffle,
  faShieldHalved,
  faSpinner,
  faSun,
  faTableCellsLarge,
  faThumbTack,
  faTrashCan,
  faXmark,
} from '@fortawesome/free-solid-svg-icons'

export const ICONS = {
  ZOOM_IN: faMagnifyingGlassPlus,
  ZOOM_OUT: faMagnifyingGlassMinus,
  RESET: faHouse,
  FIT: faExpand,
  RELAYOUT: faTableCellsLarge,
  SHUFFLE: faShuffle,
  DICE: faDice, // 随机网址：抽取 / 入口
  CONFIRM_ON: faBell, // 删除确认：开（需确认）
  CONFIRM_OFF: faBellSlash, // 删除确认：关（直接删）
  THEME_LIGHT: faSun,
  THEME_DARK: faMoon,
  CHECK_ALL: faBolt,
  EDIT: faPencil,
  DELETE: faTrashCan,
  FOLDER: faFolder,
  FOLDER_PLUS: faFolderPlus, // 侧边栏：新建文件夹
  STATUS_PENDING: faCircleQuestion,
  STATUS_CHECKING: faSpinner,
  STATUS_REACHABLE: faCircleCheck,
  STATUS_UNREACHABLE: faCircleXmark,
  STATUS_UNCERTAIN: faShieldHalved, // 疑似 WAF 受限（浏览器访问可能正常）
  STATUS_REDIRECT: faArrowUpRightFromSquare,
  STATUS_REMAP: faRightLeft,
  SAVE: faCheck,
  CANCEL: faXmark,
  TRASH: faRecycle, // 回收站入口
  RESTORE: faRotateLeft, // 恢复
  CHEVRON_RIGHT: faChevronRight,
  COLLAPSE_ALL: faAnglesUp, // 侧边栏：全部折叠
  EXPAND_ALL: faAnglesDown, // 侧边栏：全部展开
  SIDEBAR_HIDE: faAnglesLeft,
  SIDEBAR_SHOW: faAnglesRight,
  BOOKMARK: faBookmark,
  LANGUAGE: faGlobe, // 语言选择器
  SEARCH: faMagnifyingGlass, // 搜索书签
  BROOM: faBroom, // 清除空目录
  LIST_VIEW: faList, // 回收站：列表视图
  GRID_VIEW: faGrip, // 回收站：网格视图
  CLONE: faClone, // 去重入口（K 域）/ 复制 URL
  COPY_MD: faCode, // 复制 Markdown 链接（popup）
  UNIQUE: faCheckDouble, // 去重：未发现重复
  IMPORT: faFileImport, // 导入书签（L 域）
  EXPORT: faFileExport, // 导出书签（L 域）
  KEEP: faThumbTack, // 去重：保留此项
  PALETTE: faPalette, // 图标主题切换
  SETTINGS: faGear, // 设置入口（P0-4：承接删除前确认等开关）
  FOCUS_ON: faEyeSlash, // 专注模式：收起全部悬浮 UI
  FOCUS_OFF: faEye, // 专注模式：恢复悬浮 UI
} as const

/** FA 图标名 -> 语义键（FbIcon 按主题换图标时的反查表） */
export const FA_NAME_TO_KEY: Record<string, string> = Object.fromEntries(
  Object.entries(ICONS).map(([k, v]) => [v.iconName, k]),
)
