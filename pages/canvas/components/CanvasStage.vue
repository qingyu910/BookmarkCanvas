<script setup lang="ts">
/**
 * 画布舞台（A2/A6）：全屏根元素 + 单一 transform 容器承载所有目录表。
 * 平移缩放事件与拖拽事件在此汇合。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCanvasTransform } from '../composables/useCanvasTransform'
import { useDragAndDrop } from '../composables/useDragAndDrop'
import { useSidebarDrag } from '../composables/useSidebarDrag'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { usePositionsStore } from '../../../src/stores/positions'
import { useViewportStore } from '../../../src/stores/viewport'
import { useSettingsStore } from '../../../src/stores/settings'
import { useSidebarStore } from '../../../src/stores/sidebar'
import { useTrashStore } from '../../../src/stores/trash'
import { useDedupeStore } from '../../../src/stores/dedupe'
import { useIoStore } from '../../../src/stores/io'
import { useToastStore } from '../../../src/stores/toast'
import { useCtxMenuStore } from '../../../src/stores/ctxMenu'
import { TABLE_WIDTH, TABLE_HEIGHT, columnLayout, randomLayout, type TablePos } from '../../../src/lib/layout'
import { searchBookmarks } from '../../../src/lib/search'
import { collectEmptyDirs } from '../../../src/lib/cleanup'
import { ICONS } from '../../../src/lib/icons'
import DirectoryTable from './DirectoryTable.vue'
import CanvasControls from './CanvasControls.vue'
import ViewControls from './ViewControls.vue'
import ToastHost from './ToastHost.vue'
import Sidebar from './Sidebar.vue'
import TrashView from './TrashView.vue'
import DedupeView from './DedupeView.vue'
import ImportPreviewModal from './ImportPreviewModal.vue'
import SearchBox from './SearchBox.vue'
import CtxMenu from './CtxMenu.vue'

const bookmarks = useBookmarksStore()
const positions = usePositionsStore()
const viewport = useViewportStore()
const settings = useSettingsStore()
const sidebar = useSidebarStore()
const trash = useTrashStore()
const dedupe = useDedupeStore()
const io = useIoStore()
const toastStore = useToastStore()
const ctxMenu = useCtxMenuStore()
const { t } = useI18n()

const trashOpen = ref(false)
const dedupeOpen = ref(false)
const importOpen = ref(false)

// popup 快捷入口直达（canvas.html?view=trash|dedupe）
const viewParam = new URLSearchParams(location.search).get('view')
if (viewParam === 'trash') trashOpen.value = true
else if (viewParam === 'dedupe') dedupeOpen.value = true

const rootEl = ref<HTMLElement | null>(null)
const transform = useCanvasTransform(() => rootEl.value)
const sidebarDrag = useSidebarDrag()
const dnd = useDragAndDrop({ toContent: transform.toContent, sidebarDrag })

// 嵌套在普通对象里的 ref 不会被模板自动解包，必须解构到 setup 顶层
const panning = transform.panning
const dndActive = dnd.active
const dndGhost = dnd.ghost
const dndDropTarget = dnd.dropTarget
const dndDragging = dnd.dragging

/** 拖拽视觉反馈：正在拖的书签行（淡化）与正在拖的表（抬升） */
const draggingBookmarkId = computed(
  () => (dndDragging.value?.kind === 'row' ? dndDragging.value.bookmarkId : null),
)
const draggingTableId = computed(
  () => (dndDragging.value?.kind === 'table' ? dndDragging.value.dirId : null),
)
/** 正在被拖拽的子目录行 id（淡化源行，C6） */
const draggingDirId = computed(
  () => (dndDragging.value?.kind === 'dir' ? dndDragging.value.dirId : null),
)

/** 窗口级 move/up：拖拽超出根元素或越过表格时仍能收到事件 */
onMounted(() => {
  window.addEventListener('pointermove', dnd.onPointerMove)
  window.addEventListener('pointerup', dnd.onPointerUp)
  window.addEventListener('pointercancel', dnd.onPointerCancel)
  window.addEventListener('keydown', onStageKeydown)
  window.addEventListener('resize', updateRootSize)
  updateRootSize()
  void maybeInitialFit()
})
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', dnd.onPointerMove)
  window.removeEventListener('pointerup', dnd.onPointerUp)
  window.removeEventListener('pointercancel', dnd.onPointerCancel)
  window.removeEventListener('keydown', onStageKeydown)
  window.removeEventListener('resize', updateRootSize)
  if (highlightTimer) clearTimeout(highlightTimer)
})

