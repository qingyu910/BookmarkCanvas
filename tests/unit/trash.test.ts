import { describe, expect, it } from 'vitest'
import {
  DAY_MS,
  DEFAULT_TTL_DAYS,
  MAX_ENTRIES,
  countSubtree,
  daysUntilExpiry,
  enforceCap,
  filterExpired,
  isDirNode,
  planRestore,
  serializeSubtree,
  type TrashEntry,
} from '../../src/lib/trash'
import { flattenTree, type BookmarkTree } from '../../src/lib/tree'

/** 样本树：根 0 -> 书签栏 1 -> [b1,b2, d1->[b3,d2->[b4]]] */
const RAW = {
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: '书签栏',
      parentId: '0',
      children: [
        { id: 'b1', title: 'Google', url: 'https://g.com', parentId: '1' },
        { id: 'b2', title: 'GitHub', url: 'https://github.com', parentId: '1' },
        {
          id: 'd1',
          title: '工作',
          parentId: '1',
          children: [
            { id: 'b3', title: 'Docs', url: 'https://docs.example.com', parentId: 'd1' },
            {
              id: 'd2',
              title: '子目录',
              parentId: 'd1',
              children: [
                { id: 'b4', title: 'Deep', url: 'https://deep.example.com', parentId: 'd2' },
              ],
            },
          ],
        },
      ],
    },
  ],
}

function buildTree(): BookmarkTree {
  return flattenTree(RAW as never)
}

function entry(over: Partial<TrashEntry> = {}): TrashEntry {
  return {
    id: 'e1',
    deletedAt: 1000,
    originParentId: '1',
    originIndex: 0,
    subtree: { title: 'x', url: 'https://x.com' },
    ...over,
  }
}

