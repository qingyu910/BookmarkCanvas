import { describe, expect, it } from 'vitest'
import {
  bookmarkBarIdOf,
  flattenTree,
  protectedDirIdsOf,
  rootIdOf,
  unwritableContainerIdsOf,
  type BookmarkTree,
} from '../../src/lib/tree'

/** 现代 Chrome（134+）：带 folderType，根 0 -> 书签栏 1 / 其他书签 2 / 移动设备 3 */
const MODERN = {
  id: '0',
  parentId: undefined,
  title: '',
  children: [
    {
      id: '1',
      parentId: '0',
      title: '书签栏',
      folderType: 'bookmarks-bar',
      children: [{ id: 'b1', parentId: '1', title: 'A', url: 'https://a.example/' }],
    },
    { id: '2', parentId: '0', title: '其他书签', folderType: 'other', children: [] },
    {
      id: '3',
      parentId: '0',
      title: '移动设备书签',
      children: [{ id: 'd1', parentId: '3', title: '工作', children: [] }],
    },
  ],
}

/** 旧版 Chrome（无 folderType）：固定 id '1'='书签栏'、'2'='其他书签' */
const LEGACY = {
  id: '0',
  title: '',
  children: [
    { id: '1', parentId: '0', title: '书签栏', children: [] },
    { id: '2', parentId: '0', title: '其他书签', children: [] },
    { id: '3', parentId: '0', title: '移动设备书签', children: [] },
  ],
}

function modern(): BookmarkTree {
  return flattenTree(MODERN as never)
}

function legacy(): BookmarkTree {
  return flattenTree(LEGACY as never)
}

describe('文件夹保护判定', () => {
  it('flattenTree 透传 folderType 与 unmodifiable', () => {
    const t = flattenTree({
      id: '0',
      title: '',
      children: [
        { id: '1', parentId: '0', title: '书签栏', folderType: 'bookmarks-bar', children: [] },
        { id: 'x', parentId: '0', title: '受管', unmodifiable: 'managed', children: [] },
      ],
    } as never)
    expect(t.nodes['1'].folderType).toBe('bookmarks-bar')
    expect(t.nodes['x'].unmodifiable).toBe('managed')
  })

  it('现代 Chrome：书签栏与其他书签受保护，移动设备与普通目录不受保护', () => {
    const ids = protectedDirIdsOf(modern(), rootIdOf(modern()))
    expect(ids).toEqual(new Set(['1', '2']))
    expect(ids.has('3')).toBe(false)
    expect(ids.has('d1')).toBe(false)
  })

  it('旧版 Chrome（无 folderType）：用固定 id 1/2 兜底', () => {
    const ids = protectedDirIdsOf(legacy(), rootIdOf(legacy()))
    expect(ids).toEqual(new Set(['1', '2']))
    expect(ids.has('3')).toBe(false)
  })

  it('unmodifiable=managed 的目录始终受保护', () => {
    const t = flattenTree({
      id: '0',
      title: '',
      children: [
        { id: '1', parentId: '0', title: '书签栏', children: [] },
        { id: 'm', parentId: '0', title: '企业', unmodifiable: 'managed', children: [] },
      ],
    } as never)
    const ids = protectedDirIdsOf(t, rootIdOf(t))
    expect(ids.has('m')).toBe(true)
  })

  it('bookmarkBarIdOf：优先 folderType，其次根的第一个目录子级', () => {
    expect(bookmarkBarIdOf(modern(), rootIdOf(modern()))).toBe('1')
    expect(bookmarkBarIdOf(legacy(), rootIdOf(legacy()))).toBe('1')
    expect(bookmarkBarIdOf(modern(), null)).toBeNull()
  })

  it('不可写容器 = 根 + 受管目录（书签栏仍可写入）', () => {
    const t = flattenTree({
      id: '0',
      title: '',
      children: [
        { id: '1', parentId: '0', title: '书签栏', folderType: 'bookmarks-bar', children: [] },
        { id: '2', parentId: '0', title: '其他书签', folderType: 'other', children: [] },
        { id: 'm', parentId: '0', title: '企业', unmodifiable: 'managed', children: [] },
      ],
    } as never)
    const ids = unwritableContainerIdsOf(t, rootIdOf(t))
    expect(ids).toEqual(new Set(['0', 'm']))
  })
})
