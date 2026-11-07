<script setup lang="ts">
/**
 * 侧边栏树节点（递归）：目录节点。
 * - 三角点击 -> 展开/折叠
 * - 标签单击 -> 定位到画布对应表（ctx.locateDir）
 * - 标签双击 -> 内联改目录名（bookmarks.renameDirectory）
 * - 新建按钮 -> 内联新建书签/子目录（ctx.bookmarkCreate / ctx.folderCreate，保存才真正 create）
 * - 删除按钮 -> bookmarks.deleteDirectory（空目录直删、非空弹确认；根目录禁用）
 * - 拖拽标签 -> 目录移动（ctx.drag，环检测在 composable）
 * 子项渲染：原始混合顺序（B2 新语义，与画布表格一致），其间插入拖拽落点槽。
 */
import { computed, inject, nextTick, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { useSidebarStore } from '../../../src/stores/sidebar'
import { useToastStore } from '../../../src/stores/toast'
import { useSettingsStore } from '../../../src/stores/settings'
import { useCtxMenuStore } from '../../../src/stores/ctxMenu'
import { useConnectivityStore } from '../../../src/stores/connectivity'
import { ICONS } from '../../../src/lib/icons'
import { shouldSuppressClick } from '../../../src/lib/dragGuard'
import type { useSidebarDrag } from '../composables/useSidebarDrag'

interface SidebarCtx {
  locateDir: (dirId: string) => void
  locateBookmark: (id: string) => void
  drag: ReturnType<typeof useSidebarDrag>
  /** 新建文件夹（N 域）：targetId = 正在内联命名的目录 id */
  folderCreate: {
    targetId: Ref<string | null>
    open: (dirId: string) => void
    close: () => void
  }
  /** 新建书签（N 域）：与 folderCreate 同构，内联行为 标题+URL 双输入 */
  bookmarkCreate: {
    targetId: Ref<string | null>
    open: (dirId: string) => void
    close: () => void
  }
}

const props = defineProps<{ dirId: string; depth: number }>()
const bookmarks = useBookmarksStore()
const sidebar = useSidebarStore()
const toast = useToastStore()
const settings = useSettingsStore()
const ctxMenu = useCtxMenuStore()
const connStore = useConnectivityStore()
const ctx = inject<SidebarCtx>('fb-sidebar-ctx')!
const { t } = useI18n()

const dir = computed(() => bookmarks.directory(props.dirId))
const isProtected = computed(() => bookmarks.isProtectedDir(props.dirId))
const expanded = computed(() => sidebar.isDirExpanded(props.dirId))

// ---- 子项显示顺序（原始混合顺序，B2 新语义）----
// 拖拽落点按行 rect 半区换算（见 useSidebarDrag），不依赖独立槽元素。
const displayIds = computed<string[]>(() => bookmarks.rawChildren(props.dirId))
const isDirId = (id: string): boolean => bookmarks.tree.nodes[id]?.url == null
const hasChildren = computed(() => displayIds.value.length > 0)

// 拖拽视觉反馈
const dropDirTarget = computed(
  () => ctx.drag.dropTarget.value?.kind === 'dir' && ctx.drag.dropTarget.value.dirId === props.dirId,
)
const isDragSource = computed(
  () => ctx.drag.dragging.value?.kind === 'dir' && ctx.drag.dragging.value.id === props.dirId,
)

// ---- 展开/折叠 ----
function toggleExpand(e: MouseEvent) {
  e.stopPropagation()
  if (hasChildren.value || expanded.value) sidebar.toggleDir(props.dirId)
}

// ---- 定位 ----
function onLabelClick() {
  if (shouldSuppressClick()) return
  ctx.locateDir(props.dirId)
}

// ---- 内联改名 ----
const editing = ref(false)
const nameDraft = ref('')
let editCancelled = false

function startEdit(e: MouseEvent) {
  e.stopPropagation()
  beginEdit()
}

/** 无参版：右键菜单「重命名」复用 */
function beginEdit() {
  if (!dir.value || isProtected.value) return
  nameDraft.value = dir.value.title
  editCancelled = false
  editing.value = true
}
async function saveName() {
  if (editCancelled) {
    editCancelled = false
    return
  }
  editing.value = false
  const d = dir.value
  const title = nameDraft.value.trim()
  if (!d || !title || title === d.title) return
  // store action：乐观更新 + 失败回滚 + toast（onChanged 事件对账幂等）
  await bookmarks.renameDirectory(d.id, title)
}
function cancelName() {
  editCancelled = true
  editing.value = false
}

// ---- 新建子文件夹（N 域）----
// 入口：节点 hover 的 +目录按钮（本目录）或侧边栏头部按钮（书签栏根，ctx 分发到此）。
// 交互与画布表格一致：保存才 createDirectory，取消丢弃（不产生垃圾节点）。
const creatingDir = computed(() => ctx.folderCreate.targetId.value === props.dirId)
const newDirTitle = ref('')
const newDirInputRef = ref<HTMLInputElement | null>(null)

watch(creatingDir, (on) => {
  if (!on) return
  newDirTitle.value = ''
  nextTick(() => {
    newDirInputRef.value?.focus()
    newDirInputRef.value?.scrollIntoView({ block: 'nearest' })
  })
})

function startNewDir(e: MouseEvent) {
  e.stopPropagation()
  ctx.folderCreate.open(props.dirId)
}

async function commitNewDir() {
  if (!creatingDir.value) return
  const title = newDirTitle.value.trim() || t('common.untitled')
  ctx.folderCreate.close()
  // index：最后一个目录之后（F5 新语义；无目录落表尾），与画布表格新建子目录对称
  await bookmarks.createDirectory({
    parentId: props.dirId,
    title,
    index: bookmarks.dirSlotToApiIndex(props.dirId),
  })
}

function cancelNewDir() {
  ctx.folderCreate.close()
}

// ---- 树节点右键菜单（N 域，方案 D）----
function onNodeContextMenu(e: MouseEvent) {
  const d = dir.value
  if (!d) return
  if (editing.value) {
    // 改名输入框保留浏览器原生菜单：阻止冒泡
    e.stopPropagation()
    return
  }
  e.preventDefault()
  e.stopPropagation()
  ctxMenu.open({
    x: e.clientX,
    y: e.clientY,
    header: { kind: 'dir', title: d.title || t('common.untitled'), subtitle: d.path },
    groups: [
      {
        label: t('ctx.groupBrowse'),
        items: [
          { id: 'locate', label: t('ctx.locateCanvas'), icon: ICONS.FIT, run: () => ctx.locateDir(props.dirId) },
          {
            id: 'toggle',
            label: expanded.value ? t('sidebar.collapseDir') : t('sidebar.expandDir'),
            icon: ICONS.CHEVRON_RIGHT,
            disabled: !hasChildren.value,
            run: () => sidebar.toggleDir(props.dirId),
          },
        ],
      },
      {
        label: t('ctx.groupNew'),
        items: [
          { id: 'newBookmark', label: t('dir.newBookmark'), icon: ICONS.BOOKMARK, run: () => ctx.bookmarkCreate.open(props.dirId) },
          { id: 'newSubdir', label: t('dir.newSubdir'), icon: ICONS.FOLDER_PLUS, run: () => ctx.folderCreate.open(props.dirId) },
        ],
      },
      {
        label: t('ctx.groupEdit'),
        items: [{ id: 'rename', label: t('common.rename'), icon: ICONS.EDIT, disabled: isProtected.value, run: beginEdit }],
      },
      {
        label: t('ctx.groupDanger'),
        danger: true,
        items: [
          { id: 'delete', label: t('common.delete'), icon: ICONS.DELETE, danger: true, disabled: isProtected.value, run: requestDelete },
        ],
      },
    ],
  })
}

// ---- 新建书签（N 域）：与新建文件夹同构；交互与画布表格一致（URL 必填） ----
const creatingBookmark = computed(() => ctx.bookmarkCreate.targetId.value === props.dirId)
const newBmTitle = ref('')
const newBmUrl = ref('')
const newBmTitleRef = ref<HTMLInputElement | null>(null)

watch(creatingBookmark, (on) => {
  if (!on) return
  newBmTitle.value = ''
  newBmUrl.value = ''
  nextTick(() => {
    newBmTitleRef.value?.focus()
    newBmTitleRef.value?.scrollIntoView({ block: 'nearest' })
  })
})

function startNewBookmark(e: MouseEvent) {
  e.stopPropagation()
  ctx.bookmarkCreate.open(props.dirId)
}

async function commitNewBookmark() {
  if (!creatingBookmark.value) return
  const title = newBmTitle.value.trim()
  const url = newBmUrl.value.trim()
  if (!url) {
    toast.show(t('bookmark.urlEmpty'))
    return
  }
  ctx.bookmarkCreate.close()
  // index 定位到书签区末尾（B2：书签在前、子目录在后），与画布表格新建书签对称
  const index = bookmarks.bookmarkSlotToApiIndex(props.dirId, bookmarks.childBookmarks(props.dirId).length)
  await bookmarks.createBookmark({ parentId: props.dirId, title, url, index })
}

function cancelNewBookmark() {
  ctx.bookmarkCreate.close()
}

// ---- 拖拽 ----
function onLabelPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  if (isProtected.value) return // 根/书签栏/其他书签/受管目录不可拖拽移动
  const d = dir.value
  if (!d) return
  ctx.drag.onLabelPointerDown(e, { kind: 'dir', id: props.dirId })
}

