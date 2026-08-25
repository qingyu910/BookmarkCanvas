<script setup lang="ts">
/**
 * 侧边栏树节点（递归）：目录节点。
 * - 三角点击 -> 展开/折叠
 * - 标签单击 -> 定位到画布对应表（ctx.locateDir）
 * - 标签双击 -> 内联改目录名（chrome.bookmarks.update）
 * - 删除按钮 -> removeTree（空目录直删、非空弹确认；根目录禁用）
 * - 拖拽标签 -> 目录移动（ctx.drag，环检测在 composable）
 * 子项渲染：书签行在前、子目录在后（与 B2 一致），其间插入拖拽落点槽。
 */
import { computed, inject, ref } from 'vue'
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

const dir = computed(() => bookmarks.directory(props.dirId))
const bookmarkIds = computed(() => bookmarks.childBookmarks(props.dirId))
const subdirIds = computed(() => bookmarks.childSubdirs(props.dirId))
const isRoot = computed(() => bookmarks.rootId === props.dirId)
const expanded = computed(() => !sidebar.isDirCollapsed(props.dirId))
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
  try {
    await chrome.bookmarks.update(d.id, { title })
    // onChanged 事件对账（reconcileChanged 重算子孙 path）
  } catch {
    toast.show('重命名目录失败')
  }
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
  const fromIndex = d.parentId ? (bookmarks.childSubdirs(d.parentId).indexOf(props.dirId)) : 0
  ctx.drag.onLabelPointerDown(e, {
    kind: 'dir',
    id: props.dirId,
    fromParentId: d.parentId ?? '',
    fromIndex,
  })
}

// ---- 删除 ----
const deleteConfirmVisible = ref(false)
const isEmpty = computed(() => bookmarkIds.value.length === 0 && subdirIds.value.length === 0)

function onRequestDelete(e: MouseEvent) {
  e.stopPropagation()
  if (isEmpty.value) {
    void performDelete()
    return
  }
  deleteConfirmVisible.value = true
}
async function performDelete() {
  const d = dir.value
  if (!d) return
  deleteConfirmVisible.value = false
  try {
    await chrome.bookmarks.removeTree(d.id)
    // onRemoved 事件对账；positions 由 App 的 watcher 清理
  } catch {
    toast.show(`删除目录「${d.title}」失败`)
  }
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
    toast.show('URL 不能为空')
    return
  }
  try {
    await chrome.bookmarks.update(id, { title, url })
  } catch {
    toast.show('保存书签失败')
  }
}
function cancelBookmarkEdit() {
  bmEditCancelled = true
  bookmarkEditingId.value = null
}

/** 书签行拖拽 */
function onBookmarkPointerDown(e: PointerEvent, id: string) {
  if (e.button !== 0) return
  const it = bookmarks.bookmark(id)
  if (!it) return
  const fromIndex = bookmarks.childBookmarks(it.parentId).indexOf(id)
  ctx.drag.onLabelPointerDown(e, {
    kind: 'bookmark',
    id,
    fromParentId: it.parentId,
    fromIndex,
  })
}

/** 书签删除 */
function onBookmarkDelete(e: MouseEvent, id: string) {
  e.stopPropagation()
  const it = bookmarks.bookmark(id)
  if (!it) return
  if (settings.skipDeleteConfirm) {
    void performBookmarkRemove(id)
    return
  }
  // 复用目录删除确认弹窗的样式；此处用 window.confirm 简化单条书签
  if (window.confirm(`删除书签「${it.title || it.url}」？`)) {
    void performBookmarkRemove(id)
  }
}
async function performBookmarkRemove(id: string) {
  const it = bookmarks.bookmark(id)
  if (!it) return
  const snapshot = { id, parentId: it.parentId, index: bookmarks.childBookmarks(it.parentId).indexOf(id) }
  bookmarks.applyOptimisticRemove(id)
  chrome.bookmarks.remove(id, () => {
    const err = chrome.runtime.lastError
    if (err) {
      console.warn('[FastBookmark] 侧边栏删除书签失败，回滚:', err.message)
      bookmarks.reconcileCreated({
        id: snapshot.id,
        parentId: snapshot.parentId,
        title: it.title,
        url: it.url,
        index: snapshot.index,
      })
      toast.show(`删除「${it.title}」失败，已还原`)
    }
  })
}

