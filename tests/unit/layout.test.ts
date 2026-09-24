import { describe, expect, it } from 'vitest'
import {
  autoLayout,
  boundingBox,
  bringToFront,
  columnLayout,
  findFreeSlot,
  prunePositions,
  randomLayout,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  GRID_GAP,
  type PositionMap,
} from '../../src/lib/layout'

const dirs = [
  { id: 'root', parentId: null },
  { id: 'a', parentId: 'root' },
  { id: 'a1', parentId: 'a' },
  { id: 'b', parentId: 'root' },
]
const childrenOf = (id: string): string[] =>
  dirs.filter((d) => d.parentId === id).map((d) => d.id)

describe('autoLayout（F2 父上子下）', () => {
  it('父目录在子目录上方（y 更小）', () => {
    const pos = autoLayout(dirs, childrenOf)
    expect(pos.root.y).toBeLessThan(pos.a.y)
    expect(pos.a.y).toBeLessThan(pos.a1.y)
    expect(pos.root.y).toBeLessThan(pos.b.y)
  })

  it('每个目录独占一列，无重叠', () => {
    const pos = autoLayout(dirs, childrenOf)
    const xs = Object.values(pos).map((p) => p.x)
    expect(new Set(xs).size).toBe(xs.length)
  })

  it('网格间距常量一致', () => {
    const pos = autoLayout(dirs, childrenOf)
    expect(pos.a.y - pos.root.y).toBe(TABLE_HEIGHT + GRID_GAP)
    expect(pos.root.x).toBe(0)
    expect(pos.a.x).toBe(TABLE_WIDTH + GRID_GAP)
  })
})

describe('findFreeSlot（F2 就近空槽）', () => {
  it('优先复用网格空洞', () => {
    const step = TABLE_WIDTH + GRID_GAP
    const positions = {
      root: { x: 0, y: 0 },
      b: { x: step * 2, y: 0 },
      // (1,0) 是空洞
    }
    const slot = findFreeSlot(positions, new Set(['root', 'b']))
    expect(slot).toEqual({ x: step, y: 0 })
  })

  it('无空洞时取下一空列', () => {
    const step = TABLE_WIDTH + GRID_GAP
    const positions = { root: { x: 0, y: 0 }, b: { x: step, y: 0 } }
    const slot = findFreeSlot(positions, new Set(['root', 'b']))
    expect(slot).toEqual({ x: step * 2, y: 0 })
  })

  it('空 positions 返回原点', () => {
    expect(findFreeSlot({}, new Set())).toEqual({ x: 0, y: 0 })
  })
})

describe('prunePositions（F2 清理已删除目录）', () => {
  it('移除不在存活集合中的条目', () => {
    const pruned = prunePositions({ a: { x: 1, y: 2 }, dead: { x: 3, y: 4 } }, new Set(['a']))
    expect(pruned).toEqual({ a: { x: 1, y: 2 } })
  })
})

describe('columnLayout（重新布局：竖向铺满）', () => {
  const rowStep = TABLE_HEIGHT + GRID_GAP
  const colStep = TABLE_WIDTH + GRID_GAP

  it('视口高度内纵向堆叠，填满后开新列', () => {
    // 视口高度恰好容纳 2 张表
    const pos = columnLayout(dirs, childrenOf, 1920, rowStep * 2)
    const ys = Object.values(pos).map((p) => p.y)
    expect(Math.max(...ys)).toBe(rowStep) // 最多两行
    // 4 个目录、每列 2 张 -> 恰好 2 列
    const xs = new Set(Object.values(pos).map((p) => p.x))
    expect(xs.size).toBe(2)
  })

  it('DFS 序：父目录在子目录之前（同列相邻或上一行）', () => {
    const pos = columnLayout(dirs, childrenOf, 1920, rowStep * 10)
    expect(pos.root.y).toBeLessThan(pos.a.y)
    expect(pos.a.y).toBeLessThan(pos.a1.y)
  })

  it('内容窄于视口时水平居中', () => {
    // 单列场景：视口远宽于一张表
    const pos = columnLayout(dirs, childrenOf, 3000, rowStep * 10)
    const xs = Object.values(pos).map((p) => p.x)
    expect(new Set(xs).size).toBe(1)
    expect(xs[0]).toBeGreaterThan(0)
    // 居中：中心点接近视口中心
    const center = xs[0] + TABLE_WIDTH / 2
    expect(Math.abs(center - 1500)).toBeLessThanOrEqual(colStep)
  })

  it('空目录集返回空映射', () => {
    expect(columnLayout([], () => [], 800, 600)).toEqual({})
  })

  it('真实表高参与装箱：超高表触发提前换列', () => {
    // 视口高 520 能放两张默认表，但第二张实际高 500 时放不下
    const heights = { root: TABLE_HEIGHT, a: 500, a1: TABLE_HEIGHT, b: TABLE_HEIGHT }
    const pos = columnLayout(dirs, childrenOf, 1920, rowStep * 2, heights)
    expect(pos.root.y).toBe(0)
    expect(pos.a.x).toBeGreaterThan(pos.root.x) // a 被挤到新列
    expect(pos.a.y).toBe(0)
  })

  it('单个超高表也会被放置（不无限换列）', () => {
    const pos = columnLayout([dirs[1]], childrenOf, 1920, 300, { a: 2000 })
    expect(pos.a.y).toBe(0)
    expect(typeof pos.a.x).toBe('number')
  })
})