// ---- 删除 ----
const deleteConfirmVisible = ref(false)
const isEmpty = computed(() => displayIds.value.length === 0)

function onRequestDelete(e: MouseEvent) {
  e.stopPropagation()
  requestDelete()
}

/** 无参版：右键菜单「删除目录」复用（空目录直删、非空弹确认） */
function requestDelete() {
  if (isEmpty.value) {
    performDelete()
    return
  }
  deleteConfirmVisible.value = true
}
/** store action：乐观删除 + 失败恢复子树 + toast；positions 由 App 的 watcher 清理 */
function performDelete() {
  const d = dir.value
  if (!d) return
  deleteConfirmVisible.value = false
  void bookmarks.deleteDirectory(d.id)
}

// ---- 书签行（叶子）----
/** 单击定位到父目录表 + 高亮该行 */
function onBookmarkClick(id: string) {
  if (shouldSuppressClick()) return
  ctx.locateBookmark(id)
}

const bookmarkEditingId = ref<string | null>(null)
const bmTitleDraft = ref('')
const bmUrlDraft = ref('')
let bmEditCancelled = false

function startBookmarkEdit(e: MouseEvent, id: string) {
  e.stopPropagation()
  beginBookmarkEdit(id)
}

/** 无参版：右键菜单「编辑标题 / URL」复用 */
function beginBookmarkEdit(id: string) {
  const it = bookmarks.bookmark(id)
  if (!it) return
  bmTitleDraft.value = it.title
  bmUrlDraft.value = it.url
  bmEditCancelled = false
  bookmarkEditingId.value = id
}
async function saveBookmarkEdit() {
  if (bmEditCancelled) {
    bmEditCancelled = false
    return
  }
  const id = bookmarkEditingId.value
  bookmarkEditingId.value = null
  const it = id ? bookmarks.bookmark(id) : null
  if (!it || !id) return
  const title = bmTitleDraft.value.trim()
  const url = bmUrlDraft.value.trim()
  if (!url) {
    toast.show(t('bookmark.urlEmpty'))
    return
  }
  await bookmarks.editBookmark(id, { title, url })
}
function cancelBookmarkEdit() {
  bmEditCancelled = true
  bookmarkEditingId.value = null
}

