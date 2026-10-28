/**
 * 画布缩放平移（A3/A4/A6）。
 * 单一 transform：translate(tx,ty) scale(s)。
 * Ctrl+滚轮（含触摸板捏合）缩放，以光标为锚点；普通滚轮 / 触摸板双指滑动平移。
 * 坐标换算：内容坐标 = (屏幕坐标 - translate) / scale。
 */

import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useViewportStore } from '../../../src/stores/viewport'
import { useCtxMenuStore } from '../../../src/stores/ctxMenu'

/** 缩放范围（A3）：0.2x ~ 3x */
const MIN_SCALE = 0.2
const MAX_SCALE = 3
/** Ctrl+滚轮 / 触摸板捏合缩放系数（factor = exp(d * k)）：
 *  鼠标滚轮 line 模式保持 0.001（原手感）；触摸板捏合为像素模式下的连续
 *  小增量，0.001 下幅度过小，像素模式改用 0.01 放大约 10 倍。 */
const WHEEL_ZOOM_K = 0.001
const PINCH_ZOOM_K = 0.01
/** 单次缩放事件倍率上下限：钳制大增量事件（捏合大帧 / 像素滚轮单档
 *  deltaY≈100）一次跳过多；上限 ≈ 原鼠标单档 1.1x，故像素滚轮单档手感不变。 */
const ZOOM_FACTOR_MAX = 1.1
const ZOOM_FACTOR_MIN = 1 / ZOOM_FACTOR_MAX

