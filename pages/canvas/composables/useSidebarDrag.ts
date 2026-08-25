/**
 * 侧边栏树内拖拽（pointer 事件）。
 * 两种落点：
 *   - slot：同级间插入线（重排序 / 跨目录插入），命中 `.tree-slot` 元素
 *   - dir ：拖入某目录（追加到末尾），命中带 `data-dir-drop` 的目录标签
 * 目录拖拽做环检测：不可拖入自身或自身的后代目录。
 * 提交委托 store action（moveBookmark/moveDirectory）：乐观更新 -> chrome.bookmarks.move -> 失败回滚 + toast。
 *
 * 统一数据模型下，落点的 index 即 childIds 下标（= chrome.bookmarks.move 的
 * 统一子项下标语义），不再有书签/子目录分离列表的近似换算。
 */

import { computed, reactive, ref } from 'vue'
import { useBookmarksStore, type MoveTarget } from '../../../src/stores/bookmarks'
import { markDragEnd } from '../../../src/lib/dragGuard'

export type SidebarDragSource = { kind: 'bookmark' | 'dir'; id: string }

export type SidebarDropTarget =
  | {
      kind: 'slot'
      parentId: string
      /** 统一 childIds 位置（UI 槽位语义：插到该下标子项之前） */
      index: number
      lineY: number
    }
  | { kind: 'dir'; dirId: string }

export interface SidebarGhost {
  x: number
  y: number
  text: string
}

const DRAG_THRESHOLD_PX = 4

export function useSidebarDrag() {
  const bookmarks = useBookmarksStore()

  const dragging = ref<SidebarDragSource | null>(null)
  const ghost = ref<SidebarGhost | null>(null)
  const dropTarget = ref<SidebarDropTarget | null>(null)
  /** 外部（画布行拖拽）借用侧边栏命中区域与视觉反馈时置真，撑开落点槽 */
  const externalActive = ref(false)
  const active = computed(() => dragging.value !== null || externalActive.value)

  const press = reactive({
    source: null as SidebarDragSource | null,
    startX: 0,
    startY: 0,
    started: false,
  })

  function onLabelPointerDown(e: PointerEvent, source: SidebarDragSource) {
    if (e.button !== 0) return
    press.source = source
    press.startX = e.clientX
    press.startY = e.clientY
    press.started = false
  }

  function onPointerMove(e: PointerEvent) {
    if (!press.source) return
    if (!press.started) {
      if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < DRAG_THRESHOLD_PX) return
      press.started = true
      dragging.value = press.source
      const text = labelOf(press.source)
      ghost.value = { x: e.clientX, y: e.clientY, text }
    }
    ghost.value = { x: e.clientX, y: e.clientY, text: ghost.value?.text ?? '' }
    dropTarget.value = hitTest(e.clientX, e.clientY, press.source)
  }

  function onPointerUp() {
    if (press.started) {
      // 自身发起拖拽：提交 + 清理拖拽态（含 dropTarget）
      if (dragging.value && dropTarget.value) {
        void commit(dragging.value, dropTarget.value)
      }
      markDragEnd()
      dragging.value = null
      ghost.value = null
      dropTarget.value = null
    }
    // 无论是否拖拽（含点击）都清 press，避免残留导致后续移动误触发拖拽；
    // 画布行拖拽借用命中区时 dropTarget 由发起方管理，此处不清
    press.source = null
    press.started = false
  }

  function onPointerCancel() {
    if (press.started) {
      dragging.value = null
      ghost.value = null
      dropTarget.value = null
    }
    press.source = null
    press.started = false
  }

  /** 命中检测：优先 slot（插入线），其次 dir（拖入目录）；做环检测 */
  function hitTest(
    clientX: number,
    clientY: number,
    source: SidebarDragSource,
  ): SidebarDropTarget | null {
    const els = document.elementsFromPoint(clientX, clientY)
    const forbidden = source.kind === 'dir' ? new Set(bookmarks.descendantDirIds(source.id)) : null

    // 1) 插入槽
    for (const el of els) {
      if (!(el instanceof HTMLElement)) continue
      const sp = el.dataset.slotParent
      if (sp == null) continue
      if (forbidden?.has(sp)) return null // 不可插入自身/后代目录内
      const index = Number(el.dataset.slotIndex ?? '0')
      const rect = el.getBoundingClientRect()
      return { kind: 'slot', parentId: sp, index, lineY: rect.top }
    }

    // 2) 目录标签 -> 拖入该目录
    for (const el of els) {
      if (!(el instanceof HTMLElement)) continue
      const dd = el.dataset.dirDrop
      if (dd == null) continue
      if (forbidden?.has(dd)) return null // 不可拖入自身/后代
      if (source.kind === 'dir' && dd === source.id) return null
      return { kind: 'dir', dirId: dd }
    }
    return null
  }

  /** 提交：落点解析为统一 childIds 目标位置后委托 store action（含乐观更新/回滚/toast） */
  async function commit(source: SidebarDragSource, target: SidebarDropTarget) {
    const resolved = resolveTarget(target)
    if (source.kind === 'bookmark') {
      await bookmarks.moveBookmark(source.id, resolved)
      return
    }
    await bookmarks.moveDirectory(source.id, resolved)
  }

  /** 落点 -> 统一 childIds 目标位置；拖入目录 = 追加到末尾 */
  function resolveTarget(target: SidebarDropTarget): MoveTarget {
    if (target.kind === 'dir') {
      return { parentId: target.dirId, index: bookmarks.rawChildren(target.dirId).length }
    }
    return { parentId: target.parentId, index: target.index }
  }

  function labelOf(source: SidebarDragSource): string {
    if (source.kind === 'bookmark') return bookmarks.bookmark(source.id)?.title ?? ''
    return bookmarks.directory(source.id)?.title ?? ''
  }

  return {
    active,
    dragging,
    ghost,
    dropTarget,
    externalActive,
    hitTest,
    commit,
    onLabelPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  }
}

export type SidebarDrag = ReturnType<typeof useSidebarDrag>
