/**
 * local storage 读写封装（F2/F3/G3）。
 * 任何异常（配额超限、storage 不可用）都降级为内存态并 console.warn，不抛出。
 */

const POSITIONS_KEY = 'fb_positions'
const VIEWPORT_KEY = 'fb_viewport'
const THEME_KEY = 'fb_theme'
const SKIP_DELETE_CONFIRM_KEY = 'fb_skip_delete_confirm'
const SIDEBAR_KEY = 'fb_sidebar'
const LOCALE_KEY = 'fb_locale'
const TRASH_KEY = 'fb_trash'
const TRASH_TTL_KEY = 'fb_trash_ttl'
const TRASH_VIEW_KEY = 'fb_trash_view'
const ICON_THEME_KEY = 'fb_icon_theme'
const FOCUS_MODE_KEY = 'fb_focus_mode'
const PINS_KEY = 'fb_pins'

export type Theme = 'light' | 'dark'

export interface Viewport {
  scale: number
  tx: number
  ty: number
}

/**
 * 侧边栏状态：宽度 + 是否折叠 + 展开的目录 id 列表（显式展开集合，
 * 未列出的目录默认收起）。collapsedDirIds 为旧版「折叠集合」字段，
 * 仅在 load 迁移时读取，不再写入。
 */
export interface SidebarState {
  width: number
  collapsed: boolean
  expandedDirIds: string[]
  /** @deprecated 旧版折叠集合（默认全展开语义）；迁移后不再使用 */
  collapsedDirIds?: string[]
}

export interface StorageApi {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

/**
 * chrome.storage 的序列化器不识别 Proxy 数组（会存成无 length 的数字键对象），
 * 而 Pinia 状态是 reactive Proxy；写入前统一做 JSON 快照，保证落盘形状正确。
 */
function toPlain(value: unknown): unknown {
  if (value === undefined) return undefined
  return JSON.parse(JSON.stringify(value))
}

/** chrome.storage.local 适配器 */
export const chromeStorage: StorageApi = {
  async get(key: string): Promise<unknown> {
    return new Promise((resolve) => {
      chrome.storage.local.get(key, (result) => {
        const err = chrome.runtime.lastError
        if (err) {
          console.warn(`[BookmarkCanvas] storage.get(${key}) 失败:`, err.message)
          resolve(null)
          return
        }
        resolve((result as Record<string, unknown>)[key] ?? null)
      })
    })
  },
  async set(key: string, value: unknown): Promise<void> {
    const plain = toPlain(value)
    return new Promise((resolve) => {
      chrome.storage.local.set({ [key]: plain }, () => {
        const err = chrome.runtime.lastError
        if (err) {
          console.warn(`[BookmarkCanvas] storage.set(${key}) 失败:`, err.message)
        }
        resolve()
      })
    })
  },
}

/** 写失败时降级到内存（G3）：以调用方持有的 fallback 为准 */
export async function readJson<T>(storage: StorageApi, key: string): Promise<T | null> {
  try {
    const raw = await storage.get(key)
    if (raw == null) return null
    return raw as T
  } catch (e) {
    console.warn(`[BookmarkCanvas] 读取 ${key} 失败，降级内存态:`, e)
    return null
  }
}

export async function writeJson(storage: StorageApi, key: string, value: unknown): Promise<boolean> {
  try {
    await storage.set(key, value)
    return true
  } catch (e) {
    console.warn(`[BookmarkCanvas] 写入 ${key} 失败，降级内存态:`, e)
    return false
  }
}

export const StorageKeys = {
  POSITIONS_KEY,
  VIEWPORT_KEY,
  THEME_KEY,
  SKIP_DELETE_CONFIRM_KEY,
  SIDEBAR_KEY,
  LOCALE_KEY,
  TRASH_KEY,
  TRASH_TTL_KEY,
  TRASH_VIEW_KEY,
  ICON_THEME_KEY,
  FOCUS_MODE_KEY,
  PINS_KEY,
} as const