const containerStyle = computed(() => ({
  transform: `translate(${transform.state.tx}px, ${transform.state.ty}px) scale(${transform.state.scale})`,
}))

/** 点阵地面（P0-3）：网格随缩放反向补偿、随平移对齐到内容原点 */
const stageStyle = computed(() => ({
  '--vs': String(transform.state.scale),
  '--vx': `${transform.state.tx}px`,
  '--vy': `${transform.state.ty}px`,
}))

// ---- 视口虚拟化：只渲染可视区 + 缓冲区内的表格（103 表/982 行规模下，
// 全量 DOM 使每次 transform 变化的 style/layout/paint 高达 100~200ms/帧）----
/** 表真实高度缓存：表挂载过才有值；虚拟化下视口外表不在 DOM，布局函数用缓存值或估算兜底 */
const tableHeightCache = new Map<string, number>()

/** 目录子项数变化（增删行）时使对应高度缓存失效：离屏表改了内容后仍按旧高度
 *  堆叠会在 relayout/shuffle 时产生重叠；已删除目录的缓存条目一并清理 */
watch(
  () => {
    const m = new Map<string, number>()
    for (const id of bookmarks.directoryIds) m.set(id, bookmarks.rawChildren(id).length)
    return m
  },
  (next, prev) => {
    if (!prev) return
    for (const [id, count] of next) {
      if (prev.get(id) !== count) tableHeightCache.delete(id)
    }
    for (const id of prev.keys()) {
      if (!next.has(id)) tableHeightCache.delete(id)
    }
  },
)

const rootSize = ref({ w: 0, h: 0 })

function updateRootSize() {
  const el = rootEl.value
  if (el) rootSize.value = { w: el.clientWidth, h: el.clientHeight }
}

// 专注模式显隐侧边栏后画布宽度变化：过渡前后各刷一次，保证虚拟化可视区计算正确
watch(
  () => settings.focusMode,
  () => {
    updateRootSize()
    window.setTimeout(updateRootSize, 320)
  },
)

/** 内容坐标下的可视矩形（含缓冲，缓冲量 = 1 个视口，快速拖动不闪） */
const visibleRect = computed(() => {
  const { w, h } = rootSize.value
  const { scale, tx, ty } = transform.state
  const padX = w / scale
  const padY = h / scale
  return {
    minX: (-tx - padX) / scale,
    minY: (-ty - padY) / scale,
    maxX: (w - tx + padX) / scale,
    maxY: (h - ty + padY) / scale,
  }
})

/** 首次 fit 期间临时关闭虚拟化：屏外表不挂载就只能按估算高度装箱（P0-2） */
const measureAll = ref(false)

const tableEntries = computed(() => {
  const all = bookmarks.directoryIds.map((id) => ({ id, pos: positions.positions[id] }))
  if (measureAll.value) {
    return all.filter((t): t is { id: string; pos: TablePos } => !!t.pos)
  }
  const r = visibleRect.value
  return all.filter((t): t is { id: string; pos: TablePos } => {
    if (!t.pos) return false
    const h = tableHeightCache.get(t.id) ?? TABLE_HEIGHT
    return t.pos.x < r.maxX && r.minX < t.pos.x + TABLE_WIDTH && t.pos.y < r.maxY && r.minY < t.pos.y + h
  })
})

/** B5：点击子目录行 -> 平移画布到该表（视口居中） */
function navigateToSubdir(dirId: string) {
  const pos = positions.positions[dirId]
  if (!pos) return
  transform.centerOn(pos.x, pos.y, TABLE_WIDTH, 200)
}

/** 控件动作与 transform 本地 state 双向同步（viewport store 负责持久化） */
function resetView() {
  viewport.reset()
  transform.state.scale = viewport.scale
  transform.state.tx = viewport.tx
  transform.state.ty = viewport.ty
}

/** 适应内容：默认现测（已挂载）+ 缓存 + 估算；首屏 fit 传入刚量好的整批高度 */
function fitContent(heights: Record<string, number> = heightsWithCache(bookmarks.directoryIds)) {
  const el = rootEl.value
  if (!el) return
  viewport.fitToContent(el.clientWidth, el.clientHeight, heights)
  transform.state.scale = viewport.scale
  transform.state.tx = viewport.tx
  transform.state.ty = viewport.ty
}

