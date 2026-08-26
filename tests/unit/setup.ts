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

const store: Record<string, unknown> = {}

const chromeMock = {
  bookmarks: {
    getTree: vi.fn(async () => []),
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
  },
  runtime: {
    lastError: null as unknown,
    id: 'test-extension-id',
    getURL: vi.fn((p: string) => `chrome-extension://test-id/${p}`),
  },
  tabs: {
    create: vi.fn(),
  },
}

// 暴露给 store 层访问的事件总线，便于测试直接触发 onCreated/onMoved/...
;(chromeMock as unknown as { __events: typeof bookmarksEvents }).__events = bookmarksEvents

Object.defineProperty(globalThis, 'chrome', {
  value: chromeMock,
  writable: true,
  configurable: true,
})

export function resetChromeStore() {
  for (const k of Object.keys(store)) delete store[k]
  for (const bus of Object.values(bookmarksEvents)) bus.clear()
}

export function getEvents() {
  return bookmarksEvents
}
