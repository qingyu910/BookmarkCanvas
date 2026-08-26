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
// 未触发的计时器集合：toast store 为画布单例，计时器随标签页生命周期释放，无需手动 dispose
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
  },
})
