/**
 * 全局测试 setup：mock chrome.* API（bookmarks / storage / runtime / tabs）。
 * store 层单测依赖 chrome.bookmarks.* 与 chrome.storage.local。
 * 各测试可通过 vi.mocked(chrome.bookmarks.move) 等覆盖返回值。
 */

import { vi } from 'vitest'

type Listener = (...args: unknown[]) => void

function makeEventBus() {
  const listeners: Listener[] = []
  return {
    addListener(l: Listener) {
      listeners.push(l)
    },
    removeListener(l: Listener) {
      const i = listeners.indexOf(l)
      if (i >= 0) listeners.splice(i, 1)
    },
    hasListeners: () => listeners.length > 0,
    emit(...args: unknown[]) {
      for (const l of [...listeners]) l(...args)
    },
    clear() {
      listeners.length = 0
    },
  }
}

const bookmarksEvents = {
  onCreated: makeEventBus(),
  onMoved: makeEventBus(),
  onRemoved: makeEventBus(),
  onChanged: makeEventBus(),
}

const storageEvents = {
  onChanged: makeEventBus(),
}

const store: Record<string, unknown> = {}

const chromeMock = {
  bookmarks: {
    /**
     * 测试用宽松签名：新 @types/chrome 的 getTree 有 Promise/回调两个重载，
     * 推断为 void；测试需要 mockResolvedValue 任意树形状，故显式声明返回类型。
     */
    getTree: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(async () => [] as unknown[]),
    get: vi.fn(async () => []),
    create: vi.fn(async (p: unknown) => ({ id: 'gen-1', parentId: '0', title: '', ...(p as object) })),
    move: vi.fn(async () => {}),
    update: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    removeTree: vi.fn(async () => {}),
    ...bookmarksEvents,
  },
  storage: {
    local: {
      get: vi.fn((key: string, cb: (r: unknown) => void) => {
        cb({ [key]: store[key] ?? null })
      }),
      set: vi.fn((obj: Record<string, unknown>, cb: () => void) => {
        Object.assign(store, obj)
        cb()
      }),
    },
    ...storageEvents,
  },
  runtime: {
    lastError: null as unknown,
    id: 'test-extension-id',
    getURL: vi.fn((p: string) => `chrome-extension://test-id/${p}`),
  },
  permissions: {
    // 单测默认已授权：避免每个用例都要走权限分支
    contains: vi.fn(async () => true),
    request: vi.fn(async () => true),
  },
  tabs: {
    create: vi.fn(),
  },
}

Object.defineProperty(globalThis, 'chrome', {
  value: chromeMock,
  writable: true,
  configurable: true,
})

export function resetChromeStore() {
  for (const k of Object.keys(store)) delete store[k]
  for (const bus of Object.values(bookmarksEvents)) bus.clear()
  for (const bus of Object.values(storageEvents)) bus.clear()
  // 重置 vi.fn 的调用计数与自定义返回值，避免跨用例泄漏
  vi.clearAllMocks()
}

export function getEvents() {
  return bookmarksEvents
}

/**
 * getTree mock 的强类型视图。
 * 新版 @types/chrome 为 getTree 提供了 Promise/回调两个重载，vi.mocked 会选到
 * 回调签名（返回 void），使 mockResolvedValue 的类型退化为 void。
 * 测试统一通过该视图设置任意树形状。
 */
export const mockGetTree = chrome.bookmarks.getTree as unknown as {
  mockResolvedValue(value: unknown): void
  mockRejectedValueOnce(error: unknown): void
}

/**
 * permissions.request/contains mock 的强类型视图（新 @types/chrome 的重载
 * 会让 vi.mocked 推断出 void，测试无法 mockResolvedValue(false)）。
 */
export const mockPermissionRequest = chrome.permissions.request as unknown as {
  mockResolvedValueOnce(value: boolean): void
  mockResolvedValue(value: boolean): void
}

export const mockPermissionContains = chrome.permissions.contains as unknown as {
  mockResolvedValueOnce(value: boolean): void
  mockResolvedValue(value: boolean): void
}

export { storageEvents }
