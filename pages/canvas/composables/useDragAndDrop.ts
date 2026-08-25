/**
 * 拖拽（C 域，pointer 事件统一实现）。
 * - C1 拖表头 -> 移动整表（写入 fb_positions）
 * - C2 拖行体 -> 移动书签，落点为任意表体（含本表重排），高亮 + 插入线
 * - C3 松手调 chrome.bookmarks.move，store 同步更新；失败回滚（G1）
 * - C4 按钮（连通性/删除）不触发拖拽：由组件在 pointerdown 时 stopPropagation
 *
 * 拖拽期间画布禁止平移：Stage 在有拖拽时跳过 pan 处理。
 */

import { computed, reactive, ref } from 'vue'
import { useBookmarksStore, type MoveTarget } from '../../../src/stores/bookmarks'
import { usePositionsStore } from '../../../src/stores/positions'
import { useToastStore } from '../../../src/stores/toast'
import type { Point } from '../../../src/lib/layout'
import { markDragEnd } from '../../../src/lib/dragGuard'
import type { SidebarDrag, SidebarDragSource } from './useSidebarDrag'

export interface DropTarget {
  tableId: string
  /** 目标列表（含被拖行时）的插入下标 */
  insertIndex: number
  /** 插入线的内容坐标 y */
  lineY: number
  /** 插入线的内容坐标 x（表体左缘） */
  lineX: number
}

export type DragState =
  | { kind: 'table'; dirId: string; grabOffset: Point }
  | { kind: 'row'; bookmarkId: string; fromParentId: string; fromIndex: number }

/** 屏幕坐标系下的拖拽幽灵（跟随光标，渲染成行样式的副本） */
export interface GhostInfo {
  x: number
  y: number
  text: string
  url: string
}

const DRAG_THRESHOLD_PX = 4

