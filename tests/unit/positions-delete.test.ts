import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBookmarksStore } from '../../src/stores/bookmarks'
import { usePositionsStore } from '../../src/stores/positions'
import { resetChromeStore } from './setup'

/** 根 0 -> 书签栏 1 -> [b1, 工作 d1, 阅读 d2] */
const TREE = {
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: '书签栏',
      parentId: '0',
      children: [
        { id: 'b1', title: 'A', url: 'https://a.example/', parentId: '1' },
        { id: 'd1', title: '工作', parentId: '1', children: [] },
        { id: 'd2', title: '阅读', parentId: '1', children: [] },
      ],
    },
  ],
}

function seedPositions() {
  const positions = usePositionsStore()
  positions.positions = {
    '1': { x: 0, y: 0 },
    d1: { x: 360, y: 0 },
    d2: { x: 720, y: 0 },
  }
  positions.loaded = true
}

describe('positions 与删除失败的一致性', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
    vi.clearAllMocks()
  })

  async function load() {
    vi.mocked(chrome.bookmarks.getTree).mockResolvedValue([TREE])
    const bookmarks = useBookmarksStore()
    await bookmarks.load()
    return bookmarks
  }

  it('删除进行中同步位置时不剪枝（失败回滚后布局保持原样）', async () => {
    const bookmarks = await load()
    seedPositions()
    const positions = usePositionsStore()

    vi.mocked(chrome.bookmarks.removeTree).mockRejectedValueOnce(new Error('boom'))
    const pending = bookmarks.deleteDirectory('d1')
    // 乐观删除已发生：d1 不在树中，但删除中集合应保留它
    expect(bookmarks.directory('d1')).toBeNull()
    expect(bookmarks.pendingDeleteIds).toContain('d1')
    positions.syncToLiveDirs()
    expect(positions.positions.d1).toEqual({ x: 360, y: 0 })

    await pending
    // 回滚后位置仍在
    expect(positions.positions.d1).toEqual({ x: 360, y: 0 })
    expect(positions.positions.d2).toEqual({ x: 720, y: 0 })
  })

  it('删除成功后再同步位置才清理条目', async () => {
    const bookmarks = await load()
    seedPositions()
    const positions = usePositionsStore()
    vi.mocked(chrome.bookmarks.removeTree).mockResolvedValueOnce(undefined)

    await bookmarks.deleteDirectory('d1')
    expect(bookmarks.pendingDeleteIds).toEqual([])
    positions.syncToLiveDirs()
    expect(positions.positions.d1).toBeUndefined()
    expect(positions.positions.d2).toEqual({ x: 720, y: 0 })
  })
})
