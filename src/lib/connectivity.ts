/**
 * 连通性检测（D 域 + 重定向/域名重映射识别）。
 * 纯逻辑：fetch 依赖注入，便于单测；background 直接复用。
 */

export type ConnStatus = 'pending' | 'checking' | 'reachable' | 'unreachable'

/** 一次检测的完整结果 */
export interface CheckResult {
  reachable: boolean
  /** 跟随重定向后的最终 URL；不可达或失败时为 null；无跳转时等于原始 URL */
  finalUrl: string | null
}

/** HEAD 超时 ~8s（D2） */
export const FETCH_TIMEOUT_MS = 8000

export type FetchOutcome =
  | { kind: 'status'; status: number; url: string }
  | { kind: 'timeout' }
  | { kind: 'network-error' }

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
    return { kind: 'status', status: res.status, url: res.url || url }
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
    return { reachable: true, finalUrl: head.url }
  }

  const get = await requestOnce(url, 'GET', fetchFn, timeoutMs)
  if (get.kind === 'status' && judgeStatus(get.status)) {
    return { reachable: true, finalUrl: get.url }
  }
  return { reachable: false, finalUrl: null }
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

  /** 缓存命中直接返回；未命中且无 in-flight 则执行 check */
  async check(url: string, checkFn: (url: string) => Promise<CheckResult>): Promise<CheckResult> {
    const cached = this.states.get(url)
    if (cached && cached.state !== 'pending' && cached.state !== 'checking') {
      return { reachable: cached.state === 'reachable', finalUrl: cached.finalUrl }
    }

    const existing = this.inflight.get(url)
    if (existing) return existing

    const p = (async () => {
      this.setState(url, 'checking', null)
      try {
        const result = await checkFn(url)
        this.setState(url, result.reachable ? 'reachable' : 'unreachable', result.finalUrl)
        return result
      } catch {
        // checkFn 异常时状态会卡在 'checking'，这里重置为不可达，避免 UI 永久转圈
        this.setState(url, 'unreachable', null)
        return { reachable: false, finalUrl: null }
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
