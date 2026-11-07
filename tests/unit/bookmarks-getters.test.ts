import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBookmarksStore } from '../../src/stores/bookmarks'
import { mockGetTree, resetChromeStore } from './setup'

const TREE = {
  id: '0',
  title: '',
  children: [
    { id: '1', parentId: '0', title: '书签栏', children: [] },
    { id: '2', parentId: '0', title: '其他书签', children: [] },
    { id: '3', parentId: '0', title: '移动设备书签', children: [] },
  ],
}

describe('bookmarks getter 不递归', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
  })

  it('protectedDirIds / isProtectedDir / isUnwritableContainer 可正常求值', async () => {
    mockGetTree.mockResolvedValue([TREE])
    const bookmarks = useBookmarksStore()
    await bookmarks.load()
    expect(bookmarks.rootId).toBe('0')
    expect([...bookmarks.protectedDirIds]).toEqual(['1', '2'])
    expect(bookmarks.isProtectedDir('1')).toBe(true)
    expect(bookmarks.isProtectedDir('3')).toBe(false)
    expect(bookmarks.isUnwritableContainer('0')).toBe(true)
    expect(bookmarks.isUnwritableContainer('3')).toBe(false)
    expect([...bookmarks.isUnwritableContainerSet]).toEqual(['0'])
    expect(bookmarks.bookmarkBarId).toBe('1')
  })
})
