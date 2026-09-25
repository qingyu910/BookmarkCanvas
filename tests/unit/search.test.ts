import { describe, expect, it } from 'vitest'
import type { BookmarkNode, BookmarkTree } from '../../src/lib/tree'
import { searchBookmarks } from '../../src/lib/search'

function buildTree(
  spec: [string, string | null, boolean][],
  titles: Record<string, string> = {},
  urls: Record<string, string> = {},
): BookmarkTree {
  const nodes: Record<string, BookmarkNode> = {}
  const childIds: Record<string, string[]> = {}
  for (const [id, parentId, isDir] of spec) {
    nodes[id] = {
      id, parentId,
      title: titles[id] ?? id,
      url: isDir ? null : (urls[id] ?? 'https://example.com'),
      index: 0, path: '', dateAdded: 0,
    }
  }
  for (const [id, parentId] of spec) {
    if (parentId === null) continue
    ;(childIds[parentId] ??= []).push(id)
  }
  return { nodes, childIds }
}

describe('searchBookmarks', () => {
  const root = 'r'
  //      r
  //     / \
  //   d1   d2
  //   |    |
  //   b1   b2
  const tree = buildTree(
    [
      [root, null, true],
      ['d1', root, true], ['b1', 'd1', false],
      ['d2', root, true], ['b2', 'd2', false],
    ],
    { d1: '前端', d2: '后端', b1: 'Vue 官网', b2: 'vuex' },
    { b1: 'https://vuejs.org', b2: 'https://vuex.vuejs.org' },
  )

  it('空查询返回空数组', () => {
    expect(searchBookmarks(tree, root, '')).toEqual([])
    expect(searchBookmarks(tree, root, '   ')).toEqual([])
  })

  it('标题匹配（大小写不敏感）', () => {
    expect(searchBookmarks(tree, root, 'VUE')).toEqual(['b1', 'b2'])
  })

  it('URL 匹配', () => {
    expect(searchBookmarks(tree, root, 'vuejs.org')).toEqual(['b1', 'b2'])
  })

  it('目录名不参与匹配（只搜书签）', () => {
    expect(searchBookmarks(tree, root, '前端')).toEqual([])
  })

  it('DFS 先序：先 d1 子树后 d2 子树', () => {
    expect(searchBookmarks(tree, root, 'v')).toEqual(['b1', 'b2'])
  })

  it('无匹配返回空数组', () => {
    expect(searchBookmarks(tree, root, 'react')).toEqual([])
  })
})
