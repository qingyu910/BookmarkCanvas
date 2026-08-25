import { describe, expect, it, vi } from 'vitest'
import {
  checkUrl,
  ConnectivityCache,
  isDomainRemap,
  isRedirected,
  judgeStatus,
  requestOnce,
} from '../../src/lib/connectivity'

/** 构造可编程的假 fetch：支持指定最终 url（模拟重定向后 fetch 的 res.url） */
function fakeFetch(script: Array<{ method?: string; status?: number; url?: string; error?: Error }>) {
  const calls: Array<{ url: string; method: string }> = []
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET' })
    const step = script[Math.min(calls.length - 1, script.length - 1)]
    if (step.error) throw step.error
    return { status: step.status ?? 200, url: step.url ?? url } as Response
  })
  return { fn, calls }
}

function abortError(): Error {
  try {
    return new DOMException('The operation was aborted.', 'AbortError')
  } catch {
    const e = new Error('aborted')
    e.name = 'AbortError'
    return e
  }
}

describe('judgeStatus（D3 判定矩阵）', () => {
  it.each([
    [200, true],
    [204, true],
    [301, true],
    [399, true],
    [400, false],
    [404, false],
    [500, false],
    [503, false],
  ])('status %i -> %s', (status, expected) => {
    expect(judgeStatus(status)).toBe(expected)
  })
})

describe('requestOnce', () => {
  it('HEAD 请求携带 redirect: follow 与 AbortSignal，并记录最终 url', async () => {
    const { fn } = fakeFetch([{ status: 200, url: 'https://final.example/x' }])
    const out = await requestOnce('https://x.example/', 'HEAD', fn as unknown as typeof fetch)
    expect(out).toEqual({ kind: 'status', status: 200, url: 'https://final.example/x' })
    const init = fn.mock.calls[0][1] as RequestInit
    expect(init.redirect).toBe('follow')
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('AbortError 归类为 timeout', async () => {
    const { fn } = fakeFetch([{ error: abortError() }])
    const out = await requestOnce('https://x.example/', 'HEAD', fn as unknown as typeof fetch, 50)
    expect(out).toEqual({ kind: 'timeout' })
  })

  it('其他异常归类为 network-error', async () => {
    const { fn } = fakeFetch([{ error: new Error('dns') }])
    const out = await requestOnce('https://x.example/', 'HEAD', fn as unknown as typeof fetch)
    expect(out).toEqual({ kind: 'network-error' })
  })
})

describe('checkUrl（D2 HEAD -> GET 回退）', () => {
  it('HEAD 2xx 直接可达，不发 GET', async () => {
    const { fn, calls } = fakeFetch([{ status: 200 }])
    expect(await checkUrl('https://x.example/', fn as unknown as typeof fetch)).toEqual({
      reachable: true,
      finalUrl: 'https://x.example/',
    })
    expect(calls.map((c) => c.method)).toEqual(['HEAD'])
  })

  it('HEAD 3xx 视为可达，不回退', async () => {
    const { fn, calls } = fakeFetch([{ status: 301 }])
    const r = await checkUrl('https://x.example/', fn as unknown as typeof fetch)
    expect(r.reachable).toBe(true)
    expect(calls.map((c) => c.method)).toEqual(['HEAD'])
  })

  it('HEAD 404 回退 GET，GET 200 -> 可达', async () => {
    const { fn, calls } = fakeFetch([{ status: 404 }, { status: 200 }])
    expect(await checkUrl('https://x.example/', fn as unknown as typeof fetch)).toEqual({
      reachable: true,
      finalUrl: 'https://x.example/',
    })
    expect(calls.map((c) => c.method)).toEqual(['HEAD', 'GET'])
  })

  it('跟随重定向后记录最终 url', async () => {
    const { fn } = fakeFetch([{ status: 200, url: 'https://new.example/moved' }])
    const r = await checkUrl('https://old.example/a', fn as unknown as typeof fetch)
    expect(r).toEqual({ reachable: true, finalUrl: 'https://new.example/moved' })
  })

  it('HEAD 超时 + GET 404 -> 不可达', async () => {
    const { fn } = fakeFetch([{ error: abortError() }, { status: 404 }])
    expect(await checkUrl('https://x.example/', fn as unknown as typeof fetch)).toEqual({
      reachable: false,
      finalUrl: null,
    })
  })

  it('两次都网络错误 -> 不可达', async () => {
    const { fn } = fakeFetch([{ error: new Error('offline') }])
    expect(await checkUrl('https://x.example/', fn as unknown as typeof fetch)).toEqual({
      reachable: false,
      finalUrl: null,
    })
  })
})

describe('重定向 / 域名重映射识别', () => {
  it('isRedirected：最终 URL 与原始不同', () => {
    expect(isRedirected('https://a.example/x', 'https://a.example/y')).toBe(true)
    expect(isRedirected('https://a.example/x', 'https://a.example/x')).toBe(false)
    expect(isRedirected('https://a.example/x', null)).toBe(false)
  })

  it('isDomainRemap：host 变化才算重映射', () => {
    expect(isDomainRemap('https://a.example/x', 'https://b.example/x')).toBe(true)
    expect(isDomainRemap('https://a.example/x', 'https://a.example/y')).toBe(false)
    expect(isDomainRemap('https://a.example/x', null)).toBe(false)
    expect(isDomainRemap('not a url', 'https://b.example/x')).toBe(false)
  })
})

describe('ConnectivityCache（D5 会话缓存 + in-flight 去重）', () => {
  it('默认 pending；检测后缓存状态与最终 url', async () => {
    const cache = new ConnectivityCache()
    expect(cache.get('https://a.example/')).toEqual({ state: 'pending', finalUrl: null })
    await cache.check('https://a.example/', async () => ({ reachable: true, finalUrl: 'https://a.example/' }))
    expect(cache.get('https://a.example/')).toEqual({ state: 'reachable', finalUrl: 'https://a.example/' })
  })

  it('并发同 URL 只执行一次检测', async () => {
    const cache = new ConnectivityCache()
    let runs = 0
    const checkFn = async () => {
      runs++
      await new Promise((r) => setTimeout(r, 10))
      return { reachable: false, finalUrl: null } as const
    }
    const [a, b, c] = await Promise.all([
      cache.check('https://a.example/', checkFn),
      cache.check('https://a.example/', checkFn),
      cache.check('https://a.example/', checkFn),
    ])
    expect(runs).toBe(1)
    expect(a.reachable).toBe(false)
    expect(b.reachable).toBe(false)
    expect(c.reachable).toBe(false)
  })

  it('缓存命中不再执行检测，且返回缓存结果', async () => {
    const cache = new ConnectivityCache()
    let runs = 0
    const checkFn = async () => {
      runs++
      return { reachable: true, finalUrl: 'https://final.example/' } as const
    }
    const first = await cache.check('https://a.example/', checkFn)
    const second = await cache.check('https://a.example/', checkFn)
    expect(runs).toBe(1)
    expect(first).toEqual({ reachable: true, finalUrl: 'https://final.example/' })
    expect(second).toEqual({ reachable: true, finalUrl: 'https://final.example/' })
  })
})
