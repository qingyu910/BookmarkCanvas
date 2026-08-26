/**
 * 集成测试：ConnectivityCache 在 Pinia 中的响应式（需 vue + pinia 运行时，
 * 非 lib 纯逻辑，故置于 tests/integration/ 而非 tests/unit/）。
 */
import { describe, expect, it } from 'vitest'
import { computed, effect, nextTick } from 'vue'
import { createPinia, defineStore, setActivePinia } from 'pinia'
import { ConnectivityCache } from '../../src/lib/connectivity'

describe('ConnectivityCache 在 Pinia 中的响应式', () => {
  it('computed 能跟踪 cache 内部 Map 的更新', async () => {
    setActivePinia(createPinia())
    const useStore = defineStore('conn', {
      state: () => ({ cache: new ConnectivityCache() }),
      actions: {
        peek(url: string) {
          return this.cache.get(url)
        },
        set(url: string, state: string, finalUrl: string | null) {
          this.cache.setState(url, state as never, finalUrl)
        },
      },
    })
    const store = useStore()

    let seen: unknown = null
    const c = computed(() => store.peek('https://a.example/').state)
    effect(() => {
      seen = c.value
    })
    expect(seen).toBe('pending')

    store.set('https://a.example/', 'checking', null)
    await nextTick()
    expect(seen).toBe('checking')

    store.set('https://a.example/', 'reachable', 'https://a.example/')
    await nextTick()
    expect(seen).toBe('reachable')
  })
})