/** 该书签叶是否正被拖拽（淡化源行） */
function isLeafDragSource(id: string): boolean {
  const d = ctx.drag.dragging.value
  return !!d && d.kind === 'bookmark' && d.id === id
}

// ---- 落点槽（书签在前、子目录在后；槽 = 在该位置插入）----
// 合并子项顺序：bookmarks[0..B-1] + subdirs[0..S-1]；共 B+S+1 个槽。
interface Slot { bmIndex: number; dirIndex: number }
const slots = computed<Slot[]>(() => {
  const B = bookmarkIds.value.length
  const S = subdirIds.value.length
  const total = B + S + 1
  const out: Slot[] = []
  for (let p = 0; p < total; p++) {
    out.push({ bmIndex: Math.min(p, B), dirIndex: Math.max(0, p - B) })
  }
  return out
})

/** 第 i 个槽是否当前命中 */
function slotActive(s: Slot): boolean {
  const t = ctx.drag.dropTarget.value
  return !!t && t.kind === 'slot' && t.parentId === props.dirId && t.bmIndex === s.bmIndex && t.dirIndex === s.dirIndex
}
</script>

<template>
  <div v-if="dir" class="tree-dir" :class="{ 'drop-dir': dropDirTarget, 'drag-source': isDragSource }">
    <div
      class="tree-dir-label"
      :data-dir-drop="dirId"
      @click="onLabelClick"
      @dblclick="startEdit"
      @pointerdown="onLabelPointerDown"
    >
      <span class="chevron" :class="{ expanded, empty: !hasChildren }" @pointerdown.stop @click="toggleExpand">{{ ICONS.CHEVRON_RIGHT }}</span>
      <span class="dir-icon">{{ ICONS.FOLDER }}</span>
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
      <span v-else class="dir-name" :title="dir.path">{{ dir.title || '（未命名）' }}</span>
      <span v-if="!isRoot" class="node-actions" @pointerdown.stop @click.stop>
        <button type="button" class="nbtn edit-btn" title="重命名" @click="startEdit">{{ ICONS.EDIT }}</button>
        <button type="button" class="nbtn del-btn" title="删除" @click="onRequestDelete">{{ ICONS.DELETE }}</button>
      </span>
    </div>

    <!-- 子项（展开时） -->
    <div v-if="expanded" class="tree-children">
      <template v-for="(slot, i) in slots" :key="`slot-${i}`">
        <div
          class="tree-slot"
          :data-slot-parent="dirId"
          :data-slot-bm-index="slot.bmIndex"
          :data-slot-dir-index="slot.dirIndex"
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
            <span class="leaf-icon">{{ ICONS.BOOKMARK }}</span>
            <template v-if="bookmarkEditingId === bookmarkIds[i]">
              <div class="leaf-edit" @pointerdown.stop @click.stop>
                <input v-model="bmTitleDraft" class="tree-edit-input" placeholder="标题" @keydown.enter="saveBookmarkEdit" @keydown.esc="cancelBookmarkEdit" />
                <input v-model="bmUrlDraft" class="tree-edit-input" placeholder="URL" @keydown.enter="saveBookmarkEdit" @keydown.esc="cancelBookmarkEdit" @blur="saveBookmarkEdit" />
              </div>
              <button type="button" class="nbtn ok-btn" title="保存" @pointerdown.stop @click.stop="saveBookmarkEdit">{{ ICONS.SAVE }}</button>
              <button type="button" class="nbtn del-btn" title="取消" @pointerdown.stop @click.stop="cancelBookmarkEdit">{{ ICONS.CANCEL }}</button>
            </template>
            <template v-else>
              <span class="leaf-name" :title="bookmarks.bookmark(bookmarkIds[i])?.url">{{ bookmarks.bookmark(bookmarkIds[i])?.title || bookmarks.bookmark(bookmarkIds[i])?.url }}</span>
              <span class="node-actions" @pointerdown.stop @click.stop>
                <button type="button" class="nbtn del-btn" title="删除" @click="(e: MouseEvent) => onBookmarkDelete(e, bookmarkIds[i])">{{ ICONS.DELETE }}</button>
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
          删除目录「{{ dir?.title }}」？目录内 {{ bookmarkIds.length + subdirIds.length }} 项内容将一并删除。
        </p>
        <div class="modal-actions">
          <button type="button" class="modal-btn" @click="deleteConfirmVisible = false">取消</button>
          <button type="button" class="modal-btn danger" @click="performDelete">删除</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
