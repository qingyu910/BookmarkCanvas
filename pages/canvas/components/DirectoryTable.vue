<script setup lang="ts">
/**
 * 目录表格（B 域）：每个书签目录一张表，绝对定位在画布上。
 * 表头操作：批量检测连通性 / 重命名目录 / 删除目录（空目录免确认）。
 */
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { useConnectivityStore } from '../../../src/stores/connectivity'
import { useToastStore } from '../../../src/stores/toast'
import { usePositionsStore } from '../../../src/stores/positions'
import { TABLE_WIDTH } from '../../../src/lib/layout'
import { ICONS } from '../../../src/lib/icons'
import { useCtxMenuStore } from '../../../src/stores/ctxMenu'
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
  /** 正在被拖拽的子目录行 id（淡化源行，C6） */
  draggingDirId: string | null
  /** 侧边栏定位时高亮的书签行 id */
  highlightBookmarkId: string | null
  /** 本表正被拖拽（表头拖动中，抬升显示） */
  tableDragging: boolean
}>()

const emit = defineEmits<{
  headerPointerdown: [e: PointerEvent]
  rowPointerdown: [e: PointerEvent, bookmarkId: string]
  /** 拖动子目录行（文件夹行）-> 目录拖拽（C6），由 CanvasStage 转发给 useDragAndDrop.onDirPointerDown */
  dirPointerdown: [e: PointerEvent, dirId: string]
  navigate: [dirId: string]
}>()

const bookmarks = useBookmarksStore()
const connectivity = useConnectivityStore()
const toast = useToastStore()
const positions = usePositionsStore()
const ctxMenu = useCtxMenuStore()
const { t } = useI18n()

const dir = computed(() => bookmarks.directory(props.dirId))
/** 原始混合顺序子项（B2 新语义：与 chrome 书签管理器一致） */
const allChildIds = computed(() => bookmarks.rawChildren(props.dirId))

// ---- 超长目录折叠（性能）：千级书签目录默认只渲染前 COLLAPSED_ROWS 项，
// 底部「展开全部」按需挂载。表高随内容增长（画布上表格即内容载体），
// 不能改用内部滚动，故以折叠代替行级虚拟化。 ----
const COLLAPSED_ROWS = 60
const expanded = ref(false)
const childIds = computed(() =>
  expanded.value ? allChildIds.value : allChildIds.value.slice(0, COLLAPSED_ROWS),
)
const hiddenCount = computed(() =>
  Math.max(0, allChildIds.value.length - COLLAPSED_ROWS),
)
const isEmpty = computed(() => allChildIds.value.length === 0)
const isDirId = (id: string): boolean => bookmarks.tree.nodes[id]?.url == null
/** 批量检测用的书签子集（childBookmarks getter 保留给统计/布局用途） */
const bookmarkIds = computed(() => bookmarks.childBookmarks(props.dirId))
/** 根目录与浏览器固定容器（书签栏/其他书签/受管目录）不可改名、删除、移动 */
const isProtected = computed(() => bookmarks.isProtectedDir(props.dirId))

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

// ---- 表头摘要（P1-1）：N 项 · X 个失效；父路径只在嵌套层级出现 ----
const totalItems = computed(() => childIds.value.length)
/** 嵌套层级 = 父目录本身还是二级（父不是「书签栏」这类顶层容器）；
 *  顶层目录的 path 只是「书签栏」，重复且无用 */
const isNested = computed(() => {
  const parentId = dir.value?.parentId
  if (!parentId) return false
  const parent = bookmarks.directory(parentId)
  return !!parent && parent.parentId !== bookmarks.rootId
})
/** 父路径去掉首段容器名（收藏夹栏 / Bookmarks Bar），只留真正的层级 */
const parentPath = computed(() => (dir.value?.path ?? '').split('/').slice(1).join('/'))
/** 失效 = 不可达 + 疑似拦截（可达与未检测不占墨） */
const brokenCount = computed(() => {
  let n = 0
  for (const id of bookmarkIds.value) {
    const b = bookmarks.bookmark(id)
    if (!b) continue
    const st = connectivity.peek(b.url).state
    if (st === 'unreachable' || st === 'uncertain') n++
  }
  return n
})

