/**
 * 连通性状态 store（D1/D4/D5/G2 + 批量检测）。
 * 逐条按点击触发；结果按 URL 会话内缓存（含最终 URL，不持久化）。
 *
 * 权限：manifest 只声明 optional_host_permissions。chrome.permissions.request
 * 必须在用户手势的同步调用栈内发起（先 await 任何东西都会丢失手势），
 * 因此单条/批量入口都先同步调用 requestPermissions，再进入异步探测。
 * 内网/本机地址不探测（避免扩展被用于扫描本地网络）。
 *
 * 说明：检测直接在当前页面执行（获得 host 权限后扩展页面可跨域 fetch），
 * 不走 background 消息往返——background SW 在长 fetch 期间可能被 Chrome 终止，
 * 导致 sendMessage 回调永不触发、状态永远停留在 checking。
 */

import { defineStore } from 'pinia'
import i18n from '../i18n'
import { ConnectivityCache, checkUrl, type CheckResult, type ConnStatus } from '../lib/connectivity'
import { isPrivateHost, isProbeableUrl, originPatternOf } from '../lib/probe'
import { useToastStore } from './toast'

/** 批量检测并发上限：避免一次点击打出上百请求并长时间占用连接池 */
export const BATCH_CONCURRENCY = 6

/** 测试/非扩展环境：权限服务不可用时按「已授权」处理 */
function permissionsApi(): typeof chrome.permissions | null {
  if (typeof chrome === 'undefined' || !chrome.permissions) return null
  return chrome.permissions
}

/** 待探测 URL -> 去重后的 origin 匹配模式（过滤内网/非法 URL） */
export function probePatternsOf(urls: string[]): string[] {
  const out = new Set<string>()
  for (const u of urls) {
    if (!isProbeableUrl(u) || isPrivateHost(u)) continue
    const p = originPatternOf(u)
    if (p) out.add(p)
  }
  return [...out]
}

export const useConnectivityStore = defineStore('connectivity', {
  state: () => ({
    cache: new ConnectivityCache(),
  }),

  getters: {
    /** 某 URL 的检测结果快照：{ state, finalUrl } */
    resultOf(state): (url: string) => { state: ConnStatus; finalUrl: string | null } {
      return (url: string) => state.cache.get(url)
    },
  },

  actions: {
    /**
     * 申请探测所需站点权限（一次 request 覆盖全部 origin，Chrome 只弹一次合并提示）。
     * 必须在用户手势的同步栈内调用（不要先 await 其他 Promise）。
     * 返回被拒绝的 origin 模式列表（空 = 全部通过）。
     */
    async requestPermissions(urls: string[]): Promise<{ patterns: string[]; denied: string[] }> {
      const patterns = probePatternsOf(urls)
      const api = permissionsApi()
      if (!patterns.length || !api) return { patterns, denied: [] }
      try {
        const granted = await api.request({ origins: patterns })
        return { patterns, denied: granted ? [] : patterns }
      } catch (e) {
        console.warn('[BookmarkCanvas] 站点权限申请失败:', e)
        return { patterns, denied: patterns }
      }
    },

    /** 检查某 origin 是否已获权限（无手势要求；批量前的兜底过滤用） */
    async hasPermission(pattern: string): Promise<boolean> {
      const api = permissionsApi()
      if (!api) return true
      try {
        return await api.contains({ origins: [pattern] })
      } catch {
        return false
      }
    },

    /**
     * 单条检测（D1）。调用方必须在用户手势内（点击/pointerdown）触发，
     * 内部先同步调用 permissions.request。
     * 后台失败（G2）不抛错：标红即视为不可达，不阻塞其他操作。
     * force = true 强制重检（忽略会话缓存，已出结果后再次点击触发）。
     */
    async check(url: string, force = false): Promise<CheckResult> {
      const toast = useToastStore()
      if (!isProbeableUrl(url)) {
        toast.show(i18n.global.t('conn.invalidUrl'), 'error')
        return { reachable: false, finalUrl: null, uncertain: false }
      }
      if (isPrivateHost(url)) {
        toast.show(i18n.global.t('conn.privateHost'), 'info')
        return { reachable: false, finalUrl: null, uncertain: false }
      }
      // 关键：request 必须是该函数内第一个 await 之前的调用（保持手势）
      const { denied } = await this.requestPermissions([url])
      if (denied.length) {
        toast.show(i18n.global.t('conn.permissionDenied'), 'error')
        return { reachable: false, finalUrl: null, uncertain: false }
      }
      return this.cache.check(url, (u) => checkUrl(u, (input, init) => fetch(input, init)), force)
    },

    /**
     * 批量检测（表头按钮触发，非后台轮询）：同一表内所有直接书签。
     * 前置：调用方应先 requestPermissions(urls)（用户手势内），把 denied 的 origin 排除。
     * 并发上限 BATCH_CONCURRENCY；内网/无权限地址计入 skipped。
     */
    async checkBatch(
      urls: string[],
      deniedPatterns: ReadonlySet<string> = new Set(),
    ): Promise<{
      total: number
      reachable: number
      unreachable: number
      uncertain: number
      skipped: number
    }> {
      const unique = [...new Set(urls)]
      const probeable = unique.filter((u) => {
        if (!isProbeableUrl(u) || isPrivateHost(u)) return false
        const p = originPatternOf(u)
        return p != null && !deniedPatterns.has(p)
      })
      const skipped = unique.length - probeable.length
      let reachable = 0
      let unreachable = 0
      let uncertain = 0
      let cursor = 0

      const worker = async (): Promise<void> => {
        while (cursor < probeable.length) {
          const url = probeable[cursor++]
          const r = await this.cache.check(url, (u) => checkUrl(u, (input, init) => fetch(input, init)))
          if (r.uncertain) uncertain++
          else if (r.reachable) reachable++
          else unreachable++
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(BATCH_CONCURRENCY, probeable.length) }, worker),
      )
      return { total: unique.length, reachable, unreachable, uncertain, skipped }
    },

    /** 会话内缓存命中时直接返回，不发请求 */
    peek(url: string): { state: ConnStatus; finalUrl: string | null } {
      return this.cache.get(url)
    },
  },
})
