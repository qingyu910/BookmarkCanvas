import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { readJson, writeJson, type StorageApi } from '../../src/lib/storage'

function okStorage(initial: Record<string, unknown> = {}): StorageApi {
  const data = { ...initial }
  return {
    async get(key) {
      return data[key] ?? null
    },
    async set(key, value) {
      data[key] = value
    },
  }
}

function brokenStorage(): StorageApi {
  return {
    async get() {
      throw new Error('quota exceeded')
    },
    async set() {
      throw new Error('quota exceeded')
    },
  }
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('storage 读写（F2/F3/G3）', () => {
  it('正常读回写入的 JSON', async () => {
    const s = okStorage()
    expect(await writeJson(s, 'fb_positions', { a: { x: 1, y: 2 } })).toBe(true)
    expect(await readJson(s, 'fb_positions')).toEqual({ a: { x: 1, y: 2 } })
  })

  it('读缺失键返回 null（首次无存，走自动布局）', async () => {
    expect(await readJson(okStorage(), 'fb_positions')).toBeNull()
  })

  it('读失败降级返回 null 并 console.warn（G3）', async () => {
    expect(await readJson(brokenStorage(), 'fb_positions')).toBeNull()
    expect(console.warn).toHaveBeenCalled()
  })

  it('写失败返回 false 并 console.warn，不抛出（G3）', async () => {
    await expect(writeJson(brokenStorage(), 'fb_positions', {})).resolves.toBe(false)
    expect(console.warn).toHaveBeenCalled()
  })
})
