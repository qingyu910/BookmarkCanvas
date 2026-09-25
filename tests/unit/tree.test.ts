import { describe, expect, it } from 'vitest'
import { flattenTree, rootIdOf } from '../../src/lib/tree'

/** 模拟 chrome.bookmarks.getTree 的嵌套结构（书签与子目录故意交错，验证混合顺序保留） */
const raw = {
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      parentId: '0',
      title: '书签栏',
      index: 0,
      children: [
        { id: 'b1', parentId: '1', title: '甲', url: 'https://a.example/', index: 2 },
        { id: 'd1', parentId: '1', title: '工作', index: 0, children: [] },
        { id: 'b2', parentId: '1', title: '乙', url: 'https://b.example/', index: 1 },
        { id: 'b0', parentId: '1', title: '丙', url: 'https://c.example/', index: 0 },
      ],
    },
    {
      id: '2',
      parentId: '0',
      title: '其他书签',
      index: 1,
      children: [
        { id: 'd2', parentId: '2', title: '阅读', index: 0, children: [
          { id: 'b3', parentId: 'd2', title: '丁', url: 'https://d.example/', index: 0 },
        ] },
      ],
    },
  ],
}

describe('flattenTree（F1，统一数据模型）', () => {
  const flat = flattenTree(raw as never)

  it('书签与目录共用一张 nodes 表', () => {
    expect(Object.keys(flat.nodes).sort()).toEqual(['0', '1', '2', 'b0', 'b1', 'b2', 'b3', 'd1', 'd2'])
  })

  it('书签 url 非空、目录 url 为 null', () => {
    expect(flat.nodes['b1'].url).toBe('https://a.example/')
    expect(flat.nodes['d1'].url).toBeNull()
    expect(flat.nodes['0'].url).toBeNull()
  })

  it('childIds 保留 chrome 原始混合顺序（不做书签/子目录拆分排序）', () => {
    expect(flat.childIds['0']).toEqual(['1', '2'])
    expect(flat.childIds['1']).toEqual(['b1', 'd1', 'b2', 'b0'])
    expect(flat.childIds['2']).toEqual(['d2'])
    expect(flat.childIds['d2']).toEqual(['b3'])
  })

  it('记录 parentId 与统一 index（= chrome API index）', () => {
    expect(flat.nodes['b1'].parentId).toBe('1')
    expect(flat.nodes['b1'].index).toBe(2)
    expect(flat.nodes['d1'].parentId).toBe('1')
    expect(flat.nodes['0'].parentId).toBeNull()
  })

  it('目录 path 不含自身名（父路径）；书签 path 恒为空', () => {
    expect(flat.nodes['1'].path).toBe('')
    expect(flat.nodes['d1'].path).toBe('书签栏')
    expect(flat.nodes['d2'].path).toBe('其他书签')
    expect(flat.nodes['b1'].path).toBe('')
  })

  it('根节点识别（parentId 为 null）', () => {
    expect(rootIdOf(flat)).toBe('0')
  })

  it('dateAdded 透传 chrome 原始值，缺失时容错为 0', () => {
    const withDates = flattenTree({
      id: '0',
      title: '',
      dateAdded: 100,
      children: [
        { id: 'b1', title: '甲', url: 'https://a.example/', dateAdded: 300 },
        { id: 'd1', title: '工作', dateAdded: 200, children: [] },
      ],
    } as never)
    expect(withDates.nodes['b1'].dateAdded).toBe(300)
    expect(withDates.nodes['d1'].dateAdded).toBe(200)
    // 既有样本无 dateAdded 字段，不抛错且为 0
    expect(flat.nodes['b1'].dateAdded).toBe(0)
  })
})
