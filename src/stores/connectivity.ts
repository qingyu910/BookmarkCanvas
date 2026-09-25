/**
 * 连通性状态 store（D1/D4/D5/G2 + 批量检测）。
 * 逐条按点击触发；结果按 URL 会话内缓存（含最终 URL，不持久化）。
 *
 * 说明：检测直接在当前页面执行（MV3 的 host_permissions 授予扩展页面跨域 fetch 权限），
 * 不走 background 消息往返——background SW 在长 fetch 期间可能被 Chrome 终止，
 * 导致 sendMessage 回调永不触发、状态永远停留在 checking。
 */

import { defineStore } from 'pinia'
import { ConnectivityCache, checkUrl, type CheckResult, type ConnStatus } from '../lib/connectivity'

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
     * 点击连通性按钮时调用（D1）。
     * 后台失败（G2）不抛错：标红即视为不可达，不阻塞其他操作。
     * force = true 强制重检（忽略会话缓存，已出结果后再次点击触发）。
     */
    async check(url: string, force = false): Promise<CheckResult> {
      return this.cache.check(url, (u) => checkUrl(u, (input, init) => fetch(input, init)), force)
    },

    /**
     * 批量检测（表头按钮触发，非后台轮询）：同一表内所有直接书签。
     * 复用 cache 的 in-flight 去重，重复点击安全。
     */
    async checkBatch(urls: string[]): Promise<{ total: number; reachable: number; unreachable: number; uncertain: number }> {
      const unique = [...new Set(urls)]
      let reachable = 0
      let unreachable = 0
      let uncertain = 0
      await Promise.all(
        unique.map(async (u) => {
          const r = await this.check(u)
          if (r.uncertain) uncertain++
          else if (r.reachable) reachable++
          else unreachable++
        }),
      )
      return { total: unique.length, reachable, unreachable, uncertain }
    },

    /** 会话内缓存命中时直接返回，不发请求 */
    peek(url: string): { state: ConnStatus; finalUrl: string | null } {
      return this.cache.get(url)
    },
  },
})