/** 一次性从 DOM 实测所有表的真实高度（offsetHeight 不受画布 scale 影响） */
function measureTableHeights(): Record<string, number> {
  const out: Record<string, number> = {}
  const els = document.querySelectorAll<HTMLElement>('.fb-table[data-dir-id]')
  for (const el of els) {
    const id = el.dataset.dirId
    if (id) {
      out[id] = el.offsetHeight
      tableHeightCache.set(id, out[id])
    }
  }
  return out
}

/** 高度快照：DOM 实测（写入缓存）∪ 既有缓存；虚拟化下视口外表用缓存或估算兜底 */
function heightsWithCache(dirIds: string[]): Record<string, number> {
  const measured = measureTableHeights()
  const out: Record<string, number> = {}
  for (const id of dirIds) out[id] = measured[id] ?? tableHeightCache.get(id) ?? TABLE_HEIGHT
  return out
}

/** 重新布局：DFS 序按真实表高竖向装箱铺满视口，随后适应内容展示 */
function relayout() {
  const el = rootEl.value
  if (!el) return
  const dirInfos = bookmarks.directoryIds.map((id) => {
    const dir = bookmarks.directory(id)!
    return { id: dir.id, parentId: dir.parentId }
  })
  const heights = heightsWithCache(bookmarks.directoryIds)
  const next = columnLayout(dirInfos, (dirId) => bookmarks.childSubdirs(dirId), el.clientWidth, el.clientHeight, heights)
  positions.replaceAll(next)
  fitContent()
}

/**
 * 首屏 fit（P0-2）：仅在「没有持久化视口」时触发一次。
 * 先让全部表挂载量到真实高度，再按真实高度装箱，最后适应内容——
 * 老用户已摆好的画布不受影响（有 saved 视口即跳过）。
 */
let initialFitDone = false

async function maybeInitialFit() {
  if (initialFitDone) return
  initialFitDone = true
  if (viewport.hasSaved) return
  if (!bookmarks.directoryIds.length || !positions.loaded) return
  const el = rootEl.value
  if (!el || el.clientWidth <= 0) return

  // 目录多时全量挂载代价过高，退回「已挂载实测 + 缓存/估算」
  const measureAllTables = bookmarks.directoryIds.length <= 60
  if (measureAllTables) {
    measureAll.value = true
    await nextTick()
  }
  const heights = heightsWithCache(bookmarks.directoryIds)
  const dirInfos = bookmarks.directoryIds.map((id) => {
    const dir = bookmarks.directory(id)!
    return { id: dir.id, parentId: dir.parentId }
  })
  positions.replaceAll(
    columnLayout(dirInfos, (dirId) => bookmarks.childSubdirs(dirId), el.clientWidth, el.clientHeight, heights),
  )
  if (measureAllTables) {
    measureAll.value = false
    await nextTick()
  }
  fitContent(heights)
}

/** 随机打乱：洗牌后按列轮流分配，列内按真实表高堆叠（不叠加）；随后适应内容展示 */
function shuffle() {
  const el = rootEl.value
  if (!el) return
  positions.replaceAll(randomLayout(bookmarks.directoryIds, el.clientWidth, el.clientHeight, heightsWithCache(bookmarks.directoryIds)))
  fitContent()
}

// ---- 画布空白右键菜单（N 域，方案 D）----
// 表格/行右键在其自身 handler 内 stopPropagation，此处只接「空白处」；
// 右键拖拽平移结束时 suppressNext 置位：全部挂接点（含此处）均不弹菜单。
function onStageContextMenu(e: MouseEvent) {
  if (ctxMenu.suppressNext) {
    ctxMenu.suppressNext = false
    e.preventDefault()
    return
  }
  e.preventDefault()
  ctxMenu.open({
    x: e.clientX,
    y: e.clientY,
    header: {
      kind: 'canvas',
      title: t('ctx.canvas'),
      subtitle: t('sidebar.bookmarkCount', { count: bookmarks.bookmarkCount }),
    },
    groups: [
      {
        label: t('ctx.groupView'),
        items: [
          { id: 'relayout', label: t('controls.relayout'), icon: ICONS.RELAYOUT, run: relayout },
          { id: 'shuffle', label: t('controls.shuffle'), icon: ICONS.SHUFFLE, run: shuffle },
          { id: 'fit', label: t('controls.fitContent'), icon: ICONS.FIT, run: fitContent },
          { id: 'reset', label: t('controls.reset'), icon: ICONS.RESET, run: resetView },
        ],
      },
    ],
  })
}

