import { describe, expect, it } from 'vitest'
import {
  ROW_HEIGHT,
  VIRTUALIZE_THRESHOLD,
  computeRowWindow,
  totalHeightOf,
} from '../../src/lib/rowWindow'

describe('computeRowWindow（行级虚拟化）', () => {
  it('小目录不虚拟化：全量挂载且无占位', () => {
    const w = computeRowWindow(50, 500, 300)
    expect(w).toEqual({ start: 0, end: 50, padTop: 0, padBottom: 0 })
  })

  it('阈值边界：恰好达到阈值仍全量渲染', () => {
    const w = computeRowWindow(VIRTUALIZE_THRESHOLD, 0, 400)
    expect(w.start).toBe(0)
    expect(w.end).toBe(VIRTUALIZE_THRESHOLD)
  })

  it('超阈值按可视区 + 缓冲切片，占位高度守恒', () => {
    const total = 1000
    const w = computeRowWindow(total, 2000, 400, 8)
    // 2000/40 = 50 行处；可视 10 行；上下各 8 行缓冲
    expect(w.start).toBe(42)
    expect(w.end).toBe(68)
    expect(w.padTop).toBe(42 * ROW_HEIGHT)
    expect(w.padBottom).toBe((total - 68) * ROW_HEIGHT)
    // 上下占位 + 已挂载行 = 总高度
    expect(w.padTop + w.padBottom + (w.end - w.start) * ROW_HEIGHT).toBe(totalHeightOf(total))
  })

  it('顶部不越界（start 不为负）', () => {
    const w = computeRowWindow(200, 0, 400, 8)
    expect(w.start).toBe(0)
    expect(w.padTop).toBe(0)
  })

  it('滚到底部不越界（end 不超过 total）', () => {
    const total = 300
    const w = computeRowWindow(total, total * ROW_HEIGHT, 400, 8)
    expect(w.end).toBe(total)
    expect(w.padBottom).toBe(0)
    expect(w.start).toBeGreaterThan(0)
  })

  it('异常滚动值被夹紧', () => {
    expect(computeRowWindow(500, -100, 400).start).toBe(0)
    const bottom = computeRowWindow(500, 1e9, 400)
    expect(bottom.end).toBe(500)
    expect(bottom.padBottom).toBe(0)
  })
})
