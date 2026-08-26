import { describe, expect, it, vi } from 'vitest'
import {
  checkUrl,
  ConnectivityCache,
  isDomainRemap,
  isRedirected,
  isWafBlocked,
  isWafServer,
  judgeStatus,
  requestOnce,
} from '../../src/lib/connectivity'

/** 构造可编程的假 fetch：支持指定最终 url（模拟重定向后 fetch 的 res.url）与 server 响应头 */
function fakeFetch(
  script: Array<{ method?: string; status?: number; url?: string; error?: Error; server?: string }>,
) {
  const calls: Array<{ url: string; method: string }> = []
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET' })
    const step = script[Math.min(calls.length - 1, script.length - 1)]
    if (step.error) throw step.error
    return {
      status: step.status ?? 200,
      url: step.url ?? url,
      headers: { get: (n: string) => (n.toLowerCase() === 'server' ? step.server ?? null : null) },
    } as unknown as Response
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
  it('HEAD 请求携带 redirect: follow 与 AbortSignal，并记录最终 url 与 server 头', async () => {
    const { fn } = fakeFetch([{ status: 200, url: 'https://final.example/x', server: 'cloudflare' }])
    const out = await requestOnce('https://x.example/', 'HEAD', fn as unknown as typeof fetch)
    expect(out).toEqual({ kind: 'status', status: 200, url: 'https://final.example/x', server: 'cloudflare' })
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
      uncertain: false,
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
      uncertain: false,
    })
    expect(calls.map((c) => c.method)).toEqual(['HEAD', 'GET'])
  })

  it('跟随重定向后记录最终 url', async () => {
    const { fn } = fakeFetch([{ status: 200, url: 'https://new.example/moved' }])
    const r = await checkUrl('https://old.example/a', fn as unknown as typeof fetch)
    expect(r).toEqual({ reachable: true, finalUrl: 'https://new.example/moved', uncertain: false })
  })

  it('HEAD 超时 + GET 404 -> 不可达', async () => {
    const { fn } = fakeFetch([{ error: abortError() }, { status: 404 }])
    expect(await checkUrl('https://x.example/', fn as unknown as typeof fetch)).toEqual({
      reachable: false,
      finalUrl: null,
      uncertain: false,
    })
  })

  it('两次都网络错误 -> 不可达', async () => {
    const { fn } = fakeFetch([{ error: new Error('offline') }])
    expect(await checkUrl('https://x.example/', fn as unknown as typeof fetch)).toEqual({
      reachable: false,
      finalUrl: null,
      uncertain: false,
    })
  })

  it('HEAD 403 + GET 403 且 server=cloudflare -> uncertain（疑似 WAF）', async () => {
    const { fn, calls } = fakeFetch([
      { status: 403, server: 'cloudflare' },
      { status: 403, server: 'cloudflare' },
    ])
    expect(await checkUrl('https://x.example/', fn as unknown as typeof fetch)).toEqual({
      reachable: false,
      finalUrl: null,
      uncertain: true,
    })
    expect(calls.map((c) => c.method)).toEqual(['HEAD', 'GET'])
  })

  it('HEAD 503 且 server=akamai -> uncertain（HEAD 即判定，GET 仍回退）', async () => {
    const { fn } = fakeFetch([{ status: 503, server: 'AkamaiGHost' }])
    const r = await checkUrl('https://x.example/', fn as unknown as typeof fetch)
    expect(r.reachable).toBe(false)
    expect(r.uncertain).toBe(true)
  })

  it('403 但非 WAF server -> 不可达（非 uncertain）', async () => {
    const { fn } = fakeFetch([{ status: 403, server: 'nginx' }, { status: 403, server: 'nginx' }])
    expect(await checkUrl('https://x.example/', fn as unknown as typeof fetch)).toEqual({
      reachable: false,
      finalUrl: null,
      uncertain: false,
    })
  })

  it('GET 200 即使 HEAD 是 CF 403 -> 仍可达（GET 救回）', async () => {
    const { fn } = fakeFetch([{ status: 403, server: 'cloudflare' }, { status: 200 }])
    expect(await checkUrl('https://x.example/', fn as unknown as typeof fetch)).toEqual({
      reachable: true,
      finalUrl: 'https://x.example/',
      uncertain: false,
    })
  })
})

describe('WAF 识别（isWafServer / isWafBlocked）', () => {
  it('isWafServer：大小写不敏感匹配已知 WAF 关键字', () => {
    expect(isWafServer('cloudflare')).toBe(true)
    expect(isWafServer('AkamaiGHost')).toBe(true)
    expect(isWafServer('Sucuri/Cloudproxy')).toBe(true)
    expect(isWafServer('')).toBe(false)
    expect(isWafServer('nginx')).toBe(false)
    expect(isWafServer('Apache')).toBe(false)
  })

  it('isWafBlocked：仅 403/503 且 WAF server 命中才为真', () => {
    expect(isWafBlocked(403, 'cloudflare')).toBe(true)
    expect(isWafBlocked(503, 'cloudflare')).toBe(true)
    expect(isWafBlocked(404, 'cloudflare')).toBe(false)
    expect(isWafBlocked(500, 'cloudflare')).toBe(false)
    expect(isWafBlocked(403, 'nginx')).toBe(false)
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
    await cache.check('https://a.example/', async () => ({ reachable: true, finalUrl: 'https://a.example/', uncertain: false }))
    expect(cache.get('https://a.example/')).toEqual({ state: 'reachable', finalUrl: 'https://a.example/' })
  })

  it('并发同 URL 只执行一次检测', async () => {
    const cache = new ConnectivityCache()
    let runs = 0
    const checkFn = async () => {
      runs++
      await new Promise((r) => setTimeout(r, 10))
      return { reachable: false, finalUrl: null, uncertain: false } as const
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
      return { reachable: true, finalUrl: 'https://final.example/', uncertain: false } as const
    }
    const first = await cache.check('https://a.example/', checkFn)
    const second = await cache.check('https://a.example/', checkFn)
    expect(runs).toBe(1)
    expect(first).toEqual({ reachable: true, finalUrl: 'https://final.example/', uncertain: false })
    expect(second).toEqual({ reachable: true, finalUrl: 'https://final.example/', uncertain: false })
  })

  it('uncertain 结果缓存命中后按 uncertain 状态返回', async () => {
    const cache = new ConnectivityCache()
    let runs = 0
    const checkFn = async () => {
      runs++
      return { reachable: false, finalUrl: null, uncertain: true } as const
    }
    const first = await cache.check('https://a.example/', checkFn)
    const second = await cache.check('https://a.example/', checkFn)
    expect(runs).toBe(1)
    expect(cache.get('https://a.example/').state).toBe('uncertain')
    expect(first.uncertain).toBe(true)
    expect(second.uncertain).toBe(true)
  })
})
