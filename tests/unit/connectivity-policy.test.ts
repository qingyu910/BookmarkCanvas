import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { BATCH_CONCURRENCY, probePatternsOf, useConnectivityStore } from '../../src/stores/connectivity'
import { resetChromeStore, mockPermissionRequest } from './setup'

describe('connectivity store：权限与安全策略', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
    vi.clearAllMocks()
  })

  it('probePatternsOf：过滤内网与非法 URL，按 origin 去重', () => {
    const patterns = probePatternsOf([
      'https://a.example/x',
      'https://a.example/y',
      'http://127.0.0.1:3000',
      'chrome://bookmarks',
      'https://b.example/',
    ])
    expect(patterns).toEqual(['https://a.example/*', 'https://b.example/*'])
  })

  it('requestPermissions：一次 request 覆盖全部 origin', async () => {
    const store = useConnectivityStore()
    const r = await store.requestPermissions(['https://a.example/1', 'https://b.example/2'])
    expect(r.denied).toEqual([])
    expect(chrome.permissions.request).toHaveBeenCalledWith({
      origins: ['https://a.example/*', 'https://b.example/*'],
    })
  })

  it('requestPermissions：用户拒绝时返回 denied 集合', async () => {
    const store = useConnectivityStore()
    mockPermissionRequest.mockResolvedValueOnce(false)
    const r = await store.requestPermissions(['https://a.example/'])
    expect(r.denied).toEqual(['https://a.example/*'])
  })

  it('单条检测拒绝内网地址（不发请求、不申请权限）', async () => {
    const store = useConnectivityStore()
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const r = await store.check('http://192.168.1.10/admin')
    expect(r.reachable).toBe(false)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(chrome.permissions.request).not.toHaveBeenCalled()
  })

  it('批量检测：跳过内网与用户拒绝的 origin，并发不超过上限', async () => {
    const store = useConnectivityStore()
    let inflight = 0
    let peak = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        inflight++
        peak = Math.max(peak, inflight)
        await new Promise((r) => setTimeout(r, 5))
        inflight--
        return { status: 200, url: '', headers: { get: () => null } }
      }),
    )
    const urls = Array.from({ length: 20 }, (_, i) => `https://site${i}.example/`)
    urls.push('http://127.0.0.1/x')
    const res = await store.checkBatch(urls, new Set(['https://site0.example/*']))
    expect(res.skipped).toBe(2) // 1 个内网 + 1 个被拒绝
    expect(peak).toBeLessThanOrEqual(BATCH_CONCURRENCY)
    vi.unstubAllGlobals()
  })
})
