import { describe, expect, it } from 'vitest'
import type { BookmarkNode, BookmarkTree } from '../../src/lib/tree'
import { collectEmptyDirs } from '../../src/lib/cleanup'

/** 测试建树工具：spec 为 [id, parentId, isDir] 列表，按数组序登记 childIds */
function buildTree(spec: [string, string | null, boolean][]): BookmarkTree {
  const nodes: Record<string, BookmarkNode> = {}
  const childIds: Record<string, string[]> = {}
  for (const [id, parentId, isDir] of spec) {
    nodes[id] = { id, parentId, title: id, url: isDir ? null : 'https://example.com', index: 0, path: '', dateAdded: 0 }
  }
  for (const [id, parentId] of spec) {
    if (parentId === null) continue // 根不登记到任何 childIds
    ;(childIds[parentId] ??= []).push(id)
  }
  return { nodes, childIds }
}

describe('collectEmptyDirs', () => {
  const root = 'r'
  //      r
  //     / \
  //   d1   d2
  //   |    |\
  //   b1   d3 d4
  //        |   \
  //        b2   d5
  it('级联：内容全为可清空目录的目录也算空（B 案语义）', () => {
    const tree = buildTree([
      [root, null, true],
      ['d1', root, true], ['b1', 'd1', false],
      ['d2', root, true], ['d3', 'd2', true], ['b2', 'd3', false],
      ['d4', 'd2', true], ['d5', 'd4', true],
    ])
    // d3(含 b2) 非空 → d2 不清；d4 只收最外层（d5 随 removeTree 级联带走）；d1 含书签不清
    expect(collectEmptyDirs(tree, root).sort()).toEqual(['d4'])
  })

  it('根与根的直接子目录永不参与（J1 豁免）', () => {
    const tree = buildTree([
      [root, null, true],
      ['bookmarks_bar', root, true],
      ['other', root, true],
    ])
    // 根的直接子级即便为空也不清除
    expect(collectEmptyDirs(tree, root)).toEqual([])
  })

  it('混合内容（含书签 + 非空子目录）不清', () => {
    const tree = buildTree([
      [root, null, true],
      ['d1', root, true], ['b1', 'd1', false],
      ['d2', 'd1', true], ['b2', 'd2', false],
    ])
    expect(collectEmptyDirs(tree, root)).toEqual([])
  })

  it('返回最外层集合（DFS 先序，父先于子）', () => {
    const tree = buildTree([
      [root, null, true],
      ['bar', root, true], // 根直接子级 = 固定容器（豁免自身）
      ['d1', 'bar', true], // 固定容器下的用户空壳链
      ['d2', 'd1', true],
      ['d3', 'bar', true],
    ])
    // d1 可级联带走 d2，只收最外层：d1、d3；bar 本身豁免
    expect(collectEmptyDirs(tree, root)).toEqual(['d1', 'd3'])
  })
})
