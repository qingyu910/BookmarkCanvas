import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markDragEnd, reset, shouldSuppressClick } from '../../src/lib/dragGuard'

describe('dragGuard', () => {
  let now = 0
  beforeEach(() => {
    now = 0
    reset()
    vi.spyOn(performance, 'now').mockImplementation(() => now)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('默认不抑制', () => {
    expect(shouldSuppressClick()).toBe(false)
  })

  it('markDragEnd 后 150ms 内抑制 click，之后释放', () => {
    now = 0
    markDragEnd() // suppressUntil = 150
    expect(shouldSuppressClick()).toBe(true)
    now = 149
    expect(shouldSuppressClick()).toBe(true)
    now = 150
    expect(shouldSuppressClick()).toBe(false)
  })

  it('reset 清除抑制窗口', () => {
    now = 0
    markDragEnd()
    expect(shouldSuppressClick()).toBe(true)
    reset()
    expect(shouldSuppressClick()).toBe(false)
  })
})