/** 书签行拖拽 */
function onBookmarkPointerDown(e: PointerEvent, id: string) {
  if (e.button !== 0) return
  if (!bookmarks.bookmark(id)) return
  ctx.drag.onLabelPointerDown(e, { kind: 'bookmark', id })
}

/** 书签删除 */
function onBookmarkDelete(e: MouseEvent, id: string) {
  e.stopPropagation()
  requestBookmarkDelete(id)
}

/** 待删书签确认弹窗状态（与画布书签行一致的自定义弹窗，不用 window.confirm） */
const bookmarkDeleteTarget = ref<{ id: string; label: string } | null>(null)

/** 无参版：右键菜单「删除书签」复用（确认策略与按钮一致） */
function requestBookmarkDelete(id: string) {
  const it = bookmarks.bookmark(id)
  if (!it) return
  if (settings.skipDeleteConfirm) {
    performBookmarkRemove(id)
    return
  }
  bookmarkDeleteTarget.value = { id, label: it.title || it.url }
}

function confirmBookmarkDelete() {
  const target = bookmarkDeleteTarget.value
  bookmarkDeleteTarget.value = null
  if (target) performBookmarkRemove(target.id)
}

/** store action：乐观删除 + 失败回滚 + toast */
function performBookmarkRemove(id: string) {
  void bookmarks.deleteBookmark(id)
}

