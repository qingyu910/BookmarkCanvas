import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useCtxMenuStore, type CtxMenuGroup } from '../../src/stores/ctxMenu'

const GROUPS: CtxMenuGroup[] = [
  {
    label: '打开',
    items: [{ id: 'open', label: '打开', run: () => {} }],
  },
  {
    label: '危险区',
    danger: true,
    items: [{ id: 'delete', label: '删除', danger: true, run: () => {} }],
  },
]

describe('ctxMenu store（N 域：自定义右键菜单）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('初始态关闭且无内容', () => {
    const ctx = useCtxMenuStore()
    expect(ctx.visible).toBe(false)
    expect(ctx.header).toBeNull()
    expect(ctx.groups).toEqual([])
    expect(ctx.suppressNext).toBe(false)
  })

  it('open：记录坐标 / 预览头 / 分区并置 visible', () => {
    const ctx = useCtxMenuStore()
    ctx.open({
      x: 120,
      y: 80,
      header: { kind: 'bookmark', title: 'MDN', subtitle: 'https://a', status: 'reachable' },
      groups: GROUPS,
    })
    expect(ctx.visible).toBe(true)
    expect(ctx.x).toBe(120)
    expect(ctx.y).toBe(80)
    expect(ctx.header?.kind).toBe('bookmark')
    expect(ctx.header?.status).toBe('reachable')
    expect(ctx.groups).toHaveLength(2)
    expect(ctx.groups[1].danger).toBe(true)
  })

  it('重复 open：替换内容（重定位语义）', () => {
    const ctx = useCtxMenuStore()
    ctx.open({ x: 1, y: 2, header: { kind: 'canvas', title: 'A' }, groups: GROUPS })
    ctx.open({ x: 30, y: 40, header: { kind: 'dir', title: 'B' }, groups: [{ label: 'v', items: [] }] })
    expect(ctx.x).toBe(30)
    expect(ctx.header?.title).toBe('B')
    expect(ctx.groups[0].label).toBe('v')
  })

  it('close：关闭并清空内容，坐标保留无副作用', () => {
    const ctx = useCtxMenuStore()
    ctx.open({ x: 5, y: 6, header: { kind: 'dir', title: 'D' }, groups: GROUPS })
    ctx.close()
    expect(ctx.visible).toBe(false)
    expect(ctx.header).toBeNull()
    expect(ctx.groups).toEqual([])
  })

  it('suppressNext：置位与消费（右键拖拽平移吞 contextmenu）', () => {
    const ctx = useCtxMenuStore()
    expect(ctx.suppressNext).toBe(false)
    ctx.suppressNext = true
    // 挂接点询问后由 CanvasStage 根 handler 重置（此处模拟消费）
    const suppressed = ctx.suppressNext
    ctx.suppressNext = false
    expect(suppressed).toBe(true)
    expect(ctx.suppressNext).toBe(false)
  })
})
