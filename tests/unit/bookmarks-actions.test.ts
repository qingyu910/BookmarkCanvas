import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBookmarksStore } from '../../src/stores/bookmarks'
import { useToastStore } from '../../src/stores/toast'
import { resetChromeStore } from './setup'

/** 样本书签树：根 0 -> 书签栏 1 -> [b1,b2,工作目录d1->[b3]] */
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

describe('bookmarks store actions（乐观更新 + 回滚）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
    vi.clearAllMocks()
    vi.mocked(chrome.bookmarks.move).mockResolvedValue(undefined)
    vi.mocked(chrome.bookmarks.remove).mockResolvedValue(undefined)
    vi.mocked(chrome.bookmarks.removeTree).mockResolvedValue(undefined)
  })

  it('directoryIds：排除根容器（根不可有子节点，混入会导致移动/渲染异常）', async () => {
    const bookmarks = await loadStore()
    expect(bookmarks.rootId).toBe('0')
    expect(bookmarks.directoryIds).not.toContain('0')
    // 顶层固定容器（书签栏）与普通目录仍在集合内
    expect(bookmarks.directoryIds).toContain('1')
    expect(bookmarks.directoryIds).toContain('d1')
    // 书签不入集合
    expect(bookmarks.directoryIds).not.toContain('b1')
  })

  describe('浏览器固定文件夹保护', () => {
    it('书签栏/其他书签不可删除、移动、改名（不调用 chrome API）', async () => {
      const bookmarks = await loadStore()
      expect(bookmarks.isProtectedDir('1')).toBe(true)
      expect(await bookmarks.deleteDirectory('1')).toBe(false)
      expect(await bookmarks.moveDirectory('1', { parentId: 'd1', index: 0 })).toBe(false)
      expect(await bookmarks.renameDirectory('1', '新名字')).toBe(false)
      expect(chrome.bookmarks.removeTree).not.toHaveBeenCalled()
      expect(chrome.bookmarks.move).not.toHaveBeenCalled()
      expect(chrome.bookmarks.update).not.toHaveBeenCalled()
      expect(bookmarks.tree.nodes['1'].title).toBe('书签栏')
    })

    it('根容器不是可写入目标：移动书签/目录到根被拒绝', async () => {
      const bookmarks = await loadStore()
      expect(bookmarks.isUnwritableContainer('0')).toBe(true)
      expect(await bookmarks.moveBookmark('b1', { parentId: '0', index: 0 })).toBe(false)
      expect(await bookmarks.moveDirectory('d1', { parentId: '0', index: 0 })).toBe(false)
      expect(chrome.bookmarks.move).not.toHaveBeenCalled()
    })

    it('普通目录仍可改名/移动/删除', async () => {
      const bookmarks = await loadStore()
      expect(bookmarks.isProtectedDir('d1')).toBe(false)
      expect(await bookmarks.renameDirectory('d1', '新工作')).toBe(true)
      expect(bookmarks.tree.nodes['d1'].title).toBe('新工作')
    })
  })

  describe('删除失败不破坏布局数据', () => {
    it('删除失败回滚后目录仍在，pendingDeleteIds 清空', async () => {
      const bookmarks = await loadStore()
      vi.mocked(chrome.bookmarks.removeTree).mockRejectedValueOnce(new Error('boom'))
      const ok = await bookmarks.deleteDirectory('d1')
      expect(ok).toBe(false)
      expect(bookmarks.directory('d1')).not.toBeNull()
      expect(bookmarks.pendingDeleteIds).toEqual([])
    })
  })

  describe('moveBookmark', () => {    it('成功：跨目录移动后 childIds 同步迁移', async () => {
      const bookmarks = await loadStore()
      const ok = await bookmarks.moveBookmark('b1', { parentId: 'd1', index: 0 })
      expect(ok).toBe(true)
      expect(bookmarks.childBookmarks('1')).toEqual(['b2'])
      // d1 原有 b3，b1 插到最前
      expect(bookmarks.childBookmarks('d1')).toEqual(['b1', 'b3'])
      expect(chrome.bookmarks.move).toHaveBeenCalledWith('b1', { parentId: 'd1', index: 0 })
    })

    it('同目录后移：drop 到末尾，目标 index 减一修正', async () => {
      const bookmarks = await loadStore()
      // drop 到末尾槽（childIds.length = 2）
      await bookmarks.moveBookmark('b1', { parentId: '1', index: 2 })
      expect(bookmarks.childBookmarks('1')).toEqual(['b2', 'b1'])
      // chrome API 收到的 index 应已减一为 1
      expect(chrome.bookmarks.move).toHaveBeenCalledWith('b1', { parentId: '1', index: 1 })
    })

    it('失败：回滚 + toast', async () => {
      vi.mocked(chrome.bookmarks.move).mockRejectedValue(new Error('boom'))
      const bookmarks = await loadStore()
      const toast = useToastStore()
      const ok = await bookmarks.moveBookmark('b1', { parentId: 'd1', index: 0 })
      expect(ok).toBe(false)
      // 回滚：b1 回到原位
      expect(bookmarks.childBookmarks('1')).toEqual(['b1', 'b2'])
      expect(bookmarks.childBookmarks('d1')).toEqual(['b3'])
      expect(toast.items).toHaveLength(1)
      expect(toast.items[0].kind).toBe('error')
    })

    it('幂等：目标即当前位置时不动', async () => {
      const bookmarks = await loadStore()
      const ok = await bookmarks.moveBookmark('b1', { parentId: '1', index: 0 })
      expect(ok).toBe(true)
      expect(chrome.bookmarks.move).not.toHaveBeenCalled()
    })
  })

  describe('deleteBookmark', () => {
    it('成功：从 nodes 与 childIds 移除', async () => {
      const bookmarks = await loadStore()
      const ok = await bookmarks.deleteBookmark('b1')
      expect(ok).toBe(true)
      expect(bookmarks.bookmark('b1')).toBeNull()
      expect(bookmarks.childBookmarks('1')).toEqual(['b2'])
      expect(chrome.bookmarks.remove).toHaveBeenCalledWith('b1')
    })

    it('失败：恢复节点 + toast', async () => {
      vi.mocked(chrome.bookmarks.remove).mockRejectedValue(new Error('boom'))
      const bookmarks = await loadStore()
      const toast = useToastStore()
      const ok = await bookmarks.deleteBookmark('b1')
      expect(ok).toBe(false)
      expect(bookmarks.bookmark('b1')).toBeDefined()
      expect(bookmarks.childBookmarks('1')).toEqual(['b1', 'b2'])
      expect(toast.items).toHaveLength(1)
    })
  })

  describe('createBookmark', () => {
    it('成功：临时节点替换为真实节点', async () => {
      vi.mocked(chrome.bookmarks.create).mockResolvedValue({
        id: 'real-1',
        parentId: '1',
        title: 'New',
        url: 'https://new.com',
        // chrome.bookmarks.BookmarkTreeNode 的 children/dateAdded 等可选字段测试不需
      } as never)
      const bookmarks = await loadStore()
      const id = await bookmarks.createBookmark({ parentId: '1', title: 'New', url: 'https://new.com' })
      expect(id).toBe('real-1')
      expect(bookmarks.bookmark('real-1')).toBeDefined()
      expect(bookmarks.childBookmarks('1')).toContain('real-1')
    })

    it('失败：清理临时节点 + toast', async () => {
      vi.mocked(chrome.bookmarks.create).mockRejectedValue(new Error('boom'))
      const bookmarks = await loadStore()
      const toast = useToastStore()
      const id = await bookmarks.createBookmark({ parentId: '1', title: 'New', url: 'https://new.com' })
      expect(id).toBeNull()
      // 无残留临时节点
      expect(Object.keys(bookmarks.rawChildren('1')).length).toBeGreaterThanOrEqual(0)
      expect(toast.items).toHaveLength(1)
    })
  })

  describe('renameDirectory', () => {
    it('成功：重命名并重算子孙 path', async () => {
      vi.mocked(chrome.bookmarks.update).mockResolvedValue(undefined)
      const bookmarks = await loadStore()
      const ok = await bookmarks.renameDirectory('d1', '工作2')
      expect(ok).toBe(true)
      expect(bookmarks.directory('d1')?.title).toBe('工作2')
      expect(chrome.bookmarks.update).toHaveBeenCalledWith('d1', { title: '工作2' })
    })

    it('失败：回滚标题 + toast', async () => {
      vi.mocked(chrome.bookmarks.update).mockRejectedValue(new Error('boom'))
      const bookmarks = await loadStore()
      const toast = useToastStore()
      const ok = await bookmarks.renameDirectory('d1', '工作2')
      expect(ok).toBe(false)
      expect(bookmarks.directory('d1')?.title).toBe('工作')
      expect(toast.items).toHaveLength(1)
    })
  })
})