/** 该书签叶是否正被拖拽（淡化源行） */
function isLeafDragSource(id: string): boolean {
  const d = ctx.drag.dragging.value
  return !!d && d.kind === 'bookmark' && d.id === id
}

/** 书签叶显示名 / hover URL */
function leafLabel(id: string): string {
  const it = bookmarks.bookmark(id)
  return it?.title || it?.url || ''
}
function leafUrl(id: string): string {
  return bookmarks.bookmark(id)?.url ?? ''
}

// ---- 书签叶右键菜单（N 域，方案 D）：与画布书签行同构 ----
function onLeafContextMenu(e: MouseEvent, id: string) {
  const it = bookmarks.bookmark(id)
  if (!it) return
  if (bookmarkEditingId.value === id) {
    // 编辑态保留浏览器原生菜单：阻止冒泡到画布根
    e.stopPropagation()
    return
  }
  if (ctxMenu.suppressNext) return // 画布右键拖拽平移残留的吞单标志
  e.preventDefault()
  e.stopPropagation()
  const status = connStore.peek(it.url).state
  const children = ctxMenu.buildMoveTargets(it.id, it.parentId)
  ctxMenu.open({
    x: e.clientX,
    y: e.clientY,
    header: { kind: 'bookmark', title: it.title || it.url, subtitle: it.url, status },
    groups: [
      {
        label: t('ctx.groupOpen'),
        items: [
          { id: 'open', label: t('ctx.open'), icon: ICONS.STATUS_REDIRECT, run: () => chrome.tabs.create({ url: it.url }) },
          { id: 'openTab', label: t('ctx.openTab'), run: () => chrome.tabs.create({ url: it.url, active: false }) },
        ],
      },
      {
        label: t('ctx.groupEdit'),
        items: [
          { id: 'edit', label: t('bookmark.editTitle'), icon: ICONS.EDIT, run: () => beginBookmarkEdit(id) },
          {
            id: 'check',
            label: t('conn.check'),
            icon: ICONS.CHECK_ALL,
            disabled: status === 'checking',
            run: () => {
              void connStore.check(it.url, status !== 'pending')
            },
          },
          { id: 'move', label: t('ctx.moveTo'), icon: ICONS.STATUS_REMAP, disabled: children.length === 0, children },
          { id: 'copy', label: t('ctx.copyLink'), icon: ICONS.CLONE, run: () => void ctxMenu.copyLink(it.url) },
        ],
      },
      {
        label: t('ctx.groupDanger'),
        danger: true,
        items: [
          { id: 'delete', label: t('common.delete'), icon: ICONS.DELETE, danger: true, run: () => requestBookmarkDelete(id) },
        ],
      },
    ],
  })
}
</script>