// ---- 侧边栏定位 + 高亮 ----

/** 侧边栏单击目录：前置该表层级 + 平移画布使该表居中 */
function onLocateDir(dirId: string) {
  positions.raiseTable(dirId)
  const pos = positions.positions[dirId]
  if (pos) transform.centerOn(pos.x, pos.y, TABLE_WIDTH, TABLE_HEIGHT)
}

/** 展开从根到 dirId 的祖先链（定位前调用，确保目标表在树中可见） */
function expandAncestors(dirId: string) {
  let cur: string | null = dirId
  while (cur) {
    sidebar.ensureExpanded(cur)
    const d = bookmarks.directory(cur)
    cur = d?.parentId ?? null
  }
}

const highlightBookmarkId = ref<string | null>(null)
let highlightTimer: ReturnType<typeof setTimeout> | null = null

/** 侧边栏单击书签：定位到父目录表（前置层级）+ 闪烁高亮该行；revealInTree 时同步展开并揭示侧边栏树中对应叶 */
function onLocateBookmark(id: string, revealInTree = false) {
  const it = bookmarks.bookmark(id)
  if (!it) return
  expandAncestors(it.parentId)
  positions.raiseTable(it.parentId)
  const pos = positions.positions[it.parentId]
  if (pos) transform.centerOn(pos.x, pos.y, TABLE_WIDTH, TABLE_HEIGHT)
  highlightBookmarkId.value = id
  if (highlightTimer) clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => {
    highlightBookmarkId.value = null
    highlightTimer = null
  }, 1800)
  if (revealInTree) void revealLeafInSidebar(id)
}

/** 搜索定位联动侧边栏：树展开后（nextTick 等 DOM 更新）滚动到对应书签叶并闪烁提示 */
async function revealLeafInSidebar(id: string) {
  await nextTick()
  const el = document.querySelector(`[data-leaf-id="${CSS.escape(id)}"]`)
  if (!(el instanceof HTMLElement)) return
  el.scrollIntoView({ block: 'nearest' })
  // 重触发动画：先移除类，强制回流后再加回
  el.classList.remove('locate-flash')
  void el.offsetWidth
  el.classList.add('locate-flash')
  setTimeout(() => el.classList.remove('locate-flash'), 1800)
}

// ---- 搜索书签（I 域，常驻）----

const searchMatches = ref<string[]>([])
const searchActive = ref(0)
/** 本次搜索的视口快照：查询空→非空边沿抓取（Esc 恢复，I3）；null = 不在搜索漫游态 */
let viewportSnapshot: { scale: number; tx: number; ty: number } | null = null
const searchBoxRef = ref<InstanceType<typeof SearchBox> | null>(null)

/** Enter 确认：结束本次搜索（清空查询、解除持久化暂停，视口留在当前匹配处） */
function confirmSearch() {
  endSearch(null)
}

/** Esc / 取消：结束本次搜索并恢复开始前视口 */
function cancelSearch() {
  endSearch(viewportSnapshot)
}

function endSearch(snap: { scale: number; tx: number; ty: number } | null) {
  searchBoxRef.value?.clear()
  transform.setPersistSuspended(false)
  viewportSnapshot = null
  searchMatches.value = []
  searchActive.value = 0
  if (snap) {
    transform.state.scale = snap.scale
    transform.state.tx = snap.tx
    transform.state.ty = snap.ty
    viewport.set(snap.scale, snap.tx, snap.ty)
  }
}

/** I3：输入即实时定位首个匹配；空→非空边沿抓快照并暂停视口持久化，清空则结束漫游态 */
function onSearchQuery(q: string) {
  searchMatches.value = searchBookmarks(bookmarks.tree, bookmarks.rootId, q)
  searchActive.value = 0
  if (!q.trim()) {
    transform.setPersistSuspended(false)
    viewportSnapshot = null
    return
  }
  if (!viewportSnapshot) {
    viewportSnapshot = { scale: transform.state.scale, tx: transform.state.tx, ty: transform.state.ty }
    transform.setPersistSuspended(true)
  }
  if (searchMatches.value.length) onLocateBookmark(searchMatches.value[0], true)
}