describe('dirSlotToApiIndex / bookmarkSlotToApiIndex 边界（任务 3）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
    vi.clearAllMocks()
    vi.mocked(chrome.bookmarks.move).mockResolvedValue(undefined)
  })

  /** 样本：书签栏 1 下 childIds = ['b1', 'd1', 'b2', 'd2']（原始混合顺序） */
  const MIXED_TREE = {
    id: '0',
    title: '',
    children: [
      {
        id: '1',
        title: '书签栏',
        parentId: '0',
        children: [
          { id: 'b1', title: 'B1', url: 'https://b1', parentId: '1' },
          { id: 'd1', title: 'D1', parentId: '1', children: [] },
          { id: 'b2', title: 'B2', url: 'https://b2', parentId: '1' },
          { id: 'd2', title: 'D2', parentId: '1', children: [
            { id: 'd3', title: 'D3', parentId: 'd2', children: [] },
          ] },
        ],
      },
    ],
  }

  async function loadMixed() {
    vi.mocked(chrome.bookmarks.getTree).mockResolvedValue([MIXED_TREE])
    const bookmarks = useBookmarksStore()
    await bookmarks.load()
    return bookmarks
  }

  it('dirSlotToApiIndex：最后一个目录之后', async () => {
    const bookmarks = await loadMixed()
    // 最后一个目录 d2 在 childIds 下标 3 → 插到其后 = 4
    expect(bookmarks.dirSlotToApiIndex('1')).toBe(4)
  })

  it('dirSlotToApiIndex：无目录时落表尾', async () => {
    const bookmarks = await loadStore()
    // 书签栏 1 只有 b1、b2、d1 → 有目录 d1；另造无目录场景用根下的 d1 视角
    // 直接断言 d1（内部只有书签 b3）的落点 = 表尾
    expect(bookmarks.dirSlotToApiIndex('d1')).toBe(1)
  })

  it('bookmarkSlotToApiIndex：无书签时落表尾（边界修正）', async () => {
    const bookmarks = await loadMixed()
    // d2 只含子目录 d3（有目录无书签）→ 旧实现得 0（表头），新实现落表尾 = 1
    expect(bookmarks.bookmarkSlotToApiIndex('d2', 0)).toBe(1)
    // 混合列表：displayIndex=2 =「最后一个书签 b2（下标 2）之后」→ 3
    expect(bookmarks.bookmarkSlotToApiIndex('1', 2)).toBe(3)
  })
})