<template>
  <div
    v-if="dir"
    class="tree-dir"
    :class="{ 'drop-dir': dropDirTarget, 'drag-source': isDragSource }"
    role="treeitem"
    :aria-level="depth + 1"
    :aria-expanded="hasChildren ? expanded : undefined"
  >
    <div
      class="tree-dir-label"
      :data-dir-drop="dirId"
      tabindex="0"
      @click="onLabelClick"
      @keydown.enter.self="onLabelClick"
      @keydown.space.self.prevent="onLabelClick"
      @dblclick="startEdit"
      @pointerdown="onLabelPointerDown"
      @contextmenu="onNodeContextMenu"
    >
      <button
        type="button"
        class="chevron"
        :class="{ expanded, empty: !hasChildren }"
        :disabled="!hasChildren"
        :aria-label="expanded ? $t('sidebar.collapseDir') : $t('sidebar.expandDir')"
        @pointerdown.stop
        @click="toggleExpand"
      >
        <FontAwesomeIcon :icon="ICONS.CHEVRON_RIGHT" />
      </button>
      <span class="dir-icon"><FontAwesomeIcon :icon="ICONS.FOLDER" /></span>
      <input
        v-if="editing"
        v-model="nameDraft"
        class="tree-edit-input"
        @pointerdown.stop
        @click.stop
        @dblclick.stop
        @keydown.enter="saveName"
        @keydown.esc="cancelName"
        @blur="saveName"
      />
      <span v-else class="dir-name" :title="dir.path">{{ dir.title || $t('common.untitled') }}</span>
      <span v-if="!isProtected" class="node-actions" @pointerdown.stop @click.stop>
        <button type="button" class="nbtn newbm-btn" :title="$t('dir.newBookmark')" :aria-label="$t('dir.newBookmark')" @click="startNewBookmark"><FontAwesomeIcon :icon="ICONS.BOOKMARK" /></button>
        <button type="button" class="nbtn newdir-btn" :title="$t('dir.newSubdir')" :aria-label="$t('dir.newSubdir')" @click="startNewDir"><FontAwesomeIcon :icon="ICONS.FOLDER_PLUS" /></button>
        <button type="button" class="nbtn edit-btn" :title="$t('common.rename')" :aria-label="$t('common.rename')" @click="startEdit"><FontAwesomeIcon :icon="ICONS.EDIT" /></button>
        <button type="button" class="nbtn del-btn" :title="$t('common.delete')" :aria-label="$t('common.delete')" @click="onRequestDelete"><FontAwesomeIcon :icon="ICONS.DELETE" /></button>
      </span>
    </div>

    <!-- 子项（展开时）：原始混合顺序（B2 新语义）；拖拽落点按行 rect 半区命中 -->
    <div v-if="expanded" class="tree-children" role="group">
      <template v-for="id in displayIds" :key="id">
        <!-- 子目录：递归 -->
        <SidebarTreeNode
          v-if="isDirId(id)"
          :dir-id="id"
          :depth="depth + 1"
        />
        <!-- 书签行（叶子） -->
        <div
          v-else
          class="tree-leaf"
          :data-leaf-id="id"
          :class="{ 'drag-source': isLeafDragSource(id) }"
          @click="onBookmarkClick(id)"
          @dblclick="(e: MouseEvent) => startBookmarkEdit(e, id)"
          @pointerdown="(e: PointerEvent) => onBookmarkPointerDown(e, id)"
          @contextmenu="(e: MouseEvent) => onLeafContextMenu(e, id)"
        >
          <span class="leaf-icon"><FontAwesomeIcon :icon="ICONS.BOOKMARK" /></span>
          <template v-if="bookmarkEditingId === id">
            <div class="leaf-edit" @pointerdown.stop @click.stop>
              <input v-model="bmTitleDraft" class="tree-edit-input" :placeholder="$t('bookmark.titlePh')" @keydown.enter="saveBookmarkEdit" @keydown.esc="cancelBookmarkEdit" />
              <input v-model="bmUrlDraft" class="tree-edit-input" :placeholder="$t('bookmark.urlPh')" @keydown.enter="saveBookmarkEdit" @keydown.esc="cancelBookmarkEdit" @blur="saveBookmarkEdit" />
            </div>
            <button type="button" class="nbtn ok-btn" :title="$t('common.save')" :aria-label="$t('common.save')" @pointerdown.stop @click.stop="saveBookmarkEdit"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
            <button type="button" class="nbtn del-btn" :title="$t('common.cancel')" :aria-label="$t('common.cancel')" @pointerdown.stop @click.stop="cancelBookmarkEdit"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
          </template>
          <template v-else>
            <span class="leaf-name" :title="leafUrl(id)">{{ leafLabel(id) }}</span>
            <span class="node-actions" @pointerdown.stop @click.stop>
              <button type="button" class="nbtn del-btn" :title="$t('common.delete')" :aria-label="$t('common.delete')" @click="(e: MouseEvent) => onBookmarkDelete(e, id)"><FontAwesomeIcon :icon="ICONS.DELETE" /></button>
            </span>
          </template>
        </div>
      </template>
      <!-- 内联新建子目录行（N 域）：保存才 createDirectory，取消丢弃 -->
      <div v-if="creatingDir" class="tree-leaf newdir-row">
        <span class="leaf-icon"><FontAwesomeIcon :icon="ICONS.FOLDER" /></span>
        <input
          ref="newDirInputRef"
          v-model="newDirTitle"
          class="tree-edit-input"
          :placeholder="$t('common.untitled')"
          @pointerdown.stop
          @click.stop
          @keydown.enter="commitNewDir"
          @keydown.esc="cancelNewDir"
        />
        <button type="button" class="nbtn ok-btn" :title="$t('common.save')" :aria-label="$t('common.save')" @pointerdown.stop @click.stop="commitNewDir"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
        <button type="button" class="nbtn del-btn" :title="$t('common.cancel')" :aria-label="$t('common.cancel')" @pointerdown.stop @click.stop="cancelNewDir"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
      </div>
      <!-- 内联新建书签行（N 域）：保存才 createBookmark，取消丢弃；URL 必填 -->
      <div v-if="creatingBookmark" class="tree-leaf newbookmark-row">
        <span class="leaf-icon"><FontAwesomeIcon :icon="ICONS.BOOKMARK" /></span>
        <div class="leaf-edit" @pointerdown.stop @click.stop>
          <input ref="newBmTitleRef" v-model="newBmTitle" class="tree-edit-input" :placeholder="$t('bookmark.titlePh')" @keydown.enter="commitNewBookmark" @keydown.esc="cancelNewBookmark" />
          <input v-model="newBmUrl" class="tree-edit-input" :placeholder="$t('bookmark.urlPh')" @keydown.enter="commitNewBookmark" @keydown.esc="cancelNewBookmark" />
        </div>
        <button type="button" class="nbtn ok-btn" :title="$t('common.save')" :aria-label="$t('common.save')" @pointerdown.stop @click.stop="commitNewBookmark"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
        <button type="button" class="nbtn del-btn" :title="$t('common.cancel')" :aria-label="$t('common.cancel')" @pointerdown.stop @click.stop="cancelNewBookmark"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
      </div>
    </div>
  </div>

  <!-- 删除书签确认弹窗（单条；与画布书签行一致的自定义弹窗） -->
  <Teleport to="body">
    <div v-if="bookmarkDeleteTarget" class="modal-mask" @click="bookmarkDeleteTarget = null">
      <div class="modal" @click.stop>
        <p class="modal-text">{{ $t('bookmark.deleteConfirm', { name: bookmarkDeleteTarget.label }) }}</p>
        <div class="modal-actions">
          <button type="button" class="modal-btn" @click="bookmarkDeleteTarget = null">{{ $t('common.cancel') }}</button>
          <button type="button" class="modal-btn danger" @click="confirmBookmarkDelete">{{ $t('common.delete') }}</button>
        </div>
      </div>
    </div>
  </Teleport>

  <!-- 删除非空目录确认弹窗 -->
  <Teleport to="body">
    <div v-if="deleteConfirmVisible" class="modal-mask" @click="deleteConfirmVisible = false">
      <div class="modal" @click.stop>
        <p class="modal-text">
          {{ $t('dir.deleteConfirm', { name: dir?.title, count: displayIds.length }) }}
        </p>
        <div class="modal-actions">
          <button type="button" class="modal-btn" @click="deleteConfirmVisible = false">{{ $t('common.cancel') }}</button>
          <button type="button" class="modal-btn danger" @click="performDelete">{{ $t('common.delete') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
