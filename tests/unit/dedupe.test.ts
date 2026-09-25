import { describe, expect, it } from 'vitest'
import {
  buildNormalizedKeySet,
  findDuplicates,
  normalizeUrl,
  pickKeepId,
} from '../../src/lib/dedupe'
import { flattenTree, type BookmarkTree } from '../../src/lib/tree'

/** 构造测试树：children 数组顺序即 chrome 原始顺序 */
function makeTree(spec: unknown): BookmarkTree {
  return flattenTree(spec as never)
}

const TREE = makeTree({
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: '书签栏',
      parentId: '0',
      children: [
        { id: 'b1', title: '甲', url: 'https://a.example/', parentId: '1', dateAdded: 100 },
        { id: 'b2', title: '甲（重复）', url: 'https://a.example', parentId: '1', dateAdded: 200 },
        { id: 'd1', title: '工作', parentId: '1', children: [
          { id: 'b3', title: '甲（深层）', url: 'HTTP://A.EXAMPLE/', parentId: 'd1', dateAdded: 50 },
          { id: 'b4', title: '乙', url: 'https://b.example/path', parentId: 'd1', dateAdded: 60 },
        ] },
        { id: 'b5', title: '乙（重复）', url: 'https://b.example/path/', parentId: '1', dateAdded: 70 },
        { id: 'b6', title: '丙', url: 'https://c.example/unique', parentId: '1', dateAdded: 80 },
      ],
    },
  ],
})

describe('normalizeUrl（K1 归一化）', () => {
  it('NFKC 归一 + trim', () => {
    expect(normalizeUrl('  https://a.example  ')).toBe('https://a.example')
    // 全角冒号不会被协议正则命中，但 NFKC 会把ＡＢＣ转 ABC
    expect(normalizeUrl('https://ＡＢＣ.example')).toBe('https://abc.example')
  })

  it('http/https 统一为 https 前缀比较形式，大小写不敏感', () => {
    expect(normalizeUrl('HTTP://A.EXAMPLE/')).toBe('https://a.example')
    expect(normalizeUrl('https://A.example')).toBe(normalizeUrl('http://a.example'))
  })

  it('去尾部斜杠（含根斜杠与多重尾斜杠）', () => {
    expect(normalizeUrl('https://a.example/')).toBe('https://a.example')
    expect(normalizeUrl('https://b.example/path///')).toBe('https://b.example/path')
  })

  it('非协议 URL 保留原样（仅 trim/归一/尾斜杠）', () => {
    expect(normalizeUrl('chrome://extensions/')).toBe('chrome://extensions')
    expect(normalizeUrl('ftp://x.example/a')).toBe('ftp://x.example/a')
  })

  it('空串/非字符串返回 null', () => {
    expect(normalizeUrl('')).toBeNull()
    expect(normalizeUrl('   ')).toBeNull()
    expect(normalizeUrl(undefined as never)).toBeNull()
  })
})

describe('findDuplicates（K2 分组）', () => {
  it('归一后相同的 URL 归为一组，组内按 DFS 先序', () => {
    const groups = findDuplicates(TREE)
    // b1/b2/b3 一组；b4/b5 一组；b6 唯一不成组
    expect(groups).toHaveLength(2)

    const g1 = groups[0]
    expect(g1.key).toBe('https://a.example')
    expect(g1.members.map((m) => m.id)).toEqual(['b1', 'b2', 'b3'])
    expect(g1.url).toBe('https://a.example/')

    const g2 = groups[1]
    expect(g2.members.map((m) => m.id)).toEqual(['b4', 'b5'])
  })

  it('成员携带所在目录路径（父路径/父名）', () => {
    const groups = findDuplicates(TREE)
    const byId = new Map(groups[0].members.map((m) => [m.id, m]))
    expect(byId.get('b1')?.path).toBe('书签栏')
    expect(byId.get('b3')?.path).toBe('书签栏/工作')
  })

  it('无重复时返回空数组', () => {
    const unique = makeTree({
      id: '0',
      title: '',
      children: [
        { id: '1', title: '书签栏', parentId: '0', children: [
          { id: 'x1', title: '甲', url: 'https://x.example/', parentId: '1' },
          { id: 'x2', title: '乙', url: 'https://y.example/', parentId: '1' },
        ] },
      ],
    })
    expect(findDuplicates(unique)).toEqual([])
  })

  it('组间按首个成员 DFS 序排列', () => {
    const groups = findDuplicates(TREE)
    expect(groups[0].members[0].id).toBe('b1')
    expect(groups[1].members[0].id).toBe('b4')
  })
})

describe('保留策略（K3 pickKeepId）', () => {
  const groups = findDuplicates(TREE)
  const g1 = groups[0]

  it('first：保留 DFS 首个', () => {
    expect(pickKeepId(g1.members, 'first')).toBe('b1')
    expect(groups[0].keepId).toBe('b1') // 默认策略
  })

  it('latest：保留 dateAdded 最新（b2=200）', () => {
    expect(pickKeepId(g1.members, 'latest')).toBe('b2')
  })

  it('latest 平局取 DFS 序小者', () => {
    const tied = [
      { id: 'p', title: '', url: '', path: '', dateAdded: 100, order: 1 },
      { id: 'q', title: '', url: '', path: '', dateAdded: 100, order: 0 },
    ]
    expect(pickKeepId(tied, 'latest')).toBe('q')
  })
})

describe('buildNormalizedKeySet（L4 导入预检）', () => {
  it('收集全树书签的归一 URL 键', () => {
    const keys = buildNormalizedKeySet(TREE)
    expect(keys.has('https://a.example')).toBe(true)
    expect(keys.has('https://b.example/path')).toBe(true)
    expect(keys.has('https://c.example/unique')).toBe(true)
    expect(keys.size).toBe(3)
  })
})
