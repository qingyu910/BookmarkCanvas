/**
 * 侧边栏树内拖拽（pointer 事件）。
 * 两种落点（按行 rect 半区换算，命中带不占文档流，树高度恒定不跳动）：
 *   - slot：同级间插入线（重排序 / 跨目录插入）—— 行上半区=插到该行前，书签行下半区=插到其后
 *   - dir ：拖入某目录（追加到末尾）—— 目录行下半区
 * 命中行元素：带 `data-dir-drop` 的目录标签、带 `data-leaf-id` 的书签行。
 * 目录拖拽做环检测：不可拖入自身或自身的后代目录。
 * 提交委托 store action（moveBookmark/moveDirectory）：乐观更新 -> chrome.bookmarks.move -> 失败回滚 + toast。
 *
 * 统一数据模型下，落点的 index 即 childIds 下标（= chrome.bookmarks.move 的
 * 统一子项下标语义），不再有书签/子目录分离列表的近似换算。
 */

import { computed, reactive, ref } from 'vue'
import { useBookmarksStore, type MoveTarget } from '../../../src/stores/bookmarks'
import { useSidebarStore } from '../../../src/stores/sidebar'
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
/** 拖拽悬停在某目录上多久后自动展开它（避免路过即展开） */
const HOVER_EXPAND_MS = 500

export function useSidebarDrag() {
  const bookmarks = useBookmarksStore()
  const sidebar = useSidebarStore()

  const dragging = ref<SidebarDragSource | null>(null)
  const ghost = ref<SidebarGhost | null>(null)
  const dropTarget = ref<SidebarDropTarget | null>(null)
  /** 外部（画布行拖拽）借用侧边栏命中区域与视觉反馈时置真（计入 dnd-active） */
  const externalActive = ref(false)
  const active = computed(() => dragging.value !== null || externalActive.value)

  const press = reactive({
    source: null as SidebarDragSource | null,
    startX: 0,
    startY: 0,
    started: false,
  })

  // 悬停自动展开：拖拽中命中某目录（dir 落点）且停留 HOVER_EXPAND_MS 后展开它，
  // 便于继续往深层目录拖；离开/换目标则取消计时。
  let hoverTimer: ReturnType<typeof setTimeout> | null = null
  let hoverDirId: string | null = null
  function notifyHover(target: SidebarDropTarget | null) {
    const dirId = target?.kind === 'dir' ? target.dirId : null
    if (dirId === hoverDirId) return
    if (hoverTimer) {
      clearTimeout(hoverTimer)
      hoverTimer = null
    }
    hoverDirId = dirId
    if (dirId) {
      hoverTimer = setTimeout(() => {
        hoverTimer = null
        sidebar.ensureExpanded(dirId)
      }, HOVER_EXPAND_MS)
    }
  }

  function onLabelPointerDown(e: PointerEvent, source: SidebarDragSource) {
    if (e.button !== 0) return
    // 根/书签栏/其他书签/受管目录不可作为拖拽源（SidebarTreeNode 已拦截，此处为统一兜底）
    if (source.kind === 'dir' && bookmarks.isProtectedDir(source.id)) return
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
    notifyHover(dropTarget.value)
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
    notifyHover(null)
    press.source = null
    press.started = false
  }

  function onPointerCancel() {
    if (press.started) {
      dragging.value = null
      ghost.value = null
      dropTarget.value = null
    }
    notifyHover(null)
    press.source = null
    press.started = false
  }

  /**
   * 命中检测：基于行（目录标签 / 书签行）的 rect 半区换算落点，不依赖撑开的槽。
   *   - 目录行上半区 -> 插到该目录之前（同级 slot）
   *   - 目录行下半区 -> 拖入该目录（dir，追加末尾）
   *   - 书签行上半区 -> 插到该书签之前（slot）
   *   - 书签行下半区 -> 插到该书签之后（slot）
   * 插入线由 Sidebar 的 .sidebar-drop-line（fixed）按 lineY 绘制，命中带不占文档流，
   * 故拖拽期间树高度恒定、节点不会跳动。目录拖拽做环检测：不可落到自身/后代。
   */
  function hitTest(
    clientX: number,
    clientY: number,
    source: SidebarDragSource,
  ): SidebarDropTarget | null {
    const els = document.elementsFromPoint(clientX, clientY)
    const forbidden = source.kind === 'dir' ? new Set(bookmarks.descendantDirIds(source.id)) : null

    // 找光标下最近的行元素（目录标签优先于书签行）
    let rowEl: HTMLElement | null = null
    let rowKind: 'dir' | 'bookmark' | null = null
    let rowId: string | null = null
    for (const el of els) {
      if (!(el instanceof HTMLElement)) continue
      const dirLabel = el.closest('[data-dir-drop]') as HTMLElement | null
      if (dirLabel) {
        rowEl = dirLabel
        rowKind = 'dir'
        rowId = dirLabel.dataset.dirDrop ?? null
        break
      }
      const leaf = el.closest('[data-leaf-id]') as HTMLElement | null
      if (leaf) {
        rowEl = leaf
        rowKind = 'bookmark'
        rowId = leaf.dataset.leafId ?? null
        break
      }
    }
    if (!rowEl || !rowId || !rowKind) return null
    // 源自身不可作为落点（拖到自身行无意义）
    if (source.kind === 'dir' && rowId === source.id) return null

    const rect = rowEl.getBoundingClientRect()
    const upper = clientY - rect.top < rect.height / 2

    if (rowKind === 'dir') {
      // 下半区 -> 拖入该目录
      if (!upper) {
        if (forbidden?.has(rowId)) return null // 不可拖入自身/后代
        if (bookmarks.isUnwritableContainer(rowId)) return null // 根/受管容器不可作落点
        return { kind: 'dir', dirId: rowId }
      }
      // 上半区 -> 插到该目录之前（同级 slot）
      const parentId = bookmarks.directory(rowId)?.parentId
      if (!parentId) return null // 根目录无父，不可同级插入
      if (forbidden?.has(parentId)) return null // 不可插入自身/后代目录内
      const index = bookmarks.rawChildren(parentId).indexOf(rowId)
      if (index < 0) return null
      return { kind: 'slot', parentId, index, lineY: rect.top }
    }

    // 书签行：上半=插到该书签前，下半=插到其后
    const bm = bookmarks.bookmark(rowId)
    if (!bm) return null
    if (forbidden?.has(bm.parentId)) return null
    const children = bookmarks.rawChildren(bm.parentId)
    const index = children.indexOf(rowId)
    if (index < 0) return null
    return {
      kind: 'slot',
      parentId: bm.parentId,
      index: upper ? index : index + 1,
      lineY: upper ? rect.top : rect.bottom,
    }
  }

  /** 提交：落点解析为统一 childIds 目标位置后委托 store action（含乐观更新/回滚/toast） */
  async function commit(source: SidebarDragSource, target: SidebarDropTarget) {
    const resolved = resolveTarget(target)
    if (source.kind === 'bookmark') {
      await bookmarks.moveBookmark(source.id, resolved)
    } else {
      await bookmarks.moveDirectory(source.id, resolved)
    }
    // 兜底：若悬停计时未到就松手（未触发展开），提交时补展开目标目录
    if (target.kind === 'dir') {
      sidebar.ensureExpanded(target.dirId)
    }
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
    notifyHover,
    onLabelPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  }
}

export type SidebarDrag = ReturnType<typeof useSidebarDrag>
