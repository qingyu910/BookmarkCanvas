<script setup lang="ts">
/**
 * 侧边栏树节点（递归）：目录节点。
 * - 三角点击 -> 展开/折叠
 * - 标签单击 -> 定位到画布对应表（ctx.locateDir）
 * - 标签双击 -> 内联改目录名（bookmarks.renameDirectory）
 * - 删除按钮 -> bookmarks.deleteDirectory（空目录直删、非空弹确认；根目录禁用）
 * - 拖拽标签 -> 目录移动（ctx.drag，环检测在 composable）
 * 子项渲染：书签行在前、子目录在后（与 B2 一致），其间插入拖拽落点槽。
 */
import { computed, inject, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { useSidebarStore } from '../../../src/stores/sidebar'
import { useToastStore } from '../../../src/stores/toast'
import { useSettingsStore } from '../../../src/stores/settings'
import { ICONS } from '../../../src/lib/icons'
import { shouldSuppressClick } from '../../../src/lib/dragGuard'
import type { useSidebarDrag } from '../composables/useSidebarDrag'

interface SidebarCtx {
  locateDir: (dirId: string) => void
  locateBookmark: (id: string) => void
  drag: ReturnType<typeof useSidebarDrag>
}

const props = defineProps<{ dirId: string; depth: number }>()
const bookmarks = useBookmarksStore()
const sidebar = useSidebarStore()
const toast = useToastStore()
const settings = useSettingsStore()
const ctx = inject<SidebarCtx>('fb-sidebar-ctx')!
const { t } = useI18n()

const dir = computed(() => bookmarks.directory(props.dirId))
const bookmarkIds = computed(() => bookmarks.childBookmarks(props.dirId))
const subdirIds = computed(() => bookmarks.childSubdirs(props.dirId))
const isRoot = computed(() => bookmarks.rootId === props.dirId)
const expanded = computed(() => sidebar.isDirExpanded(props.dirId))
const hasChildren = computed(() => bookmarkIds.value.length + subdirIds.value.length > 0)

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
  if (!dir.value || isRoot.value) return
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

// ---- 拖拽 ----
function onLabelPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  if (isRoot.value) return // 根目录不可移动
  const d = dir.value
  if (!d) return
  ctx.drag.onLabelPointerDown(e, { kind: 'dir', id: props.dirId })
}

// ---- 删除 ----
const deleteConfirmVisible = ref(false)
const isEmpty = computed(() => bookmarkIds.value.length === 0 && subdirIds.value.length === 0)

