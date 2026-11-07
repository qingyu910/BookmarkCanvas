import { describe, expect, it } from 'vitest'
import zhCN from '../../src/i18n/locales/zh-CN'
import zhTW from '../../src/i18n/locales/zh-TW'
import en from '../../src/i18n/locales/en'
import ja from '../../src/i18n/locales/ja'
import ko from '../../src/i18n/locales/ko'

/** 展平为点路径键集合 */
function flatKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const out: string[] = []
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) out.push(...flatKeys(v as Record<string, unknown>, key))
    else out.push(key)
  }
  return out
}

describe('i18n 文案一致性', () => {
  const base = new Set(flatKeys(zhCN as unknown as Record<string, unknown>))
  const locales: Array<[string, Record<string, unknown>]> = [
    ['zh-TW', zhTW as unknown as Record<string, unknown>],
    ['en', en as unknown as Record<string, unknown>],
    ['ja', ja as unknown as Record<string, unknown>],
    ['ko', ko as unknown as Record<string, unknown>],
  ]

  for (const [name, messages] of locales) {
    it(`${name} 与基准语言键集合一致`, () => {
      const keys = new Set(flatKeys(messages))
      const missing = [...base].filter((k) => !keys.has(k))
      const extra = [...keys].filter((k) => !base.has(k))
      expect(missing).toEqual([])
      expect(extra).toEqual([])
    })

    it(`${name} 占位符与基准语言一致`, () => {
      const pick = (o: unknown, path: string): unknown =>
        path.split('.').reduce<unknown>((acc, seg) => (acc as Record<string, unknown>)?.[seg], o)
      const mismatched: string[] = []
      for (const key of base) {
        const a = pick(zhCN, key)
        const b = pick(messages, key)
        if (typeof a !== 'string' || typeof b !== 'string') continue
        const pa = (a.match(/\{(\w+)\}/g) ?? []).sort().join(',')
        const pb = (b.match(/\{(\w+)\}/g) ?? []).sort().join(',')
        if (pa !== pb) mismatched.push(`${key}: ${pa} != ${pb}`)
      }
      expect(mismatched).toEqual([])
    })
  }
})
