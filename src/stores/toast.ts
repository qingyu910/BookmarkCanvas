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

export const useToastStore = defineStore('toast', {
  state: () => ({
    items: [] as ToastItem[],
  }),
  actions: {
    show(text: string, kind: ToastItem['kind'] = 'error', durationMs = 3500) {
      const id = nextId++
      this.items.push({ id, text, kind })
      setTimeout(() => {
        this.items = this.items.filter((t) => t.id !== id)
      }, durationMs)
    },
  },
})