export function useCanvasTransform(rootEl: () => HTMLElement | null) {
  const viewport = useViewportStore()
  const ctxMenu = useCtxMenuStore()
  const state = reactive({ scale: viewport.scale, tx: viewport.tx, ty: viewport.ty })
  /** 拖拽平移进行中，用于抑制表格 hover 效果 */
  const panning = ref(false)

  const clampScale = (s: number): number =>
    Number.isFinite(s) ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, s)) : 1

  /** 视口持久化暂停（搜索临时态，I3）：暂停期间 persist() 不落盘，恢复时由调用方显式写回 */
  const persistSuspended = ref(false)
  function setPersistSuspended(v: boolean) {
    persistSuspended.value = v
  }

  /** stage 元素相对视口的原点（紧邻侧边栏右侧，rect.left ≠ 0）。
   *  屏幕↔内容坐标换算必须扣除该原点，否则拖拽落点线、光标锚点缩放等
   *  「绝对换算」会整体右移一个侧边栏宽度。 */
  const stageOrigin = () => {
    const rect = rootEl()?.getBoundingClientRect()
    return rect ? { ox: rect.left, oy: rect.top } : { ox: 0, oy: 0 }
  }

  /** 屏幕坐标 -> 内容坐标 */
  const toContent = (clientX: number, clientY: number) => {
    const { ox, oy } = stageOrigin()
    return {
      x: (clientX - ox - state.tx) / state.scale,
      y: (clientY - oy - state.ty) / state.scale,
    }
  }

  /**
   * 光标锚点缩放（A3）：保持光标下的内容点缩放前后屏幕位置不变。
   * 推导（视口坐标）：content = (cursor - origin - t)/s；
   *   缩放后 origin + content*s' + t' = cursor  =>  t' = cursor - origin - content*s'
   */
  function zoomAt(clientX: number, clientY: number, factor: number) {
    const { ox, oy } = stageOrigin()
    const next = clampScale(state.scale * factor)
    const cx = (clientX - ox - state.tx) / state.scale
    const cy = (clientY - oy - state.ty) / state.scale
    state.scale = next
    state.tx = clientX - ox - cx * next
    state.ty = clientY - oy - cy * next
    persist()
  }

  function zoomStep(factor: number) {
    const el = rootEl()
    if (!el) return
    const rect = el.getBoundingClientRect()
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor)
  }

  /** 直接落到指定比例（P0-4：点击百分比回到 100%），以视口中心为锚点 */
  function setScale(next: number) {
    const el = rootEl()
    if (!el) return
    const rect = el.getBoundingClientRect()
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, next / state.scale)
  }

  /** 平移画布使目标内容点位于视口中心（B5 点击子目录行） */
  function centerOn(contentX: number, contentY: number, contentW: number, contentH: number) {
    const el = rootEl()
    if (!el) return
    const rect = el.getBoundingClientRect()
    const cx = contentX + contentW / 2
    const cy = contentY + contentH / 2
    state.tx = rect.width / 2 - cx * state.scale
    state.ty = rect.height / 2 - cy * state.scale
    persist()
  }

  function persist() {
    if (persistSuspended.value) return
    viewport.set(state.scale, state.tx, state.ty)
  }

  // ---- 事件绑定（A3 Ctrl+滚轮缩放、滚轮/双指平移 / A4 拖空白平移 + 右键按住拖动平移）----

  let panStart: { x: number; y: number; tx: number; ty: number; button: number } | null = null
  let panMoved = false

  // ---- 平移/缩放的 rAF 合帧（性能）：pointermove/wheel 高频触发时每帧最多写一次 state，
  // 避免 Vue 每事件全组件重渲染（103 表规模下 vnode diff + paint 会挤爆帧预算）----
  let rafPending = false
  const scheduleFrame = (apply: () => void): void => {
    if (rafPending) return
    rafPending = true
    requestAnimationFrame(() => {
      rafPending = false
      apply()
    })
  }

  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    // 部分浏览器按「行」上报增量（deltaMode=1），先归一到像素
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
    if (e.ctrlKey || e.metaKey) {
      // Ctrl+滚轮缩放（触摸板捏合也带 ctrlKey）；以光标为锚点指数缩放。
      // 捏合 = 像素模式（deltaMode=0）下的连续小增量，原统一系数 0.001 使
      // 捏合累计幅度过小；现对像素模式用更大系数 PINCH_ZOOM_K 放大幅度，
      // 并以单档倍率上限钳制：鼠标像素滚轮单档（deltaY≈100）仍 ≈1.1x 不变，
      // 捏合小增量则不再被压低、累计明显增大。line 模式（部分鼠标）保留小系数。
      const d = -e.deltaY * unit
      const k = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_ZOOM_K : PINCH_ZOOM_K
      const factor = Math.min(ZOOM_FACTOR_MAX, Math.max(ZOOM_FACTOR_MIN, Math.exp(d * k)))
      scheduleFrame(() => zoomAt(e.clientX, e.clientY, factor))
    } else {
      // 普通滚轮 / 触摸板双指滑动：平移画布
      const dx = e.deltaX * unit
      const dy = e.deltaY * unit
      scheduleFrame(() => {
        state.tx -= dx
        state.ty -= dy
        persist()
      })
    }
  }

  const onPanStart = (e: PointerEvent) => {
    const isLeft = e.button === 0
    const isRight = e.button === 2
    if (!isLeft && !isRight) return
    const target = e.target as HTMLElement
    // 左键：表格/控件内部交给各自逻辑，仅空白区域平移（A4）
    if (isLeft && target?.closest?.('.fb-table, .controls, button, .toasts')) return
    // 右键：任意位置按住拖动即可平移（含表格上方），右键没有其他用途
    panStart = { x: e.clientX, y: e.clientY, tx: state.tx, ty: state.ty, button: e.button }
    panMoved = false
    panning.value = true
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const onPanMove = (e: PointerEvent) => {
    if (!panStart) return
    if (Math.hypot(e.clientX - panStart.x, e.clientY - panStart.y) > 3) panMoved = true
    const nx = panStart.tx + (e.clientX - panStart.x)
    const ny = panStart.ty + (e.clientY - panStart.y)
    scheduleFrame(() => {
      state.tx = nx
      state.ty = ny
    })
  }

  const onPanEnd = (e: PointerEvent) => {
    if (!panStart) return
    // 右键拖拽平移后吞掉紧随的 contextmenu（标志存 ctxMenu store，各挂接点开菜单前询问，
    // 由 CanvasStage 根 handler 消费重置）；纯右键单击（未移动）正常弹自定义菜单
    if (panStart.button === 2 && panMoved) ctxMenu.suppressNext = true
    panStart = null
    panMoved = false
    panning.value = false
    try {
      ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
    } catch {
      /* pointer 已释放 */
    }
    persist()
  }

  let el: HTMLElement | null = null

  onMounted(() => {
    el = rootEl()
    if (!el) return
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerdown', onPanStart)
    el.addEventListener('pointermove', onPanMove)
    el.addEventListener('pointerup', onPanEnd)
    el.addEventListener('pointercancel', onPanEnd)
  })

  onBeforeUnmount(() => {
    if (!el) return
    el.removeEventListener('wheel', onWheel)
    el.removeEventListener('pointerdown', onPanStart)
    el.removeEventListener('pointermove', onPanMove)
    el.removeEventListener('pointerup', onPanEnd)
    el.removeEventListener('pointercancel', onPanEnd)
  })

  return {
    state,
    panning,
    zoomAt,
    zoomStep,
    setScale,
    centerOn,
    toContent,
    persistSuspended,
    setPersistSuspended,
  }
}
