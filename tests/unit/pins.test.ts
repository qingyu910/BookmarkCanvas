import { beforeEach, describe, expect, it } from 'vitest'
import { isReactive } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { normalizePins, sanitizePins, togglePin } from '../../src/lib/pins'
import { useBookmarksStore } from '../../src/stores/bookmarks'
import { usePinsStore } from '../../src/stores/pins'
import { resetChromeStore, storageEvents, mockGetTree } from './setup'
import type { BookmarkTree } from '../../src/lib/tree'

/** 最小树：根 0 -> 书签栏 1 -> b1/b2 + 目录 d1（无书签） */
const TREE = {
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: '书签栏',
      parentId: '0',
      children: [
        { id: 'b1', title: '甲', url: 'https://a.example/', parentId: '1', dateAdded: 100 },
        { id: 'b2', title: '乙', url: 'https://b.example/', parentId: '1', dateAdded: 200 },
        { id: 'd1', title: '工作', parentId: '1', children: [] },
      ],
    },
  ],
}

const MINI_TREE: BookmarkTree = {
  nodes: {
    b1: { id: 'b1', parentId: '1', title: '甲', url: 'https://a.example/', index: 0, path: '', dateAdded: 1 },
    d1: { id: 'd1', parentId: '1', title: '工作', url: null, index: 1, path: '书签栏', dateAdded: 2 },
  },
  childIds: { '1': ['b1', 'd1'] },
}

describe('pins 纯逻辑', () => {
  it('normalizePins：非法输入返回空数组', () => {
    expect(normalizePins(null)).toEqual([])
    expect(normalizePins(undefined)).toEqual([])
    expect(normalizePins('b1')).toEqual([])
    expect(normalizePins({ a: 'b1' })).toEqual([])
  })

  it('normalizePins：过滤非字符串/空串，去重保序', () => {
    expect(normalizePins(['b2', 1, '', 'b1', 'b2', null, 'b1'])).toEqual(['b2', 'b1'])
  })

  it('normalizePins：兼容 chrome.storage 把 Proxy 数组存成的数字键对象', () => {
    expect(normalizePins({ 1: 'b2', 0: 'b1' })).toEqual(['b1', 'b2'])
    expect(normalizePins({ 0: 'b1', 1: 3, 2: '', 3: 'b1' })).toEqual(['b1'])
  })

  it('togglePin：未固定追加到末尾，已固定移除，不改入参', () => {
    const base = ['b1', 'b2']
    expect(togglePin(base, 'b3')).toEqual(['b1', 'b2', 'b3'])
    expect(togglePin(base, 'b1')).toEqual(['b2'])
    expect(base).toEqual(['b1', 'b2'])
  })

  it('sanitizePins：剔除树中不存在或非书签（目录）的 id，保序', () => {
    expect(sanitizePins(['d1', 'gone', 'b1'], MINI_TREE)).toEqual(['b1'])
  })
})

describe('pins store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
  })

  async function load() {
    mockGetTree.mockResolvedValue([TREE])
    const bookmarks = useBookmarksStore()
    await bookmarks.load()
    return bookmarks
  }

  it('load：读取 fb_pins 并归一', async () => {
    await load()
    chrome.storage.local.set({ fb_pins: ['b2', 'x', 'b2', 3] }, () => {})
    const pins = usePinsStore()
    await pins.load()
    expect(pins.ids).toEqual(['b2', 'x'])
    expect(pins.loaded).toBe(true)
  })

  it('load：从旧版损坏的数字键对象恢复固定项', async () => {
    await load()
    chrome.storage.local.set({ fb_pins: { 0: 'b2', 1: 'b1' } }, () => {})
    const pins = usePinsStore()
    await pins.load()
    expect(pins.ids).toEqual(['b2', 'b1'])
  })

  it('toggle：写入 storage 的是普通数组（Proxy 会被 chrome.storage 存成对象）', async () => {
    await load()
    const pins = usePinsStore()
    await pins.toggle('b1')
    const saved = await new Promise<unknown>((resolve) => {
      chrome.storage.local.get('fb_pins', (r) => resolve((r as Record<string, unknown>).fb_pins))
    })
    expect(Array.isArray(saved)).toBe(true)
    expect(isReactive(saved)).toBe(false)
    expect(saved).toEqual(['b1'])
  })

  it('toggle：切固定/取消并持久化；has/pinned 跟随树对账', async () => {
    await load()
    const pins = usePinsStore()
    expect(await pins.toggle('b1')).toBe(true)
    expect(await pins.toggle('b2')).toBe(true)
    expect(pins.ids).toEqual(['b1', 'b2'])
    expect(pins.pinned.map((n) => n.id)).toEqual(['b1', 'b2'])
    expect(await pins.toggle('b1')).toBe(false)
    expect(pins.ids).toEqual(['b2'])
    // 回收站快照外真删（事件对账）后 pinned 自动剔除
    useBookmarksStore().reconcileRemoved('b2')
    expect(pins.pinned.map((n) => n.id)).toEqual([])
    expect(pins.ids).toEqual(['b2']) // 存储仍保留，等下次 sanitize/写入时清
  })

  it('toggle 前未 load：自动先读盘再切换（保留已固定项）', async () => {
    await load()
    chrome.storage.local.set({ fb_pins: ['b1'] }, () => {})
    const pins = usePinsStore()
    expect(await pins.toggle('b2')).toBe(true)
    expect(pins.ids).toEqual(['b1', 'b2'])
  })

  it('attachStorageListener：跨页面 storage 变更对账', async () => {
    await load()
    const pins = usePinsStore()
    const detach = pins.attachStorageListener()
    storageEvents.onChanged.emit({ fb_pins: { newValue: ['b2', 'b1'] } }, 'local')
    expect(pins.ids).toEqual(['b2', 'b1'])
    storageEvents.onChanged.emit({ other: { newValue: 1 } }, 'local')
    expect(pins.ids).toEqual(['b2', 'b1'])
    storageEvents.onChanged.emit({ fb_pins: { newValue: ['b1'] } }, 'sync')
    expect(pins.ids).toEqual(['b2', 'b1'])
    detach()
  })
})
