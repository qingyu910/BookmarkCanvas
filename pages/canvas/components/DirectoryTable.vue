<script setup lang="ts">
/**
 * 目录表格（B 域）：每个书签目录一张表，绝对定位在画布上。
 * 表头操作：批量检测连通性 / 重命名目录 / 删除目录（空目录免确认）。
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { useConnectivityStore } from '../../../src/stores/connectivity'
import { useToastStore } from '../../../src/stores/toast'
import { usePositionsStore } from '../../../src/stores/positions'
import { TABLE_WIDTH } from '../../../src/lib/layout'
import { ICONS } from '../../../src/lib/icons'
import type { DropTarget } from '../composables/useDragAndDrop'
import BookmarkRow from './BookmarkRow.vue'
import SubdirRow from './SubdirRow.vue'

const props = defineProps<{
  dirId: string
  x: number
  y: number
  /** 层级（被按下时前置维护并持久化）；未设置 = 基础层（DOM 序） */
  z?: number
  /** 全局拖拽进行中（抑制 hover） */
  dragging: boolean
  dropHighlight: boolean
  dropLine: DropTarget | null
  /** 正在被拖拽的书签行 id（淡化源行） */
  draggingBookmarkId: string | null
  /** 侧边栏定位时高亮的书签行 id */
  highlightBookmarkId: string | null
  /** 本表正被拖拽（表头拖动中，抬升显示） */
  tableDragging: boolean
}>()

const emit = defineEmits<{
  headerPointerdown: [e: PointerEvent]
  rowPointerdown: [e: PointerEvent, bookmarkId: string]
  navigate: [dirId: string]
}>()

const bookmarks = useBookmarksStore()
const connectivity = useConnectivityStore()
const toast = useToastStore()
const positions = usePositionsStore()
const { t } = useI18n()

const dir = computed(() => bookmarks.directory(props.dirId))
const bookmarkIds = computed(() => bookmarks.childBookmarks(props.dirId))
const subdirIds = computed(() => bookmarks.childSubdirs(props.dirId))
/** 根目录（书签栏等顶层容器）不可删除 */
const isRoot = computed(() => bookmarks.rootId === props.dirId)
const isEmpty = computed(() => bookmarkIds.value.length === 0 && subdirIds.value.length === 0)

const style = computed(() => ({
  position: 'absolute' as const,
  left: `${props.x}px`,
  top: `${props.y}px`,
  width: `${TABLE_WIDTH}px`,
  // undefined 时 Vue 省略该属性 -> 基础层（.table-dragging 的 CSS z-index 兜底仍生效）
  zIndex: props.z,
}))

/** 任意按下即前置本表层级（捕获阶段：先于行/按钮自身的 stopPropagation 触发） */
function onRaise() {
  positions.raiseTable(props.dirId)
}

// ---- 批量连通性检测 ----
const batchChecking = ref(false)

async function checkAll() {
  if (batchChecking.value) return
  const urls = bookmarkIds.value
    .map((id) => bookmarks.bookmark(id)?.url)
    .filter((u): u is string => !!u)
  if (!urls.length) {
    toast.show(t('conn.checkNoBookmarks'), 'info')
    return
  }
  batchChecking.value = true
  const res = await connectivity.checkBatch(urls)
  batchChecking.value = false
  toast.show(
    t('conn.checkResult', { total: res.total, reachable: res.reachable, unreachable: res.unreachable, uncertain: res.uncertain }),
    'info',
  )
}

// ---- 重命名目录 ----
const editingName = ref(false)
const nameDraft = ref('')
let nameCancelled = false

function startEditName(e: MouseEvent) {
  e.stopPropagation()
  if (!dir.value) return
  nameDraft.value = dir.value.title
  nameCancelled = false
  editingName.value = true
}

async function saveName() {
  if (nameCancelled) {
    nameCancelled = false
    return
  }
  editingName.value = false
  const d = dir.value
  const title = nameDraft.value.trim()
  if (!d || !title || title === d.title) return
  // store action：乐观更新 + 失败回滚 + toast（reconcileChanged 事件对账幂等）
  await bookmarks.renameDirectory(d.id, title)
}

function cancelName() {
  nameCancelled = true
  editingName.value = false
}

// ---- 删除目录 ----
const deleteConfirmVisible = ref(false)

/** 空目录免确认直接删（用户需求）；非空弹确认 */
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
</script>

<template>
  <div
    class="fb-table"
    :class="{ 'drop-target': dropHighlight, 'table-dragging': tableDragging }"
    :style="style"
    :data-dir-id="dirId"
    @pointerdown.capture="onRaise"
  >
    <!-- 表头 = 目录名 + 父路径，兼作整表拖拽手柄（B3/C1）；右侧为目录操作按钮 -->
    <div class="fb-table-header" @pointerdown="(e) => emit('headerPointerdown', e)">
      <div class="header-main">
        <input
          v-if="editingName"
          v-model="nameDraft"
          class="edit-input title"
          @pointerdown.stop
          @keydown.enter="saveName"
          @keydown.esc="cancelName"
          @blur="saveName"
        />
        <span v-else class="title" :title="dir?.title">{{ dir?.title || $t('common.untitled') }}</span>
        <span class="header-actions" @pointerdown.stop>
          <button type="button" :title="batchChecking ? $t('conn.batchChecking') : $t('conn.batchCheck')" class="hbtn" @click="checkAll">
            <span :class="{ spin: batchChecking }"><FontAwesomeIcon :icon="batchChecking ? ICONS.STATUS_CHECKING : ICONS.CHECK_ALL" /></span>
          </button>
          <button v-if="!isRoot" type="button" :title="$t('common.rename')" class="hbtn" @click="startEditName"><FontAwesomeIcon :icon="ICONS.EDIT" /></button>
          <button v-if="!isRoot" type="button" :title="$t('common.delete')" class="hbtn" @click="onRequestDelete"><FontAwesomeIcon :icon="ICONS.DELETE" /></button>
        </span>
      </div>
      <span class="path" :title="dir?.path">{{ dir?.path || '—' }}</span>
    </div>

    <div class="fb-table-body" :data-dir-id="dirId">
      <BookmarkRow
        v-for="(id, i) in bookmarkIds"
        :key="id"
        :row-index="i"
        :bookmark-id="id"
        :dragging="dragging"
        :dimmed="draggingBookmarkId === id"
        :highlight="highlightBookmarkId === id"
        @pointerdown="(e) => emit('rowPointerdown', e, id)"
      />
      <!-- 子目录行排在书签行之后（B2） -->
      <SubdirRow
        v-for="id in subdirIds"
        :key="id"
        :dir-id="id"
        @click="emit('navigate', id)"
      />
      <div v-if="!bookmarkIds.length && !subdirIds.length" class="empty-row">{{ $t('dir.empty') }}</div>
    </div>

    <!-- 插入线（C2） -->
    <div
      v-if="dropLine"
      class="drop-line"
      :style="{ top: `${dropLine.lineY - props.y}px`, left: `${dropLine.lineX - props.x}px` }"
    />

    <!-- 删除非空目录的确认弹窗 -->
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
  </div>
</template>
