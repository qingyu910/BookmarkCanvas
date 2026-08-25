/**
 * 画布缩放平移（A3/A4/A6）。
 * 单一 transform：translate(tx,ty) scale(s)。
 * Ctrl+滚轮（含触摸板捏合）缩放，以光标为锚点；普通滚轮 / 触摸板双指滑动平移。
 * 坐标换算：内容坐标 = (屏幕坐标 - translate) / scale。
 */

import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useViewportStore } from '../../../src/stores/viewport'

/** 缩放范围（A3）：0.2x ~ 3x */
const MIN_SCALE = 0.2
const MAX_SCALE = 3

export function useCanvasTransform(rootEl: () => HTMLElement | null) {
  const viewport = useViewportStore()
  const state = reactive({ scale: viewport.scale, tx: viewport.tx, ty: viewport.ty })
  /** 拖拽平移进行中，用于抑制表格 hover 效果 */
  const panning = ref(false)

  const clampScale = (s: number): number =>
    Number.isFinite(s) ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, s)) : 1

  /** 屏幕坐标 -> 内容坐标 */
  const toContent = (clientX: number, clientY: number) => ({
    x: (clientX - state.tx) / state.scale,
    y: (clientY - state.ty) / state.scale,
  })

  /**
   * 光标锚点缩放（A3）：保持光标下的内容点缩放前后屏幕位置不变。
   * 推导：content = (cursor - t)/s 不变 => t' = cursor - content * s'
   */
  function zoomAt(clientX: number, clientY: number, factor: number) {
    const next = clampScale(state.scale * factor)
    const content = toContent(clientX, clientY)
    state.scale = next
    state.tx = clientX - content.x * next
    state.ty = clientY - content.y * next
    persist()
  }

  function zoomStep(factor: number) {
    const el = rootEl()
    if (!el) return
    const rect = el.getBoundingClientRect()
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor)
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
    viewport.set(state.scale, state.tx, state.ty)
  }

  // ---- 事件绑定（A3 Ctrl+滚轮缩放、滚轮/双指平移 / A4 拖空白平移 + 右键按住拖动平移）----

  let panStart: { x: number; y: number; tx: number; ty: number; button: number } | null = null
  let panMoved = false
  /** 右键拖拽刚结束，需要吞掉随后触发的 contextmenu */
  let suppressContextMenu = false

  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    // 部分浏览器按「行」上报增量（deltaMode=1），先归一到像素
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
    if (e.ctrlKey || e.metaKey) {
      // Ctrl+滚轮缩放（触摸板捏合也带 ctrlKey）；按像素指数映射，
      // 捏合的连续小增量同样平滑（鼠标单档 ±100 ≈ 1.1x，与原手感一致）
      zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * unit * 0.001))
    } else {
      // 普通滚轮 / 触摸板双指滑动：平移画布
      state.tx -= e.deltaX * unit
      state.ty -= e.deltaY * unit
      persist()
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
    state.tx = panStart.tx + (e.clientX - panStart.x)
    state.ty = panStart.ty + (e.clientY - panStart.y)
  }

  const onPanEnd = (e: PointerEvent) => {
    if (!panStart) return
    // 右键拖拽平移后吞掉 contextmenu；纯右键单击（未移动）保留原生菜单
    if (panStart.button === 2 && panMoved) suppressContextMenu = true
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

  const onContextMenu = (e: MouseEvent) => {
    if (suppressContextMenu) {
      suppressContextMenu = false
      e.preventDefault()
    }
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
    el.addEventListener('contextmenu', onContextMenu)
  })

  onBeforeUnmount(() => {
    if (!el) return
    el.removeEventListener('wheel', onWheel)
    el.removeEventListener('pointerdown', onPanStart)
    el.removeEventListener('pointermove', onPanMove)
    el.removeEventListener('pointerup', onPanEnd)
    el.removeEventListener('pointercancel', onPanEnd)
    el.removeEventListener('contextmenu', onContextMenu)
  })

  return {
    state,
    panning,
    zoomAt,
    zoomStep,
    centerOn,
    toContent,
    /** 拖空白平移事件透传给宿主元素绑定（由 Stage 直接绑定，见 CanvasStage） */
    panHandlers: {
      onPointerdown: onPanStart,
      onPointermove: onPanMove,
      onPointerup: onPanEnd,
      onPointercancel: onPanEnd,
    },
  }
}