function onRequestDelete(e: MouseEvent) {
  e.stopPropagation()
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
  const it = bookmarks.bookmark(id)
  if (!it) return
  if (settings.skipDeleteConfirm) {
    performBookmarkRemove(id)
    return
  }
  // 复用目录删除确认弹窗的样式；此处用 window.confirm 简化单条书签
  if (window.confirm(t('bookmark.deleteConfirm', { name: it.title || it.url }))) {
    performBookmarkRemove(id)
  }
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

/** 书签叶显示名 / hover URL（集中一次取节点，避免模板内重复 getter 调用） */
function leafLabel(i: number): string {
  const it = bookmarks.bookmark(bookmarkIds.value[i])
  return it?.title || it?.url || ''
}
function leafUrl(i: number): string {
  return bookmarks.bookmark(bookmarkIds.value[i])?.url ?? ''
}

// ---- 落点槽（书签在前、子目录在后；槽 = 在该显示位置插入）----
// 显示顺序：bookmarks[0..B-1] + subdirs[0..S-1]，共 B+S+1 个槽。
// 槽的 data-slot-index 为统一 childIds 位置：「插到第 p 个显示子项之前」
// = 该子项在 childIds 中的下标；末尾槽 = childIds.length（即 chrome API index 语义）。
const slots = computed<number[]>(() => {
  const mixed = bookmarks.rawChildren(props.dirId)
  const posOf = new Map(mixed.map((id, i) => [id, i] as const))
  const display = [...bookmarkIds.value, ...subdirIds.value]
  const out: number[] = []
  for (let p = 0; p <= display.length; p++) {
    out.push(p < display.length ? (posOf.get(display[p]) ?? mixed.length) : mixed.length)
  }
  return out
})

/** 该槽是否当前命中 */
function slotActive(index: number): boolean {
  const t = ctx.drag.dropTarget.value
  return !!t && t.kind === 'slot' && t.parentId === props.dirId && t.index === index
}
</script>

<template>
  <div
    v-if="dir"
    class="tree-dir"
    :class="{ 'drop-dir': dropDirTarget, 'drag-source': isDragSource }"
    role="treeitem"
    :aria-expanded="hasChildren ? expanded : undefined"
  >
    <div
      class="tree-dir-label"
      :data-dir-drop="dirId"
      tabindex="0"
      @click="onLabelClick"
      @dblclick="startEdit"
      @pointerdown="onLabelPointerDown"
    >
      <button
        type="button"
        class="chevron"
        :class="{ expanded, empty: !hasChildren }"
        :disabled="!hasChildren"
        :aria-label="$t('sidebar.collapseAll')"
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
      <span v-if="!isRoot" class="node-actions" @pointerdown.stop @click.stop>
        <button type="button" class="nbtn edit-btn" :title="$t('common.rename')" @click="startEdit"><FontAwesomeIcon :icon="ICONS.EDIT" /></button>
        <button type="button" class="nbtn del-btn" :title="$t('common.delete')" @click="onRequestDelete"><FontAwesomeIcon :icon="ICONS.DELETE" /></button>
      </span>
    </div>

    <!-- 子项（展开时） -->
    <div v-if="expanded" class="tree-children">
      <template v-for="(slot, i) in slots" :key="`slot-${i}`">
        <div
          class="tree-slot"
          :data-slot-parent="dirId"
          :data-slot-index="slot"
          :class="{ active: slotActive(slot) }"
        />
        <!-- slot i 之后是第 i 个子项（若有） -->
        <template v-if="i < bookmarkIds.length">
          <!-- 书签行 -->
          <div
            v-if="bookmarks.bookmark(bookmarkIds[i])"
            class="tree-leaf"
            :class="{ 'drag-source': isLeafDragSource(bookmarkIds[i]) }"
            @click="onBookmarkClick(bookmarkIds[i])"
            @dblclick="(e: MouseEvent) => startBookmarkEdit(e, bookmarkIds[i])"
            @pointerdown="(e: PointerEvent) => onBookmarkPointerDown(e, bookmarkIds[i])"
          >
            <span class="leaf-icon"><FontAwesomeIcon :icon="ICONS.BOOKMARK" /></span>
            <template v-if="bookmarkEditingId === bookmarkIds[i]">
              <div class="leaf-edit" @pointerdown.stop @click.stop>
                <input v-model="bmTitleDraft" class="tree-edit-input" :placeholder="$t('bookmark.titlePh')" @keydown.enter="saveBookmarkEdit" @keydown.esc="cancelBookmarkEdit" />
                <input v-model="bmUrlDraft" class="tree-edit-input" :placeholder="$t('bookmark.urlPh')" @keydown.enter="saveBookmarkEdit" @keydown.esc="cancelBookmarkEdit" @blur="saveBookmarkEdit" />
              </div>
              <button type="button" class="nbtn ok-btn" :title="$t('common.save')" @pointerdown.stop @click.stop="saveBookmarkEdit"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
              <button type="button" class="nbtn del-btn" :title="$t('common.cancel')" @pointerdown.stop @click.stop="cancelBookmarkEdit"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
            </template>
            <template v-else>
              <span class="leaf-name" :title="leafUrl(i)">{{ leafLabel(i) }}</span>
              <span class="node-actions" @pointerdown.stop @click.stop>
                <button type="button" class="nbtn del-btn" :title="$t('common.delete')" @click="(e: MouseEvent) => onBookmarkDelete(e, bookmarkIds[i])"><FontAwesomeIcon :icon="ICONS.DELETE" /></button>
              </span>
            </template>
          </div>
        </template>
        <template v-else-if="i - bookmarkIds.length < subdirIds.length">
          <!-- 子目录：递归 -->
          <SidebarTreeNode :dir-id="subdirIds[i - bookmarkIds.length]" :depth="depth + 1" />
        </template>
      </template>
    </div>
  </div>

  <!-- 删除非空目录确认弹窗 -->
  <Teleport to="body">
    <div v-if="deleteConfirmVisible" class="modal-mask" @click="deleteConfirmVisible = false">
      <div class="modal" @click.stop>
        <p class="modal-text">
          {{ $t('dir.deleteConfirm', { name: dir?.title, count: bookmarkIds.length + subdirIds.length }) }}
        </p>
        <div class="modal-actions">
          <button type="button" class="modal-btn" @click="deleteConfirmVisible = false">{{ $t('common.cancel') }}</button>
          <button type="button" class="modal-btn danger" @click="performDelete">{{ $t('common.delete') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
