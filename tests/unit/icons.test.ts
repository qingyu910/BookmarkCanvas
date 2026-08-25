import { describe, expect, it } from 'vitest'
import { ICONS } from '../../src/lib/icons'

describe('ICONS 常量表', () => {
  it('含 VS15 的两个常量以 \\uFE0E 结尾（防不可见字符丢失）', () => {
    expect(ICONS.CHECK_ALL.endsWith('\uFE0E')).toBe(true)
    expect(ICONS.THEME_LIGHT.endsWith('\uFE0E')).toBe(true)
  })

  it('所有常量值为非空字符串', () => {
    for (const [name, value] of Object.entries(ICONS)) {
      expect(typeof value, name).toBe('string')
      expect(value.length, name).toBeGreaterThan(0)
    }
  })
})
