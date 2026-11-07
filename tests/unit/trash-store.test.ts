import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBookmarksStore } from '../../src/stores/bookmarks'
import { useTrashStore } from '../../src/stores/trash'
import { mockGetTree, resetChromeStore } from './setup'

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
      ],
    },
  ],
}

describe('trash store：恢复与失败回滚', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
    vi.clearAllMocks()
  })

  async function setup() {
    mockGetTree.mockResolvedValue([TREE])
    const bookmarks = useBookmarksStore()
    await bookmarks.load()
    const trash = useTrashStore()
    return { bookmarks, trash }
  }

  it('原父失效时恢复到书签栏（而不是不可写的根）', async () => {
    const { trash } = await setup()
    const entryId = trash.capture({
      originParentId: 'gone',
      originIndex: 0,
      subtree: { title: 'D', url: 'https://d.example/' },
    })
    await trash.restore(entryId)
    expect(chrome.bookmarks.create).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: '1', url: 'https://d.example/' }),
    )
    expect(chrome.bookmarks.create).not.toHaveBeenCalledWith(
      expect.objectContaining({ parentId: '0' }),
    )
  })

  it('恢复中途失败：逆序删除本轮已创建节点，条目保留供重试', async () => {
    const { trash } = await setup()
    const entryId = trash.capture({
      originParentId: '1',
      originIndex: 0,
      subtree: {
        title: '目录',
        url: null,
        children: [
          { title: 'A', url: 'https://a.example/' },
          { title: 'B', url: 'https://b.example/' },
        ],
      },
    })

    const created = ['new-dir', 'new-a']
    vi.mocked(chrome.bookmarks.create).mockImplementation(async () => {
      const id = created.shift()
      if (!id) throw new Error('boom') // 第三个节点（B）创建失败
      return { id, parentId: '1', title: '' } as chrome.bookmarks.BookmarkTreeNode
    })

    const ok = await trash.restore(entryId)
    expect(ok).toBe(false)
    // 逆序清理（先删子节点再删父）且不误删已有书签
    expect(vi.mocked(chrome.bookmarks.removeTree).mock.calls.map((c) => c[0])).toEqual([
      'new-a',
      'new-dir',
    ])
    // 条目仍在，可重试
    expect(trash.entries.some((x) => x.id === entryId)).toBe(true)
  })
})
