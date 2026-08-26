import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBookmarksStore } from '../../src/stores/bookmarks'
import { resetChromeStore } from './setup'

const TREE = {
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: '书签栏',
      parentId: '0',
      children: [
        { id: 'b1', title: 'Google', url: 'https://google.com', parentId: '1' },
        { id: 'b2', title: 'GitHub', url: 'https://github.com', parentId: '1' },
        {
          id: 'd1',
          title: '工作',
          parentId: '1',
          children: [
            { id: 'b3', title: 'Docs', url: 'https://docs.example.com', parentId: 'd1' },
            { id: 'd2', title: '子目录', parentId: 'd1', children: [] },
          ],
        },
      ],
    },
  ],
}

async function loadStore() {
  vi.mocked(chrome.bookmarks.getTree).mockResolvedValue([TREE])
  const bookmarks = useBookmarksStore()
  await bookmarks.load()
  return bookmarks
}

describe('bookmarks store 事件对账（reconcile*）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
  })

  describe('reconcileCreated', () => {
    it('新节点：登记到父级 childIds', async () => {
      const bookmarks = await loadStore()
      bookmarks.reconcileCreated({ id: 'b4', parentId: '1', title: 'New', url: 'https://new.com', index: 1 })
      expect(bookmarks.bookmark('b4')).toBeDefined()
      expect(bookmarks.bookmark('b4')?.title).toBe('New')
      expect(bookmarks.childBookmarks('1')).toContain('b4')
    })

    it('新目录：初始化 childIds[新id] = []', async () => {
      const bookmarks = await loadStore()
      bookmarks.reconcileCreated({ id: 'd2', parentId: '1', title: '新目录' })
      expect(bookmarks.directory('d2')).toBeDefined()
      expect(bookmarks.childSubdirs('d1')).toBeDefined()
    })

    it('幂等：已存在节点不重复插入', async () => {
      const bookmarks = await loadStore()
      const before = bookmarks.childBookmarks('1').length
      bookmarks.reconcileCreated({ id: 'b1', parentId: '1', title: 'Google-renamed', url: 'https://google.com', index: 0 })
      expect(bookmarks.childBookmarks('1').length).toBe(before)
      expect(bookmarks.bookmark('b1')?.title).toBe('Google-renamed')
    })
  })

  describe('reconcileMoved', () => {
    it('跨目录移动：childIds 同步迁移', async () => {
      const bookmarks = await loadStore()
      bookmarks.reconcileMoved('b1', { parentId: 'd1', index: 0 })
      expect(bookmarks.childBookmarks('1')).toEqual(['b2'])
      expect(bookmarks.childBookmarks('d1')).toEqual(['b1', 'b3'])
    })
  })

  describe('reconcileRemoved', () => {
    it('删除书签：nodes 与 childIds 同步移除', async () => {
      const bookmarks = await loadStore()
      bookmarks.reconcileRemoved('b1')
      expect(bookmarks.bookmark('b1')).toBeNull()
      expect(bookmarks.childBookmarks('1')).toEqual(['b2'])
    })

    it('删除目录：连带子树清理', async () => {
      const bookmarks = await loadStore()
      bookmarks.reconcileRemoved('d1')
      expect(bookmarks.directory('d1')).toBeNull()
      expect(bookmarks.bookmark('b3')).toBeNull()
      expect(bookmarks.childSubdirs('1')).toEqual([])
    })
  })

  describe('reconcileChanged', () => {
    it('书签标题/URL 更新', async () => {
      const bookmarks = await loadStore()
      bookmarks.reconcileChanged('b1', { title: 'Google2', url: 'https://google2.com' })
      expect(bookmarks.bookmark('b1')?.title).toBe('Google2')
      expect(bookmarks.bookmark('b1')?.url).toBe('https://google2.com')
    })

    it('目录改名：重算子孙 path', async () => {
      const bookmarks = await loadStore()
      // path 语义为「父路径不含自身」；d2 在 d1 下，d2.path = d1 的全路径
      expect(bookmarks.directory('d2')?.path).toBe('书签栏/工作')
      bookmarks.reconcileChanged('d1', { title: '工作2' })
      expect(bookmarks.directory('d1')?.title).toBe('工作2')
      // d1 改名后子孙 d2 的 path 随之重算
      expect(bookmarks.directory('d2')?.path).toBe('书签栏/工作2')
    })
  })

  describe('幂等性：乐观更新与事件对账不冲突', () => {
    it('moveBookmark 后再 reconcileMoved 到同一位置无重复', async () => {
      vi.mocked(chrome.bookmarks.move).mockResolvedValue(undefined)
      const bookmarks = await loadStore()
      await bookmarks.moveBookmark('b1', { parentId: 'd1', index: 0 })
      // 事件回包到同一位置
      bookmarks.reconcileMoved('b1', { parentId: 'd1', index: 0 })
      expect(bookmarks.childBookmarks('d1')).toEqual(['b1', 'b3'])
      expect(bookmarks.childBookmarks('1')).toEqual(['b2'])
    })

    it('deleteBookmark 后 reconcileRemoved 无副作用', async () => {
      vi.mocked(chrome.bookmarks.remove).mockResolvedValue(undefined)
      const bookmarks = await loadStore()
      await bookmarks.deleteBookmark('b1')
      expect(bookmarks.bookmark('b1')).toBeNull()
      // 事件回包：已删除节点 no-op
      bookmarks.reconcileRemoved('b1')
      expect(bookmarks.bookmark('b1')).toBeNull()
      expect(bookmarks.childBookmarks('1')).toEqual(['b2'])
    })
  })
})