// ---- 表头动作：全部直接可见（新建书签 / 新建子目录 / 批量检测 / 重命名 / 删除），
// 不再收进「⋯」二级菜单 —— 隐藏的入口等于没有入口 ----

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
  // 权限申请必须在点击手势内同步发起：先 request，再进入批量探测
  const { denied } = await connectivity.requestPermissions(urls)
  const res = await connectivity.checkBatch(urls, new Set(denied))
  batchChecking.value = false
  const text = t('conn.checkResult', {
    total: res.total,
    reachable: res.reachable,
    unreachable: res.unreachable,
    uncertain: res.uncertain,
  })
  // 内网/本机地址被跳过（隐私策略），单独补充提示
  toast.show(res.skipped ? `${text} · ${t('conn.skipped', { skipped: res.skipped })}` : text, 'info')
}

// ---- 重命名目录 ----
const editingName = ref(false)
const nameDraft = ref('')
let nameCancelled = false

/** 无参版：右键菜单「重命名」复用 */
function beginEditName() {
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
/** 确认弹窗的可访问性（P1-3）：打开时记住焦点、落到「取消」，关闭后归还 */
const confirmCancelEl = ref<HTMLButtonElement | null>(null)
/** 确认框关闭后焦点归还给「删除」按钮 */
const deleteBtnEl = ref<HTMLButtonElement | null>(null)

/** 无参版：右键菜单「删除目录」复用（确认策略与按钮一致） */
function requestDelete() {
  if (isEmpty.value) {
    performDelete()
    return
  }
  deleteConfirmVisible.value = true
  void nextTick(() => confirmCancelEl.value?.focus())
}

async function closeDeleteConfirm() {
  deleteConfirmVisible.value = false
  await nextTick()
  deleteBtnEl.value?.focus()
}

/** store action：乐观删除 + 失败恢复子树 + toast；positions 由 App 的 watcher 清理 */
function performDelete() {
  const d = dir.value
  if (!d) return
  deleteConfirmVisible.value = false
  void bookmarks.deleteDirectory(d.id)
}

// ---- 表内新建子项（F5）----
// 点击表头 +书签/+目录 -> 表体内联一行编辑态空行；保存才真正 create，取消丢弃（不产生垃圾节点）。
const creatingBookmark = ref(false)
const creatingDir = ref(false)
const newBmTitle = ref('')
const newBmUrl = ref('')
const newDirTitle = ref('')
const newBmTitleRef = ref<HTMLInputElement | null>(null)
const newDirTitleRef = ref<HTMLInputElement | null>(null)

function startNewBookmark(e: PointerEvent) {
  e.stopPropagation()
  beginNewBookmark()
}

/** 无参版：右键菜单「新建书签」复用 */
function beginNewBookmark() {
  creatingBookmark.value = true
  newBmTitle.value = ''
  newBmUrl.value = ''
  nextTick(() => newBmTitleRef.value?.focus())
}

async function commitNewBookmark() {
  const title = newBmTitle.value.trim()
  const url = newBmUrl.value.trim()
  if (!url) {
    toast.show(t('bookmark.urlEmpty'))
    return
  }
  creatingBookmark.value = false
  // index 定位到书签区末尾（B2：书签在前、子目录在后），新书签紧跟现有书签之后
  const index = bookmarks.bookmarkSlotToApiIndex(props.dirId, bookmarks.childBookmarks(props.dirId).length)
  await bookmarks.createBookmark({ parentId: props.dirId, title, url, index })
}

function cancelNewBookmark() {
  creatingBookmark.value = false
}

/** 无参版：右键菜单「新建子目录」复用 */
function beginNewDir() {
  creatingDir.value = true
  newDirTitle.value = ''
  nextTick(() => newDirTitleRef.value?.focus())
}

async function commitNewDir() {
  const title = newDirTitle.value.trim() || t('common.untitled')
  creatingDir.value = false
  // index：最后一个目录之后（F5 新语义；无目录落表尾）
  await bookmarks.createDirectory({
    parentId: props.dirId,
    title,
    index: bookmarks.dirSlotToApiIndex(props.dirId),
  })
}

function cancelNewDir() {
  creatingDir.value = false
}

// ---- 表格右键菜单（N 域，方案 D）----
// 表头/表体空白均视为该目录对象；书签行/编辑态自行处理（行 stopPropagation、
// 编辑态保留原生菜单）；右键拖拽平移结束时不弹（ctxMenu.suppressNext）。
function onTableContextMenu(e: MouseEvent) {
  if (!dir.value) return
  if (editingName.value) {
    // 重命名输入框保留浏览器原生菜单：阻止冒泡到画布根的自定义菜单
    e.stopPropagation()
    return
  }
  if (ctxMenu.suppressNext) return
  e.preventDefault()
  e.stopPropagation()
  ctxMenu.open({
    x: e.clientX,
    y: e.clientY,
    header: { kind: 'dir', title: dir.value.title || t('common.untitled'), subtitle: dir.value.path },
    groups: [
      {
        label: t('ctx.groupNew'),
        items: [
          { id: 'newBookmark', label: t('dir.newBookmark'), icon: ICONS.BOOKMARK, run: beginNewBookmark },
          { id: 'newSubdir', label: t('dir.newSubdir'), icon: ICONS.FOLDER, run: beginNewDir },
        ],
      },
      {
        label: t('ctx.groupEdit'),
        items: [
          {
            id: 'checkAll',
            label: batchChecking.value ? t('conn.batchChecking') : t('conn.batchCheck'),
            icon: ICONS.CHECK_ALL,
            disabled: batchChecking.value,
            run: () => {
              void checkAll()
            },
          },
          { id: 'rename', label: t('common.rename'), icon: ICONS.EDIT, disabled: isProtected.value, run: beginEditName },
          { id: 'locate', label: t('ctx.locate'), icon: ICONS.FIT, run: () => emit('navigate', props.dirId) },
        ],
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
</script>

<template>
  <div
    class="fb-table"
    :class="{ 'drop-target': dropHighlight, 'table-dragging': tableDragging }"
    :style="style"
    :data-dir-id="dirId"
    @pointerdown.capture="onRaise"
    @contextmenu="onTableContextMenu"
  >
    <!-- 表头 = 目录名 + 父路径，兼作整表拖拽手柄（B3/C1）；右侧为目录操作按钮 -->
    <div class="fb-table-header" @pointerdown="(e) => emit('headerPointerdown', e)">
      <div class="header-main">
        <span class="title-wrap">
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
          <!-- 计数：标题的右上角标（紧跟标题文本，随标题截断让位，不占独立列） -->
          <span class="header-count" :title="$t('dir.countItems', { count: totalItems })">{{ totalItems }}</span>
        </span>
        <span class="header-actions" @pointerdown.stop>
          <button type="button" :title="$t('dir.newBookmark')" :aria-label="$t('dir.newBookmark')" class="hbtn accent" @pointerdown.stop="startNewBookmark"><FontAwesomeIcon :icon="ICONS.BOOKMARK" /></button>
          <button type="button" :title="$t('dir.newSubdir')" :aria-label="$t('dir.newSubdir')" class="hbtn" @pointerdown.stop="beginNewDir"><FontAwesomeIcon :icon="ICONS.FOLDER_PLUS" /></button>
          <button
            type="button"
            :title="batchChecking ? $t('conn.batchChecking') : $t('conn.batchCheck')"
            :aria-label="batchChecking ? $t('conn.batchChecking') : $t('conn.batchCheck')"
            class="hbtn"
            @click="checkAll"
          >
            <span :class="{ spin: batchChecking }"><FontAwesomeIcon :icon="batchChecking ? ICONS.STATUS_CHECKING : ICONS.CHECK_ALL" /></span>
          </button>
          <button v-if="!isProtected" type="button" :title="$t('common.rename')" :aria-label="$t('common.rename')" class="hbtn" @click="beginEditName"><FontAwesomeIcon :icon="ICONS.EDIT" /></button>
          <button ref="deleteBtnEl" v-if="!isProtected" type="button" :title="$t('common.delete')" :aria-label="$t('common.delete')" class="hbtn" @click="requestDelete"><FontAwesomeIcon :icon="ICONS.DELETE" /></button>
        </span>
      </div>
      <div class="header-meta">
        <span v-if="brokenCount" class="bad">{{ $t('dir.brokenItems', { count: brokenCount }) }}</span>
        <span v-if="brokenCount && isNested && parentPath" class="meta-sep">·</span>
        <span v-if="isNested && parentPath" class="path" :title="parentPath">{{ parentPath }}</span>
      </div>
    </div>

    <div class="fb-table-body" :data-dir-id="dirId">
      <template v-for="id in childIds" :key="id">
        <SubdirRow
          v-if="isDirId(id)"
          :dir-id="id"
          :dimmed="draggingDirId === id"
          @pointerdown="(e) => emit('dirPointerdown', e, id)"
          @click="emit('navigate', id)"
        />
        <BookmarkRow
          v-else
          :bookmark-id="id"
          :dragging="dragging"
          :dimmed="draggingBookmarkId === id"
          :highlight="highlightBookmarkId === id"
          @pointerdown="(e) => emit('rowPointerdown', e, id)"
        />
      </template>
      <!-- 内联新建书签行（F5）：保存才 createBookmark，取消丢弃；无 data-child-id，不参与落点换算 -->
      <div v-if="creatingBookmark" class="row">
        <div class="edit-fields" @pointerdown.stop @click.stop>
          <input ref="newBmTitleRef" v-model="newBmTitle" class="edit-input" :placeholder="$t('bookmark.titlePh')" @keydown.enter="commitNewBookmark" @keydown.esc="cancelNewBookmark" />
          <input v-model="newBmUrl" class="edit-input" :placeholder="$t('bookmark.urlPh')" @keydown.enter="commitNewBookmark" @keydown.esc="cancelNewBookmark" />
        </div>
        <button type="button" class="btn ok" :title="$t('common.save')" :aria-label="$t('common.save')" @pointerdown.stop @click.stop="commitNewBookmark"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
        <button type="button" class="btn del" :title="$t('common.cancel')" :aria-label="$t('common.cancel')" @pointerdown.stop @click.stop="cancelNewBookmark"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
      </div>
      <!-- 内联新建子目录行（F5）：保存才 createDirectory，取消丢弃 -->
      <div v-if="creatingDir" class="subdir">
        <span class="icon"><FontAwesomeIcon :icon="ICONS.FOLDER" /></span>
        <input ref="newDirTitleRef" v-model="newDirTitle" class="edit-input" :placeholder="$t('common.untitled')" @keydown.enter="commitNewDir" @keydown.esc="cancelNewDir" />
        <button type="button" class="btn ok" :title="$t('common.save')" :aria-label="$t('common.save')" @pointerdown.stop @click.stop="commitNewDir"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
        <button type="button" class="btn del" :title="$t('common.cancel')" :aria-label="$t('common.cancel')" @pointerdown.stop @click.stop="cancelNewDir"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
      </div>
      <!-- 超长目录折叠提示：避免单表千行一次性挂载 -->
      <button
        v-if="hiddenCount && !expanded"
        type="button"
        class="fb-table-more"
        :title="$t('dir.showAll', { total: allChildIds.length })"
        @pointerdown.stop
        @click.stop="expanded = true"
      >
        {{ $t('dir.moreRows', { count: hiddenCount, total: allChildIds.length }) }}
      </button>
      <div v-if="isEmpty && !creatingBookmark && !creatingDir" class="empty-row">{{ $t('dir.empty') }}</div>
    </div>

    <!-- 插入线（C2） -->
    <div
      v-if="dropLine"
      class="drop-line"
      :style="{ top: `${dropLine.lineY - props.y}px`, left: `${dropLine.lineX - props.x}px` }"
    />

    <!-- 删除非空目录的确认弹窗（P1-3：role/aria-modal + Esc + 焦点回归） -->
    <Teleport to="body">
      <div v-if="deleteConfirmVisible" class="modal-mask" @click="closeDeleteConfirm" @keydown.esc="closeDeleteConfirm">
        <div
          class="modal"
          role="dialog"
          aria-modal="true"
          :aria-label="$t('dir.deleteConfirm', { name: dir?.title, count: childIds.length })"
          @click.stop
        >
          <p class="modal-text">
            {{ $t('dir.deleteConfirm', { name: dir?.title, count: childIds.length }) }}
          </p>
          <div class="modal-actions">
            <button ref="confirmCancelEl" type="button" class="modal-btn" @click="closeDeleteConfirm">{{ $t('common.cancel') }}</button>
            <button type="button" class="modal-btn danger" @click="performDelete">{{ $t('common.delete') }}</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