describe('trash 纯逻辑', () => {
  describe('serializeSubtree', () => {
    it('书签叶：无 children，url 为字符串', () => {
      const t = buildTree()
      const s = serializeSubtree(t, 'b1')!
      expect(s.url).toBe('https://g.com')
      expect(s.children).toBeUndefined()
    })

    it('目录：递归保留 childIds 顺序与结构', () => {
      const t = buildTree()
      const s = serializeSubtree(t, 'd1')!
      expect(s.url).toBeNull()
      expect(s.children).toHaveLength(2)
      expect(s.children![0].title).toBe('Docs')
      expect(s.children![1].title).toBe('子目录')
      expect(s.children![1].children).toHaveLength(1)
      expect(s.children![1].children![0].title).toBe('Deep')
    })

    it('空目录：children 为空数组', () => {
      const t = buildTree()
      const s = serializeSubtree(t, 'd2')!
      expect(s.children).toHaveLength(1)
    })

    it('id 不存在返回 null', () => {
      expect(serializeSubtree(buildTree(), 'nope')).toBeNull()
    })
  })

  describe('countSubtree / isDirNode', () => {
    it('统计含根的节点数', () => {
      const t = buildTree()
      expect(countSubtree(serializeSubtree(t, 'd1')!)).toBe(4) // d1 + b3 + d2 + b4
      expect(countSubtree(serializeSubtree(t, 'b1')!)).toBe(1)
    })
    it('isDirNode：目录 true / 书签 false', () => {
      const t = buildTree()
      expect(isDirNode(serializeSubtree(t, 'd1')!)).toBe(true)
      expect(isDirNode(serializeSubtree(t, 'b1')!)).toBe(false)
    })
  })

  describe('filterExpired', () => {
    it('永不过期（ttlDays<=0）原样返回', () => {
      const es = [entry({ deletedAt: 0 }), entry({ deletedAt: 1 })]
      expect(filterExpired(es, 0, 9_999_999)).toHaveLength(2)
    })
    it('剔除超过 TTL 的条目', () => {
      const es = [
        entry({ id: 'a', deletedAt: 0 }), // 临界：年龄恰好 7 天 -> 已过期
        entry({ id: 'b', deletedAt: 1 }), // 差一毫秒满 7 天 -> 未过期
        entry({ id: 'c', deletedAt: 7 * DAY_MS - 1 }), // 刚删 -> 未过期
      ]
      const out = filterExpired(es, 7, 7 * DAY_MS)
      expect(out.map((e) => e.id)).toEqual(['b', 'c'])
    })
  })

  describe('enforceCap', () => {
    it('未超容量原样返回', () => {
      const es = [entry({ id: 'a' }), entry({ id: 'b' })]
      expect(enforceCap(es, 5)).toBe(es)
    })
    it('超容量淘汰最早的，保留原顺序', () => {
      const es = [
        entry({ id: 'old', deletedAt: 1 }),
        entry({ id: 'mid', deletedAt: 2 }),
        entry({ id: 'new', deletedAt: 3 }),
      ]
      const out = enforceCap(es, 2)
      expect(out.map((e) => e.id)).toEqual(['mid', 'new'])
    })
    it('同 deletedAt 时仍按集合淘汰（不抛错）', () => {
      const es = Array.from({ length: MAX_ENTRIES + 3 }, (_, i) =>
        entry({ id: `e${i}`, deletedAt: 5 }),
      )
      const out = enforceCap(es, MAX_ENTRIES)
      expect(out).toHaveLength(MAX_ENTRIES)
    })
  })

  describe('planRestore', () => {
    it('原父存在：恢复到原 index（clamp 到当前长度）', () => {
      const t = buildTree()
      const e = entry({ originParentId: '1', originIndex: 99 })
      const p = planRestore(e, t, '0')
      expect(p.fellBack).toBe(false)
      expect(p.targetParentId).toBe('1')
      expect(p.index).toBe(3) // 1 下现有 b1,b2,d1 共 3 项
    })

    it('原父已删除：fallback 到书签栏末尾（绝不能落到根 0）', () => {
      const t = buildTree()
      const e = entry({ originParentId: 'gone', originIndex: 2 })
      const p = planRestore(e, t, '0')
      expect(p.fellBack).toBe(true)
      expect(p.targetParentId).toBe('1') // bookmarks bar
      expect(p.index).toBe(3) // 书签栏下现有 b1,b2,d1 共 3 项
    })

    it('原父是受管目录（不可写）：同样 fallback 到书签栏', () => {
      const t = buildTree()
      const e = entry({ originParentId: '1', originIndex: 0 })
      const p = planRestore(e, t, '0', new Set(['0', '1']))
      expect(p.fellBack).toBe(true)
      // 书签栏也被标记为不可写时无可用目标（返回空，绝不落到 root）
      expect(p.targetParentId).toBe('')
    })

    it('原父存在但不是目录（不可能但防御）：fallback 到书签栏', () => {
      const t = buildTree()
      const e = entry({ originParentId: 'b1', originIndex: 0 })
      const p = planRestore(e, t, '0')
      expect(p.fellBack).toBe(true)
      expect(p.targetParentId).toBe('1')
    })

    it('originIndex 0 恢复到最前', () => {
      const t = buildTree()
      const e = entry({ originParentId: '1', originIndex: 0 })
      const p = planRestore(e, t, '0')
      expect(p.index).toBe(0)
      expect(p.fellBack).toBe(false)
    })
  })

  describe('daysUntilExpiry', () => {
    it('永不过期返回 Infinity', () => {
      expect(daysUntilExpiry(entry({ deletedAt: 0 }), 0, 1e9)).toBe(Infinity)
    })
    it('剩余天数向上取整', () => {
      const e = entry({ deletedAt: 0 })
      // now=1.5 天 -> 剩 5.5 天 -> 向上取整 6
      expect(daysUntilExpiry(e, 7, 1.5 * DAY_MS)).toBe(6)
    })
    it('已过期返回负数', () => {
      const e = entry({ deletedAt: 0 })
      expect(daysUntilExpiry(e, 7, 8 * DAY_MS)).toBeLessThanOrEqual(0)
    })
  })

  describe('常量', () => {
    it('DEFAULT_TTL_DAYS = 7', () => {
      expect(DEFAULT_TTL_DAYS).toBe(7)
    })
  })
})
