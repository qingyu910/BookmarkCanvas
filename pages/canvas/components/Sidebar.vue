<script setup lang="ts">
/**
 * 左侧书签树侧边栏（A 域扩展）。
 * - 可折叠（收成窄条）、可拖分隔条调宽（fb_sidebar 持久化）
 * - 完整书签树：目录可展开/折叠、书签为叶子
 * - 单击定位、双击编辑、删除、拖拽移动（见 SidebarTreeNode）
 * - 头部工具区：新建书签/新建文件夹（落点书签栏根，内联命名经 ctx 分发到树节点）
 * - 底部工具区：语言切换（从右上角控件区迁入）
 * 拖拽事件在此挂窗口监听（与画布拖拽独立），命中检测走 useSidebarDrag。
 */
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue'
import type { Ref } from 'vue'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { useSidebarStore } from '../../../src/stores/sidebar'
import { useSettingsStore } from '../../../src/stores/settings'
import type { SidebarDrag } from '../composables/useSidebarDrag'
import { ICONS } from '../../../src/lib/icons'
import SidebarTreeNode from './SidebarTreeNode.vue'
import SettingsPopover from './SettingsPopover.vue'

const emit = defineEmits<{
  locate: [dirId: string]
  locateBookmark: [bookmarkId: string]
}>()

const props = defineProps<{ drag: SidebarDrag }>()

const bookmarks = useBookmarksStore()
const sidebar = useSidebarStore()
const settings = useSettingsStore()
const drag = props.drag

/** 头部空间不足时先牺牲总数胶囊（<236px），保住标题与动作按钮 */
const headCompact = computed(() => sidebar.width < 236)

/** 专注模式（M 域）复用侧边栏自身折叠效果：窄条态 = 用户折叠 或 专注模式强制 */
const effectiveCollapsed = computed(() => sidebar.collapsed || settings.focusMode)

/** 窄条上的展开钮：专注模式下点击 = 退出专注模式（恢复完整侧边栏），否则走原折叠切换 */
function onExpandClick() {
  if (settings.focusMode) {
    settings.setFocusMode(false)
  } else {
    sidebar.toggleCollapse()
  }
}

// ---- 头部工具区：动作全部常驻可见（新建书签 / 新建文件夹 / 展开全部 / 全部收起 / 收起侧栏）----

const rootId = computed(() => bookmarks.rootId)
/** 顶层目录（跳过空名的根容器，直接渲染书签栏/其他书签等） */
const topDirIds = computed(() => (rootId.value ? bookmarks.childSubdirs(rootId.value) : []))

// ---- 新建文件夹（N 域）----
// 头部按钮落在书签栏根（root 的第一个目录子级，与 io.ts bookmarkBarIdOf 同语义）；
// 节点级入口由 SidebarTreeNode 经 ctx.folderCreate.open 发起。
// 状态 = 正在内联命名的目录 id；保存/取消由树节点完成并调 close。
const creatingFolderIn = ref<string | null>(null)
const folderCreate = {
  targetId: creatingFolderIn as Ref<string | null>,
  open(dirId: string) {
    sidebar.ensureExpanded(dirId)
    creatingFolderIn.value = dirId
  },
  close() {
    creatingFolderIn.value = null
  },
}
// ---- 新建书签（N 域）：与新建文件夹同构，内联行为 标题+URL 双输入 ----
const creatingBookmarkIn = ref<string | null>(null)
const bookmarkCreate = {
  targetId: creatingBookmarkIn as Ref<string | null>,
  open(dirId: string) {
    sidebar.ensureExpanded(dirId)
    creatingBookmarkIn.value = dirId
  },
  close() {
    creatingBookmarkIn.value = null
  },
}
/** 书签栏 = 根的第一个目录子级（Chrome 固定顺序：书签栏/其他书签/移动设备书签） */
const bookmarkBarId = computed<string | null>(() => {
  const rid = rootId.value
  if (!rid) return null
  for (const id of bookmarks.rawChildren(rid)) {
    if (bookmarks.tree.nodes[id]?.url == null) return id
  }
  return null
})

function startFolderInBookmarkBar() {
  if (bookmarkBarId.value) folderCreate.open(bookmarkBarId.value)
}

function startBookmarkInBookmarkBar() {
  if (bookmarkBarId.value) bookmarkCreate.open(bookmarkBarId.value)
}

provide('fb-sidebar-ctx', {
  locateDir: (dirId: string) => emit('locate', dirId),
  locateBookmark: (id: string) => emit('locateBookmark', id),
  drag,
  folderCreate,
  bookmarkCreate,
})
/** 有子项的目录 id（一键展开的目标集合；折叠按钮恒可用） */
const collapsibleDirIds = computed(() =>
  bookmarks.directoryIds.filter(
    (id) => bookmarks.childSubdirs(id).length + bookmarks.childBookmarks(id).length > 0,
  ),
)
/** 是否存在收起的目录（决定「全部展开」按钮可用性） */
const hasCollapsedDir = computed(() =>
  collapsibleDirIds.value.some((id) => !sidebar.expandedDirIds.includes(id)),
)

function collapseAllDirs() {
  sidebar.collapseAll()
}

function expandAllDirs() {
  sidebar.expandAll(collapsibleDirIds.value)
}

