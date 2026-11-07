/**
 * 拖拽（C 域，pointer 事件统一实现）。
 * - C1 拖表头 -> 移动整表（写入 fb_positions）
 * - C2 拖行体 -> 移动书签，落点为任意表体（含本表重排），高亮 + 插入线
 * - C3 松手调 chrome.bookmarks.move，store 同步更新；失败回滚（G1）
 * - C4 按钮（连通性/删除）不触发拖拽：由组件在 pointerdown 时 stopPropagation
 * - C6 拖目录表手柄 -> 改变目录父级归属，落点为别的表体或侧边栏树；
 *   自带环检测（不可拖入自身/后代）。委托 store.moveDirectory（乐观更新 + 回滚）。
 *   目录行同表重排在新语义下自然成立（落点为父表体而非自身表体）。
 *
 * 拖拽期间画布禁止平移：Stage 在有拖拽时跳过 pan 处理。
 */

import { computed, reactive, ref } from 'vue'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { usePositionsStore } from '../../../src/stores/positions'
import type { Point } from '../../../src/lib/layout'
import { markDragEnd } from '../../../src/lib/dragGuard'
import { hostOf } from '../../../src/lib/url'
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
  | { kind: 'row'; bookmarkId: string }
  | { kind: 'dir'; dirId: string }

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
  /** 侧边栏拖拽实例：行拖拽命中侧边栏树时复用其命中检测/提交与视觉反馈 */
  sidebarDrag?: SidebarDrag
}) {
  const bookmarks = useBookmarksStore()
  const positions = usePositionsStore()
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
    if (bookmarks.isProtectedDir(dirId)) return // 根/书签栏/其他书签/受管目录不可拖拽移动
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
    if (!bookmarks.bookmark(bookmarkId)) return
    press.state = { kind: 'row', bookmarkId }
    press.startX = e.clientX
    press.startY = e.clientY
    press.started = false
  }

  // ---- 目录拖拽（C6）----

  /** 拖目录表的移动手柄 -> 改变目录父级归属（根目录不可移动） */
  function onDirPointerDown(e: PointerEvent, dirId: string) {
    if (e.button !== 0) return
    if (!bookmarks.directory(dirId)) return
    if (bookmarks.isProtectedDir(dirId)) return // 根/书签栏/其他书签/受管目录不可移动
    press.state = { kind: 'dir', dirId }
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
        // 计入侧边栏拖拽态（externalActive -> dnd-active）；命中走 useSidebarDrag 按行 rect 半区换算
        if (sidebarDrag) sidebarDrag.externalActive.value = true
        const item = bookmarks.bookmark(press.state.bookmarkId)
        ghost.value = {
          x: e.clientX,
          y: e.clientY,
          text: item?.title ?? '',
          url: hostOf(item?.url ?? ''),
        }
      } else if (press.state.kind === 'dir' && sidebarDrag) {
        // 目录拖拽同样计入侧边栏拖拽态，使其在命中树时显示落点反馈
        sidebarDrag.externalActive.value = true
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

    if (press.state.kind === 'dir') {
      // 目录拖拽：ghost 标题 + 路径（第二行复用 ghost-url 样式，与书签 ghost 标题+url 对称）
      const d = bookmarks.directory(press.state.dirId)
      ghost.value = { x: e.clientX, y: e.clientY, text: d?.title ?? '', url: d?.path ?? '' }
      // 优先检测侧边栏树落点（source.kind='dir' 已含环检测 + 自身禁落）
      if (sidebarDrag) {
        const source: SidebarDragSource = { kind: 'dir', id: press.state.dirId }
        const sbTarget = sidebarDrag.hitTest(e.clientX, e.clientY, source)
        sidebarDrag.dropTarget.value = sbTarget
        sidebarDrag.notifyHover(sbTarget)
        if (sbTarget) {
          dropTarget.value = null
          return
        }
      }
      dropTarget.value = hitTest(e.clientX, e.clientY, { kind: 'dir', id: press.state.dirId })
      return
    }

    // 行拖拽：更新幽灵 + 命中检测
    ghost.value = { x: e.clientX, y: e.clientY, text: ghost.value?.text ?? '', url: ghost.value?.url ?? '' }

    // 优先检测侧边栏树落点（命中则驱动侧边栏视觉，跳过画布命中）
    if (sidebarDrag) {
      const source: SidebarDragSource = { kind: 'bookmark', id: press.state.bookmarkId }
      const sbTarget = sidebarDrag.hitTest(e.clientX, e.clientY, source)
      sidebarDrag.dropTarget.value = sbTarget
      sidebarDrag.notifyHover(sbTarget)
      if (sbTarget) {
        dropTarget.value = null
        return
      }
    }

    dropTarget.value = hitTest(e.clientX, e.clientY, { kind: 'row', id: press.state.bookmarkId })
  }

  /** 命中检测（C2/C6）：光标下的表体 + 原始 index 空间的插入位置 + 插入线坐标。
   *  行收集统一 [data-child-id]（书签行与目录行都有），DOM 顺序 = childIds 顺序（B2 新语义）→ 恒等映射。
   *  目录拖拽禁入自身/后代表体（环检测）；书签拖拽无限制（C2 含本表重排）。 */
  function hitTest(clientX: number, clientY: number, source: { kind: 'row' | 'dir'; id: string }): DropTarget | null {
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
    if (bookmarks.isUnwritableContainer(tableId)) return null // 根/受管容器不可作落点
    if (source.kind === 'dir') {
      if (tableId === source.id) return null // 不可拖入自身
      if (bookmarks.descendantDirIds(source.id).includes(tableId)) return null // 不可拖入后代
    }

    const rows = Array.from(body.querySelectorAll<HTMLElement>('[data-child-id]'))
    const rects = rows.map((r) => r.getBoundingClientRect())

    // 光标越过某行中线则插到该行之前
    let insertRowIndex = rows.length
    for (let i = 0; i < rects.length; i++) {
      if (clientY < rects[i].top + rects[i].height / 2) {
        insertRowIndex = i
        break
      }
    }

    // DOM 行 -> 原始 index：以目标行 childId 在 childIds 中的下标为插入点
    const children = bookmarks.rawChildren(tableId)
    let insertIndex: number
    let lineScreenY: number
    let lineScreenX: number
    if (insertRowIndex < rows.length) {
      const id = rows[insertRowIndex].dataset.childId
      insertIndex = id ? children.indexOf(id) : children.length
      if (insertIndex < 0) insertIndex = children.length
      lineScreenY = rects[insertRowIndex].top
      lineScreenX = rects[insertRowIndex].left
    } else if (rects.length) {
      insertIndex = children.length // 追加末尾
      lineScreenY = rects[rects.length - 1].bottom
      lineScreenX = rects[rects.length - 1].left
    } else {
      insertIndex = 0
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
        // 命中侧边栏树：委托侧边栏提交（复用其 resolveTarget + store action）
        const source: SidebarDragSource = { kind: 'bookmark', id: press.state.bookmarkId }
        void sidebarDrag.commit(source, sbTarget)
      } else if (dropTarget.value) {
        void commitRowMove(press.state, dropTarget.value)
      }
    }
    if (press.state && press.started && press.state.kind === 'dir') {
      const sbTarget = sidebarDrag?.dropTarget.value
      if (sbTarget && sidebarDrag) {
        const source: SidebarDragSource = { kind: 'dir', id: press.state.dirId }
        void sidebarDrag.commit(source, sbTarget)
      } else if (dropTarget.value) {
        void commitDirMove(press.state, dropTarget.value)
      }
    }
    // 表头拖拽：位置已实时写入 positions store，松手即完成（C1 持久化由 store 去抖保存）
    if (press.started) markDragEnd()
    if (sidebarDrag) {
      sidebarDrag.externalActive.value = false
      sidebarDrag.dropTarget.value = null
      sidebarDrag.notifyHover(null)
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
      sidebarDrag.notifyHover(null)
    }
    press.state = null
    press.started = false
    dragging.value = null
    ghost.value = null
    dropTarget.value = null
  }

  /** C3：委托 store action（乐观更新 -> chrome.bookmarks.move -> 失败回滚 + toast，G1） */
  async function commitRowMove(
    state: Extract<DragState, { kind: 'row' }>,
    target: DropTarget,
  ) {
    const { bookmarkId } = state
    if (!bookmarks.bookmark(bookmarkId)) return
    // insertIndex 已是原始 childIds 位置（B2 新语义恒等映射）；同目录后移修正由 store action 处理
    await bookmarks.moveBookmark(bookmarkId, { parentId: target.tableId, index: target.insertIndex })
  }

  /** C6：目录拖拽提交 -> 委托 store.moveDirectory（乐观更新 -> chrome.bookmarks.move -> 失败回滚 + toast） */
  async function commitDirMove(
    state: Extract<DragState, { kind: 'dir' }>,
    target: DropTarget,
  ) {
    const { dirId } = state
    if (!bookmarks.directory(dirId)) return
    // insertIndex 已是原始 childIds 位置（hitTest 按 childId 换算）
    await bookmarks.moveDirectory(dirId, { parentId: target.tableId, index: target.insertIndex })
  }

  return {
    active,
    dragging,
    ghost,
    dropTarget,
    onHeaderPointerDown,
    onRowPointerDown,
    onDirPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  }
}