/** ↑/↓：切换匹配项，画布逐步跟随 */
function onSearchSelect(index: number) {
  if (!searchMatches.value.length) return
  searchActive.value = index
  onLocateBookmark(searchMatches.value[index], true)
}

/** Ctrl+F 聚焦搜索框（I1，常驻）；输入框内的按键由 SearchBox 自行处理 */
function onStageKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    settings.setFocusMode(false) // 专注模式下搜索框不可见，先退出
    searchBoxRef.value?.focus()
    return
  }
  // H：专注模式切换（输入框/可编辑元素内不响应）
  const target = e.target as HTMLElement | null
  if (
    (e.key === 'h' || e.key === 'H') &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !/^(INPUT|TEXTAREA)$/.test(target?.tagName || '') &&
    !target?.isContentEditable
  ) {
    e.preventDefault()
    settings.toggleFocusMode()
  }
}

// ---- 清除空目录（J 域）----

const cleanupConfirmVisible = ref(false)
const cleanupDirs = ref<string[]>([])

function dirLabel(id: string): string {
  const d = bookmarks.directory(id)
  if (!d) return id
  return `${d.title || t('common.untitled')}（${d.path || '—'}）`
}

/** J2：收集最外层空目录，弹清单确认 */
function requestCleanup() {
  cleanupDirs.value = collectEmptyDirs(bookmarks.tree, bookmarks.rootId)
  if (!cleanupDirs.value.length) {
    toastStore.show(t('cleanup.none'))
    return
  }
  cleanupConfirmVisible.value = true
}

/** J3：逐棵复用 deleteDirectory（乐观更新 + 回收站 capture + 失败回滚 + toast）。
 *  单棵失败即停止本轮（已删的不回滚）；逐棵重判：前一棵可能已级联带走后面的（onRemoved 对账后消失）。 */
async function performCleanup() {
  cleanupConfirmVisible.value = false
  const targets = cleanupDirs.value
  cleanupDirs.value = []
  let done = 0
  for (const id of targets) {
    if (!bookmarks.directory(id)) continue
    const ok = await bookmarks.deleteDirectory(id)
    if (!ok) {
      toastStore.show(t('cleanup.failed', { count: done }))
      return
    }
    done++
  }
  toastStore.show(t('cleanup.done', { count: done }))
}

// ---- 去重（K 域）与导入导出（L 域）----

/** 进入去重视图时清态，保证每次都从「开始检测」开始 */
function openDedupe() {
  dedupe.reset()
  dedupeOpen.value = true
}

function closeDedupe() {
  dedupeOpen.value = false
  dedupe.reset()
}

/** 选中导入文件后先解析预览；成功开弹窗，失败按错误类型 toast */
function onImportText(text: string) {
  io.loadPreview(text)
  if (io.previewError) {
    toastStore.show(t(`io.${io.previewError}`), 'error')
    return
  }
  importOpen.value = true
}
</script>

