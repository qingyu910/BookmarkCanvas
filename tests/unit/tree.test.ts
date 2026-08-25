import { describe, expect, it } from 'vitest'
import { flattenTree, rootIdOf } from '../../src/lib/tree'

/** 模拟 chrome.bookmarks.getTree 的嵌套结构（顺序故意打乱以验证 B2 排序） */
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

describe('flattenTree（F1/B2）', () => {
  const flat = flattenTree(raw as never)

  it('收集所有目录与书签', () => {
    expect(Object.keys(flat.directories).sort()).toEqual(['0', '1', '2', 'd1', 'd2'])
    expect(Object.keys(flat.bookmarks).sort()).toEqual(['b0', 'b1', 'b2', 'b3'])
  })

  it('目录内书签按真实 index 排序（b0,b2,b1）', () => {
    expect(flat.childBookmarkIds['1']).toEqual(['b0', 'b2', 'b1'])
  })

  it('子目录 id 列表正确', () => {
    expect(flat.childSubdirIds['1']).toEqual(['d1'])
    expect(flat.childSubdirIds['2']).toEqual(['d2'])
  })

  it('目录 path 不含自身名（父路径）', () => {
    expect(flat.directories['1'].path).toBe('')
    expect(flat.directories['d1'].path).toBe('书签栏')
    expect(flat.directories['d2'].path).toBe('其他书签')
  })

  it('根节点识别（parentId 为空）', () => {
    expect(rootIdOf(flat)).toBe('0')
  })
})