describe('randomLayout（随机打乱）', () => {
  /** 表 i 的"真实表高"（各不相同，模拟内容差异） */
  function fakeHeights(ids: string[]): Record<string, number> {
    const out: Record<string, number> = {}
    ids.forEach((id, i) => (out[id] = 200 + i * 40))
    return out
  }

  it('真实表高下互不重叠（列内按实际高度堆叠）', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `t${i}`)
    const heights = fakeHeights(ids)
    const pos = randomLayout(ids, 1920, 1080, heights)
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = pos[ids[i]]
        const b = pos[ids[j]]
        const ha = heights[ids[i]]
        const hb = heights[ids[j]]
        const overlapX = a.x < b.x + TABLE_WIDTH && b.x < a.x + TABLE_WIDTH
        // 重叠 ⇔ 两矩形相交：a 顶 < b 底 且 b 顶 < a 底（各自加上自身高度）
        const overlapY = a.y < b.y + hb && b.y < a.y + ha
        expect(overlapX && overlapY, `${ids[i]} 与 ${ids[j]} 重叠`).toBe(false)
      }
    }
  })

  it('同列相邻表 y 间距 = 上表真实高度 + GRID_GAP', () => {
    // n=3、视口方形 → cols=1，三表全同列；rng=0.5 洗牌序固定 [a, c, b]
    const ids = ['a', 'b', 'c']
    const heights = { a: 500, b: 300, c: 200 }
    const pos = randomLayout(ids, 1000, 1000, heights, () => 0.5)
    const col = [pos.a, pos.b, pos.c].sort((p, q) => p.y - q.y)
    expect(col[1].y - col[0].y).toBe(500 + GRID_GAP) // 上表是 a（洗牌序首位）
    expect(col[2].y - col[1].y).toBe(200 + GRID_GAP) // 上表是 c
  })

  it('heights 缺省时退回 TABLE_HEIGHT，表少时全部落在视口内', () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    const pos = randomLayout(ids, 1920, 1080)
    for (const p of Object.values(pos)) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(1920 - TABLE_WIDTH)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(1080 - TABLE_HEIGHT)
    }
  })

  it('注入固定 rng 时结果可复现', () => {
    const ids = ['a', 'b', 'c']
    const makeRng = () => {
      const seq = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6]
      let i = 0
      return () => seq[i++ % seq.length]
    }
    expect(randomLayout(ids, 1920, 1080, {}, makeRng())).toEqual(randomLayout(ids, 1920, 1080, {}, makeRng()))
  })

  it('空目录集返回空映射', () => {
    expect(randomLayout([], 1920, 1080)).toEqual({})
  })
})

describe('bringToFront（表格层级前置）', () => {
  it('把目标表提到其余所有表之上（z = max + 1）', () => {
    const pos = bringToFront({ a: { x: 0, y: 0 }, b: { x: 0, y: 0, z: 3 } }, 'a')!
    expect(pos.a.z).toBe(4)
    expect(pos.b.z).toBe(3)
  })

  it('全部无 z 时提升到 1（基础层之上）', () => {
    const pos = bringToFront({ a: { x: 0, y: 0 }, b: { x: 0, y: 0 } }, 'a')!
    expect(pos.a.z).toBe(1)
    expect(pos.b.z).toBeUndefined()
  })

  it('已严格居顶时返回 null（无变化）', () => {
    expect(bringToFront({ a: { x: 0, y: 0, z: 5 }, b: { x: 0, y: 0, z: 2 } }, 'a')).toBeNull()
  })

  it('与其余最大 z 相同时仍会提升（同层可能被 DOM 序压住）', () => {
    const pos = bringToFront({ a: { x: 0, y: 0, z: 3 }, b: { x: 0, y: 0, z: 3 } }, 'a')!
    expect(pos.a.z).toBe(4)
  })

  it('目标不存在时返回 null', () => {
    expect(bringToFront({}, 'a')).toBeNull()
  })

  it('不改动原 map（返回新对象）', () => {
    const before: PositionMap = { a: { x: 0, y: 0 }, b: { x: 0, y: 0, z: 3 } }
    const after = bringToFront(before, 'a')!
    expect(before.a.z).toBeUndefined()
    expect(after).not.toBe(before)
  })
})

describe('boundingBox（A5 适应内容）', () => {
  it('包围所有表格（含宽高）', () => {
    const box = boundingBox({ a: { x: 10, y: 20 }, b: { x: 400, y: 5 } })
    expect(box).toEqual({
      minX: 10,
      minY: 5,
      maxX: 400 + TABLE_WIDTH,
      maxY: 20 + TABLE_HEIGHT,
    })
  })

  it('空集合返回 null', () => {
    expect(boundingBox({})).toBeNull()
  })
})