<template>
  <div class="stage-wrap">
    <!-- 专注模式下侧边栏复用自身折叠窄条效果（组件内处理，M 域） -->
    <Sidebar :drag="sidebarDrag" @locate="onLocateDir" @locate-bookmark="onLocateBookmark" />

    <div ref="rootEl" class="stage" :class="{ panning }" :style="stageStyle" @contextmenu="onStageContextMenu">
      <div class="world" :style="containerStyle">
        <DirectoryTable
          v-for="entry in tableEntries"
          :key="entry.id"
          :dir-id="entry.id"
          :x="entry.pos.x"
          :y="entry.pos.y"
          :z="entry.pos.z"
          :dragging="dndActive"
          :drop-highlight="dndDropTarget?.tableId === entry.id"
          :drop-line="dndDropTarget?.tableId === entry.id ? dndDropTarget : null"
          :dragging-bookmark-id="draggingBookmarkId"
          :dragging-dir-id="draggingDirId"
          :highlight-bookmark-id="highlightBookmarkId"
          :table-dragging="draggingTableId === entry.id"
          @header-pointerdown="(e: PointerEvent) => dnd.onHeaderPointerDown(e, entry.id)"
          @row-pointerdown="(e: PointerEvent, bookmarkId: string) => dnd.onRowPointerDown(e, bookmarkId)"
          @dir-pointerdown="(e: PointerEvent, dirId: string) => dnd.onDirPointerDown(e, dirId)"
          @navigate="navigateToSubdir"
        />
      </div>

      <!-- 拖拽幽灵（C2/C6）：行样式的拖拽副本，跟随光标（屏幕坐标）；目录拖拽无 url，仅显示标题 -->
      <div v-if="dndGhost" class="ghost" :style="{ left: `${dndGhost.x + 12}px`, top: `${dndGhost.y + 12}px` }">
        <div class="ghost-title">{{ dndGhost.text }}</div>
        <div v-if="dndGhost.url" class="ghost-url">{{ dndGhost.url }}</div>
      </div>

      <ToastHost />
    </div>

    <!-- 右上角簇：搜索框紧贴操作栏（I1 布局调整）；专注模式下组整体滑出，切换钮独立保留 -->
    <div class="top-right">
      <div class="top-right-group" :class="{ 'focus-hidden': settings.focusMode }">
        <SearchBox
          ref="searchBoxRef"
          :active="searchActive"
          :total="searchMatches.length"
          @query="onSearchQuery"
          @select="onSearchSelect"
          @confirm="confirmSearch"
          @cancel="cancelSearch"
        />

        <CanvasControls
          :trash-count="trash.count"
          @open-trash="trashOpen = true"
          @request-cleanup="requestCleanup"
          @open-dedupe="openDedupe"
          @import-text="onImportText"
          @export="(kind) => io.download(kind)"
        />
      </div>

      <!-- 专注模式切换钮（M 域）：独立于操作栏右侧；半透明常态，专注态实心高亮 -->
      <button
        type="button"
        class="focus-toggle"
        :class="{ active: settings.focusMode }"
        :title="settings.focusMode ? $t('controls.focusOff') : $t('controls.focusOn')"
        :aria-label="settings.focusMode ? $t('controls.focusOff') : $t('controls.focusOn')"
        :aria-pressed="settings.focusMode"
        @click="settings.toggleFocusMode()"
      >
        <FontAwesomeIcon :icon="settings.focusMode ? ICONS.FOCUS_OFF : ICONS.FOCUS_ON" />
      </button>
    </div>

    <!-- 视图布局控件（右下角，A5 拆分）：缩放 / 复位 / 适应 / 重排 / 打乱；专注模式下整体滑出隐藏 -->
    <ViewControls
      class="focus-hidden"
      :class="{ 'view-controls-hidden': settings.focusMode }"
      :scale="transform.state.scale"
      @zoom-in="() => transform.zoomStep(1.2)"
      @zoom-out="() => transform.zoomStep(1 / 1.2)"
      @set-scale="(value) => transform.setScale(value)"
      @reset-scale="() => transform.setScale(1)"
      @fit="() => fitContent()"
      @relayout="relayout"
      @shuffle="shuffle"
    />

    <!-- 回收站全屏覆盖视图（不跳转、不离开画布） -->
    <TrashView v-if="trashOpen" @close="trashOpen = false" />

    <!-- 去重全屏覆盖视图（K 域，交互对齐回收站） -->
    <DedupeView v-if="dedupeOpen" @close="closeDedupe" />

    <!-- 导入预览弹窗（L4） -->
    <ImportPreviewModal v-if="importOpen" @close="importOpen = false" />

    <!-- 全局自定义右键菜单（N 域）：单例，Teleport 到 body -->
    <CtxMenu />

    <!-- 清除空目录确认弹窗（J2）：列出将删清单，超 8 条折叠计数 -->
    <Teleport to="body">
      <div v-if="cleanupConfirmVisible" class="modal-mask" @click="cleanupConfirmVisible = false">
        <div class="modal" @click.stop>
          <p class="modal-text">{{ $t('cleanup.confirmTitle') }}</p>
          <ul class="cleanup-list">
            <li v-for="id in cleanupDirs.slice(0, 8)" :key="id">{{ dirLabel(id) }}</li>
          </ul>
          <p v-if="cleanupDirs.length > 8" class="cleanup-more">
            {{ $t('cleanup.more', { count: cleanupDirs.length - 8 }) }}
          </p>
          <div class="modal-actions">
            <button type="button" class="modal-btn" @click="cleanupConfirmVisible = false">{{ $t('common.cancel') }}</button>
            <button type="button" class="modal-btn danger" @click="performCleanup">{{ $t('cleanup.confirmAction') }}</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
