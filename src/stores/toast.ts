/**
 * Toast 提示 store（G1/G2）：move/remove 失败提示，自动过期。
 */

import { defineStore } from 'pinia'

export interface ToastItem {
  id: number
  text: string
  kind: 'error' | 'info'
}

let nextId = 1
// 未触发的计时器集合（测试 / HMR 重建时由 dispose 清理，避免回调污染新实例）
const timers = new Set<ReturnType<typeof setTimeout>>()

export const useToastStore = defineStore('toast', {
  state: () => ({
    items: [] as ToastItem[],
  }),

  actions: {
    show(text: string, kind: ToastItem['kind'] = 'error', durationMs = 3500) {
      const id = nextId++
      this.items.push({ id, text, kind })
      const t = setTimeout(() => {
        this.items = this.items.filter((it) => it.id !== id)
        timers.delete(t)
      }, durationMs)
      timers.add(t)
    },

    /** 清理所有未触发计时器（测试隔离 / HMR 重建时调用） */
    dispose() {
      for (const t of timers) clearTimeout(t)
      timers.clear()
      this.items = []
    },
  },
})
