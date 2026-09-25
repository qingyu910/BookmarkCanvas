/**
 * 连通性检测（D 域 + 重定向/域名重映射识别）。
 * 纯逻辑：fetch 依赖注入，便于单测；background 直接复用。
 */

export type ConnStatus = 'pending' | 'checking' | 'reachable' | 'unreachable' | 'uncertain'

/** 一次检测的完整结果 */
export interface CheckResult {
  reachable: boolean
  /** 跟随重定向后的最终 URL；不可达或失败时为 null；无跳转时等于原始 URL */
  finalUrl: string | null
  /** 疑似 WAF 受限（403/503 且响应头命中已知 WAF）：判定不可达，但浏览器访问可能正常 */
  uncertain: boolean
}

/** HEAD 超时 ~8s（D2） */
export const FETCH_TIMEOUT_MS = 8000

export type FetchOutcome =
  | { kind: 'status'; status: number; url: string; server: string }
  | { kind: 'timeout' }
  | { kind: 'network-error' }

/** 已知 WAF / 反爬网关在响应头 server 中的关键字（小写匹配） */
const WAF_KEYWORDS = [
  'cloudflare',
  'akamai',
  'incapsula',
  'imperva',
  'sucuri',
  'ddos-guard',
  'distil',
  'perimeterx',
  'barracuda',
  'bigip',
]

/** 响应头 server 是否命中已知 WAF（用于区分"真死链"与"WAF 拦截"） */
export function isWafServer(server: string): boolean {
  const s = (server ?? '').toLowerCase()
  return WAF_KEYWORDS.some((k) => s.includes(k))
}

/**
 * 是否疑似被 WAF 拦截（D6）：
 * 状态码 403/503 且 server 命中已知 WAF 时判定为"受限"——
 * fetch 不执行 JS challenge，故浏览器实际访问可能正常。
 */
export function isWafBlocked(status: number, server: string): boolean {
  return (status === 403 || status === 503) && isWafServer(server)
}

/** 单次请求：超时或网络错误归为网络类失败 */
export async function requestOnce(
  url: string,
  method: 'HEAD' | 'GET',
  fetchFn: typeof fetch,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<FetchOutcome> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchFn(url, {
      method,
      redirect: 'follow',
      signal: controller.signal,
    })
    // res.url 是跟随重定向后的最终地址（无跳转时等于原始 url）
    // 扩展页面带 host_permissions，跨域 fetch 可读全部响应头（含 server）
    const server = String(res.headers?.get?.('server') ?? '').toLowerCase()
    return { kind: 'status', status: res.status, url: res.url || url, server }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') {
      return { kind: 'timeout' }
    }
    return { kind: 'network-error' }
  } finally {
    clearTimeout(timer)
  }
}

/** 状态码判定（D3）：2xx/3xx 可达，其余不可达 */
export function judgeStatus(status: number): boolean {
  return status >= 200 && status < 400
}

/**
 * 完整检测流程（D2）：HEAD 失败或非 2xx 时回退 GET。
 * 返回最终可达性与重定向目标。
 */
export async function checkUrl(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<CheckResult> {
  const head = await requestOnce(url, 'HEAD', fetchFn, timeoutMs)
  if (head.kind === 'status' && judgeStatus(head.status)) {
    return { reachable: true, finalUrl: head.url, uncertain: false }
  }

  const get = await requestOnce(url, 'GET', fetchFn, timeoutMs)
  if (get.kind === 'status' && judgeStatus(get.status)) {
    return { reachable: true, finalUrl: get.url, uncertain: false }
  }
  // 不可达：若最后一次响应疑似 WAF 拦截（403/503 + WAF server），标记 uncertain。
  // 优先取 GET 的响应（更接近真实访问），HEAD 次之。
  const probe = get.kind === 'status' ? get : head.kind === 'status' ? head : null
  const uncertain = probe != null ? isWafBlocked(probe.status, probe.server) : false
  return { reachable: false, finalUrl: null, uncertain }
}

/** 是否发生了跳转（最终 URL 与原始不同） */
export function isRedirected(originalUrl: string, finalUrl: string | null): boolean {
  return finalUrl != null && finalUrl !== originalUrl
}

/** 是否发生了域名重映射（host 变化，例如迁移到新域名） */
export function isDomainRemap(originalUrl: string, finalUrl: string | null): boolean {
  if (!finalUrl) return false
  try {
    return new URL(originalUrl).host !== new URL(finalUrl).host
  } catch {
    return false
  }
}

/**
 * 会话缓存（D5）：URL -> 状态 + 最终 URL，并做 in-flight 去重。
 */
export class ConnectivityCache {
  private states = new Map<string, { state: ConnStatus; finalUrl: string | null }>()
  private inflight = new Map<string, Promise<CheckResult>>()

  get(url: string): { state: ConnStatus; finalUrl: string | null } {
    return this.states.get(url) ?? { state: 'pending', finalUrl: null }
  }

  has(url: string): boolean {
    return this.states.has(url)
  }

  setState(url: string, state: ConnStatus, finalUrl: string | null): void {
    this.states.set(url, { state, finalUrl })
  }

  /**
   * 缓存命中直接返回；未命中且无 in-flight 则执行 check。
   * force = true 时跳过缓存命中（强制重检），但仍复用 in-flight 去重，重复点击安全。
   */
  async check(url: string, checkFn: (url: string) => Promise<CheckResult>, force = false): Promise<CheckResult> {
    const cached = this.states.get(url)
    if (!force && cached && cached.state !== 'pending' && cached.state !== 'checking') {
      return { reachable: cached.state === 'reachable', finalUrl: cached.finalUrl, uncertain: cached.state === 'uncertain' }
    }

    const existing = this.inflight.get(url)
    if (existing) return existing

    const p = (async () => {
      this.setState(url, 'checking', null)
      try {
        const result = await checkFn(url)
        const state: ConnStatus = result.uncertain ? 'uncertain' : result.reachable ? 'reachable' : 'unreachable'
        this.setState(url, state, result.finalUrl)
        return result
      } catch {
        // checkFn 异常时状态会卡在 'checking'，这里重置为不可达，避免 UI 永久转圈
        this.setState(url, 'unreachable', null)
        return { reachable: false, finalUrl: null, uncertain: false }
      } finally {
        this.inflight.delete(url)
      }
    })()
    this.inflight.set(url, p)
    return p
  }

  /** 仅供测试与重置场景 */
  clear(): void {
    this.states.clear()
    this.inflight.clear()
  }
}
