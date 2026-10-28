import { describe, expect, it } from 'vitest'
import { sampleN } from '../../src/lib/sampling'

const items = Array.from({ length: 30 }, (_, i) => `b${i}`)

describe('sampleN：随机抽取', () => {
  it('抽取指定数量且不重复', () => {
    const out = sampleN(items, 20, () => 0.5)
    expect(out).toHaveLength(20)
    expect(new Set(out).size).toBe(20)
    out.forEach((id) => expect(items).toContain(id))
  })

  it('不足数量时返回全部（仍不重复）', () => {
    const out = sampleN(items.slice(0, 6), 20)
    expect(out).toHaveLength(6)
    expect(new Set(out).size).toBe(6)
  })

  it('空列表 / 非正数量返回空数组', () => {
    expect(sampleN([], 20)).toEqual([])
    expect(sampleN(items, 0)).toEqual([])
    expect(sampleN(items, -3)).toEqual([])
  })

  it('不修改原数组', () => {
    const source = items.slice()
    sampleN(source, 10, () => 0.2)
    expect(source).toEqual(items)
  })

  it('rng 边界值不越界', () => {
    expect(sampleN(items, 5, () => 1)).toHaveLength(5)
    expect(sampleN(items, 5, () => Number.NaN)).toHaveLength(5)
    expect(sampleN(items, 5, () => -1)).toHaveLength(5)
  })

  it('单条抽样返回该条', () => {
    expect(sampleN(['only'], 1)).toEqual(['only'])
  })
})
