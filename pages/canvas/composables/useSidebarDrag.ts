/**
 * 侧边栏树内拖拽（pointer 事件）。
 * 两种落点：
 *   - slot：同级间插入线（重排序 / 跨目录插入），命中 `.tree-slot` 元素
 *   - dir ：拖入某目录（追加到末尾），命中带 `data-dir-drop` 的目录标签
 * 目录拖拽做环检测：不可拖入自身或自身的后代目录。
 * 提交沿用画布拖拽的双通道模式：乐观更新 -> chrome.bookmarks.move -> 失败回滚 + toast。
 *
 * 说明：chrome.bookmarks.move 的 index 是「书签+子目录混合」的统一子项下标，
 * 本 store 分离了 childBookmarkIds / childSubdirIds，二者不完全对应；
 * 这里 clamp 到各自列表长度作近似（与画布书签拖拽一致），渲染层固定
 * 「书签在前、子目录在后」已容忍该近似。
 */

import { computed, reactive, ref } from 'vue'
import { useBookmarksStore, type MoveTarget } from '../../../src/stores/bookmarks'
import { useToastStore } from '../../../src/stores/toast'
import { markDragEnd } from '../../../src/lib/dragGuard'

export type SidebarDragSource =
  | { kind: 'bookmark'; id: string; fromParentId: string; fromIndex: number }
  | { kind: 'dir'; id: string; fromParentId: string; fromIndex: number }

export type SidebarDropTarget =
  | {
      kind: 'slot'
      parentId: string
      /** 书签源落入此槽时的 childBookmarkIds 下标 */
      bmIndex: number
      /** 目录源落入此槽时的 childSubdirIds 下标 */
      dirIndex: number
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
  const toast = useToastStore()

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
      const bmIndex = Number(el.dataset.slotBmIndex ?? '0')
      const dirIndex = Number(el.dataset.slotDirIndex ?? '0')
      const rect = el.getBoundingClientRect()
      return { kind: 'slot', parentId: sp, bmIndex, dirIndex, lineY: rect.top }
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

  async function commit(source: SidebarDragSource, target: SidebarDropTarget) {
    if (source.kind === 'bookmark') {
      const item = bookmarks.bookmark(source.id)
      if (!item) return
      const resolved = resolveBookmarkTarget(source, target)
      const before: MoveTarget = { parentId: source.fromParentId, index: source.fromIndex }
      const apiIndex = computeApiIndex(source, target, resolved)
      bookmarks.applyOptimisticMove(source.id, { parentId: resolved.parentId, index: resolved.index })
      try {
        await chrome.bookmarks.move(source.id, { parentId: resolved.parentId, index: apiIndex })
      } catch (e) {
        console.warn('[FastBookmark] 侧边栏移动书签失败，回滚:', e)
        bookmarks.applyRollbackMove(source.id, before)
        toast.show(`移动「${item.title}」失败，已还原`)
      }
      return
    }

    // 目录源
    const dir = bookmarks.directory(source.id)
    if (!dir) return
    const resolved = resolveDirTarget(source, target)
    const before: MoveTarget = { parentId: source.fromParentId, index: source.fromIndex }
    const apiIndex = computeApiIndex(source, target, resolved)
    bookmarks.applyOptimisticDirMove(source.id, { parentId: resolved.parentId, index: resolved.index })
    try {
      await chrome.bookmarks.move(source.id, { parentId: resolved.parentId, index: apiIndex })
    } catch (e) {
      console.warn('[FastBookmark] 侧边栏移动目录失败，回滚:', e)
      bookmarks.applyRollbackDirMove(source.id, before)
      toast.show(`移动目录「${dir.title}」失败，已还原`)
    }
  }

  /** 把落点解析为书签的 {parentId, index}（store 侧语义） */
  function resolveBookmarkTarget(
    _source: Extract<SidebarDragSource, { kind: 'bookmark' }>,
    target: SidebarDropTarget,
  ): { parentId: string; index: number } {
    if (target.kind === 'dir') {
      return { parentId: target.dirId, index: bookmarks.childBookmarks(target.dirId).length }
    }
    return { parentId: target.parentId, index: target.bmIndex }
  }

  /** 把落点解析为目录的 {parentId, index}（store 侧语义） */
  function resolveDirTarget(
    _source: Extract<SidebarDragSource, { kind: 'dir' }>,
    target: SidebarDropTarget,
  ): { parentId: string; index: number } {
    if (target.kind === 'dir') {
      return { parentId: target.dirId, index: bookmarks.childSubdirs(target.dirId).length }
    }
    return { parentId: target.parentId, index: target.dirIndex }
  }

  /** 同目录后移时，摘除后目标 index 需向前修正一位（与画布拖拽一致） */
  function computeApiIndex(
    source: SidebarDragSource,
    target: SidebarDropTarget,
    resolved: { parentId: string; index: number },
  ): number {
    void target
    if (source.fromParentId === resolved.parentId) {
      const fromIndex = source.fromIndex
      if (fromIndex >= 0 && resolved.index > fromIndex) return resolved.index - 1
    }
    return resolved.index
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