/** 分隔条拖拽调宽 */
let resizing: { startX: number; startW: number } | null = null
function onSplitterDown(e: PointerEvent) {
  if (e.button !== 0) return
  e.preventDefault()
  resizing = { startX: e.clientX, startW: sidebar.width }
  ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
}
function onSplitterMove(e: PointerEvent) {
  if (!resizing) return
  sidebar.setWidth(resizing.startW + (e.clientX - resizing.startX))
}
function onSplitterUp(e: PointerEvent) {
  if (!resizing) return
  resizing = null
  try {
    ;(e.target as HTMLElement).releasePointerCapture(e.pointerId)
  } catch {
    /* pointer 已释放 */
  }
}

// 拖拽窗口级监听（与画布拖拽同模式）
onMounted(() => {
  window.addEventListener('pointermove', drag.onPointerMove)
  window.addEventListener('pointerup', drag.onPointerUp)
  window.addEventListener('pointercancel', drag.onPointerCancel)
})
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', drag.onPointerMove)
  window.removeEventListener('pointerup', drag.onPointerUp)
  window.removeEventListener('pointercancel', drag.onPointerCancel)
})

const dndActive = drag.active
const ghost = drag.ghost
const dropTarget = drag.dropTarget
/** 插入线 y（屏幕坐标），模板里用 */
const dropLineTop = computed(() => {
  const t = dropTarget.value
  return t && t.kind === 'slot' ? t.lineY : null
})
</script>

<template>
  <aside
    class="sidebar"
    :class="{ collapsed: effectiveCollapsed, 'dnd-active': dndActive }"
    :style="{ width: effectiveCollapsed ? undefined : `${sidebar.width}px` }"
  >
    <template v-if="!effectiveCollapsed">
      <div class="sidebar-head">
        <span class="sidebar-title">{{ $t('sidebar.title') }}</span>
        <span v-if="!headCompact" class="sidebar-count" :title="$t('sidebar.bookmarkCount', { count: bookmarks.bookmarkCount })">
          {{ bookmarks.bookmarkCount }}
        </span>
        <span class="head-spacer" />
        <div class="sidebar-tools">
          <button type="button" class="sidebar-tool-btn" :title="$t('dir.newBookmark')" :aria-label="$t('dir.newBookmark')" :disabled="!bookmarkBarId" @click="startBookmarkInBookmarkBar"><FontAwesomeIcon :icon="ICONS.BOOKMARK" /></button>
          <button type="button" class="sidebar-tool-btn" :title="$t('sidebar.newFolder')" :aria-label="$t('sidebar.newFolder')" :disabled="!bookmarkBarId" @click="startFolderInBookmarkBar"><FontAwesomeIcon :icon="ICONS.FOLDER_PLUS" /></button>
          <button type="button" class="sidebar-tool-btn" :title="$t('sidebar.expandAll')" :aria-label="$t('sidebar.expandAll')" :disabled="!hasCollapsedDir" @click="expandAllDirs"><FontAwesomeIcon :icon="ICONS.EXPAND_ALL" /></button>
          <button type="button" class="sidebar-tool-btn" :title="$t('sidebar.collapseAll')" :aria-label="$t('sidebar.collapseAll')" :disabled="!collapsibleDirIds.length" @click="collapseAllDirs"><FontAwesomeIcon :icon="ICONS.COLLAPSE_ALL" /></button>
          <button type="button" class="collapse-btn" :title="$t('sidebar.collapseSidebar')" :aria-label="$t('sidebar.collapseSidebar')" @click="sidebar.toggleCollapse"><FontAwesomeIcon :icon="ICONS.SIDEBAR_HIDE" /></button>
        </div>
      </div>
      <div class="sidebar-body" role="tree" :aria-label="$t('sidebar.title')">
        <SidebarTreeNode v-for="id in topDirIds" :key="id" :dir-id="id" :depth="0" />
        <p v-if="!topDirIds.length" class="sidebar-empty">{{ $t('sidebar.noData') }}</p>
      </div>

      <!-- 底部（P1-2）：只留一个设置入口，语言/图标/外观都收进弹层 -->
      <div class="sidebar-foot">
        <SettingsPopover direction="up" />
      </div>

    </template>

    <!-- 折叠态：展开按钮 + 主题/语言（窄条内竖排图标） -->
    <template v-else>
      <button type="button" class="expand-btn" :title="$t('sidebar.expandSidebar')" :aria-label="$t('sidebar.expandSidebar')" @click="onExpandClick"><FontAwesomeIcon :icon="ICONS.SIDEBAR_SHOW" /></button>
      <div class="sidebar-foot collapsed">
        <SettingsPopover direction="up" />
      </div>
    </template>

    <!-- 分隔条（折叠态不显示） -->
    <div
      v-if="!effectiveCollapsed"
      class="splitter"
      @pointerdown="onSplitterDown"
      @pointermove="onSplitterMove"
      @pointerup="onSplitterUp"
    />

    <!-- 拖拽幽灵（屏幕坐标，复用画布幽灵样式族） -->
    <div v-if="ghost" class="sidebar-ghost" :style="{ left: `${ghost.x + 12}px`, top: `${ghost.y + 12}px` }">
      {{ ghost.text }}
    </div>

    <!-- 插入线（fixed，覆盖在树上） -->
    <div
      v-if="dropLineTop != null"
      class="sidebar-drop-line"
      :style="{ top: `${dropLineTop}px`, left: '8px', width: `${Math.max(0, sidebar.width - 16)}px` }"
    />
  </aside>
</template>