export function useDragAndDrop(opts: {
  toContent: (clientX: number, clientY: number) => Point
  onMovedOnwards?: (bookmarkId: string, target: MoveTarget) => void
  /** 侧边栏拖拽实例：行拖拽命中侧边栏树时复用其命中检测/提交与视觉反馈 */
  sidebarDrag?: SidebarDrag
}) {
  const bookmarks = useBookmarksStore()
  const positions = usePositionsStore()
  const toast = useToastStore()
  const sidebarDrag = opts.sidebarDrag

  /** 是否处于活跃拖拽（超过阈值后） */
  const dragging = ref<DragState | null>(null)
  const ghost = ref<GhostInfo | null>(null)
  const dropTarget = ref<DropTarget | null>(null)
  /** 拖拽中禁止画布平移/缩放干扰（Stage 读取） */
  const active = computed(() => dragging.value !== null)

  const press = reactive({
    state: null as DragState | null,
    startX: 0,
    startY: 0,
    started: false,
  })

  // ---- 表头拖拽（C1）----

  function onHeaderPointerDown(e: PointerEvent, dirId: string) {
    if (e.button !== 0) return
    const pos = positions.positions[dirId]
    if (!pos) return
    const content = opts.toContent(e.clientX, e.clientY)
    press.state = { kind: 'table', dirId, grabOffset: { x: content.x - pos.x, y: content.y - pos.y } }
    press.startX = e.clientX
    press.startY = e.clientY
    press.started = false
  }

  // ---- 行拖拽（C2）----

  function onRowPointerDown(e: PointerEvent, bookmarkId: string) {
    if (e.button !== 0) return
    const item = bookmarks.bookmark(bookmarkId)
    if (!item) return
    const siblings = bookmarks.childBookmarks(item.parentId)
    press.state = {
      kind: 'row',
      bookmarkId,
      fromParentId: item.parentId,
      fromIndex: siblings.indexOf(bookmarkId),
    }
    press.startX = e.clientX
    press.startY = e.clientY
    press.started = false
  }

  // ---- 公共 move/up ----

  function onPointerMove(e: PointerEvent) {
    if (!press.state) return
    if (!press.started) {
      // 阈值内视为点击，不进入拖拽（保护 C4 按钮点击前的微小位移）
      if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < DRAG_THRESHOLD_PX) return
      press.started = true
      dragging.value = press.state
      if (press.state.kind === 'row') {
        // 撑开侧边栏落点槽，使行拖拽可命中树（externalActive 计入 dnd-active）
        if (sidebarDrag) sidebarDrag.externalActive.value = true
        const item = bookmarks.bookmark(press.state.bookmarkId)
        ghost.value = {
          x: e.clientX,
          y: e.clientY,
          text: item?.title ?? '',
          url: item?.url ?? '',
        }
      }
    }

    if (press.state.kind === 'table') {
      const content = opts.toContent(e.clientX, e.clientY)
      positions.moveTable(press.state.dirId, {
        x: content.x - press.state.grabOffset.x,
        y: content.y - press.state.grabOffset.y,
      })
      return
    }

    // 行拖拽：更新幽灵 + 命中检测
    ghost.value = { x: e.clientX, y: e.clientY, text: ghost.value?.text ?? '', url: ghost.value?.url ?? '' }

    // 优先检测侧边栏树落点（命中则驱动侧边栏视觉，跳过画布命中）
    if (sidebarDrag) {
      const source: SidebarDragSource = {
        kind: 'bookmark',
        id: press.state.bookmarkId,
        fromParentId: press.state.fromParentId,
        fromIndex: press.state.fromIndex,
      }
      const sbTarget = sidebarDrag.hitTest(e.clientX, e.clientY, source)
      sidebarDrag.dropTarget.value = sbTarget
      if (sbTarget) {
        dropTarget.value = null
        return
      }
    }

    dropTarget.value = hitTest(e.clientX, e.clientY)
  }

  /** 命中检测：光标下的表体 + 插入位置（C2 高亮 + 插入线） */
  function hitTest(clientX: number, clientY: number): DropTarget | null {
    const els = document.elementsFromPoint(clientX, clientY)
    let body: HTMLElement | null = null
    for (const el of els) {
      if (el instanceof HTMLElement && el.classList.contains('fb-table-body')) {
        body = el
        break
      }
    }
    if (!body) return null
    const tableId = body.dataset.dirId
    if (!tableId) return null
    // 拖拽源的整表禁落？规格未要求排除本表（C2 含本表重排），仅排除表头区域
    // 表头不是落点：命中表头时 elementsFromPoint 不会返回 .fb-table-body，天然满足 C1

    const rows = Array.from(body.querySelectorAll<HTMLElement>('[data-row-index]'))
    const rects = rows.map((r) => r.getBoundingClientRect())

    // 插入下标：光标越过某行中线则插到该行之前
    let insertIndex = rows.length
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i]
      if (clientY < r.top + r.height / 2) {
        insertIndex = i
        break
      }
    }

    // 插入线内容坐标：以第 insertIndex 行（或末行下缘）为基准
    let lineScreenY: number
    let lineScreenX: number
    if (insertIndex < rects.length) {
      lineScreenY = rects[insertIndex].top
      lineScreenX = rects[insertIndex].left
    } else if (rects.length) {
      lineScreenY = rects[rects.length - 1].bottom
      lineScreenX = rects[rects.length - 1].left
    } else {
      const br = body.getBoundingClientRect()
      lineScreenY = br.top
      lineScreenX = br.left
    }
    const content = opts.toContent(lineScreenX, lineScreenY)

    return { tableId, insertIndex, lineY: content.y, lineX: content.x }
  }

  function onPointerUp() {
    if (press.state && press.started && press.state.kind === 'row') {
      const sbTarget = sidebarDrag?.dropTarget.value
      if (sbTarget && sidebarDrag) {
        // 命中侧边栏树：委托侧边栏提交（复用其 resolveTarget + apiIndex + 回滚）
        const source: SidebarDragSource = {
          kind: 'bookmark',
          id: press.state.bookmarkId,
          fromParentId: press.state.fromParentId,
          fromIndex: press.state.fromIndex,
        }
        void sidebarDrag.commit(source, sbTarget)
      } else if (dropTarget.value) {
        void commitRowMove(press.state, dropTarget.value)
      }
    }
    // 表头拖拽：位置已实时写入 positions store，松手即完成（C1 持久化由 store 去抖保存）
    if (press.started) markDragEnd()
    if (sidebarDrag) {
      sidebarDrag.externalActive.value = false
      sidebarDrag.dropTarget.value = null
    }
    press.state = null
    press.started = false
    dragging.value = null
    ghost.value = null
    dropTarget.value = null
  }

  function onPointerCancel() {
    if (sidebarDrag) {
      sidebarDrag.externalActive.value = false
      sidebarDrag.dropTarget.value = null
    }
    press.state = null
    press.started = false
    dragging.value = null
    ghost.value = null
    dropTarget.value = null
  }

  /** C3：乐观更新 -> chrome.bookmarks.move；失败回滚 + toast（G1） */
  async function commitRowMove(
    state: Extract<DragState, { kind: 'row' }>,
    target: DropTarget,
  ) {
    const { bookmarkId, fromParentId, fromIndex } = state
    const item = bookmarks.bookmark(bookmarkId)
    if (!item) return

    // 目标下标换算为「摘除后」语义（同表后移时向前修正一位）
    let apiIndex = target.insertIndex
    if (fromParentId === target.tableId && fromIndex >= 0 && target.insertIndex > fromIndex) {
      apiIndex = target.insertIndex - 1
    }

    const before: MoveTarget = { parentId: fromParentId, index: fromIndex }
    bookmarks.applyOptimisticMove(bookmarkId, { parentId: target.tableId, index: target.insertIndex })

    try {
      await chrome.bookmarks.move(bookmarkId, { parentId: target.tableId, index: apiIndex })
      opts.onMovedOnwards?.(bookmarkId, { parentId: target.tableId, index: apiIndex })
    } catch (e) {
      console.warn('[FastBookmark] move 失败，回滚:', e)
      bookmarks.applyRollbackMove(bookmarkId, before)
      toast.show(`移动「${item.title}」失败，已还原`)
    }
  }

  return {
    active,
    dragging,
    ghost,
    dropTarget,
    onHeaderPointerDown,
    onRowPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  }
}
