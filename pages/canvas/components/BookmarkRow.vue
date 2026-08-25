<script setup lang="ts">
/**
 * 书签行（B4）：标题 + URL（限宽截断，悬浮完整链接）+ 连通性按钮 + 删除按钮。
 * 连通性/删除按钮不触发拖拽（C4）：pointerdown stopPropagation。
 */
import { computed, ref } from 'vue'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { useConnectivityStore } from '../../../src/stores/connectivity'
import { useToastStore } from '../../../src/stores/toast'
import { useSettingsStore } from '../../../src/stores/settings'
import { isDomainRemap, isRedirected, type ConnStatus } from '../../../src/lib/connectivity'
import { shouldSuppressClick } from '../../../src/lib/dragGuard'
import { ICONS } from '../../../src/lib/icons'

const props = defineProps<{
  bookmarkId: string
  dragging: boolean
  /** 本行正在被拖拽（淡化显示） */
  dimmed?: boolean
  /** 侧边栏定位时高亮本行（闪烁） */
  highlight?: boolean
  /** 在父列表中的下标，用于拖拽命中检测（显式传 prop，避免多根节点丢失 fallthrough） */
  rowIndex: number
}>()

const emit = defineEmits<{ pointerdown: [e: PointerEvent] }>()

const bookmarks = useBookmarksStore()
const connectivity = useConnectivityStore()
const toast = useToastStore()
const settings = useSettingsStore()

/** 删除确认弹窗状态 */
const confirmVisible = ref(false)
const rememberChoice = ref(false)

/** 内联编辑状态：标题与 URL 编辑（chrome.bookmarks.update 持久化） */
const editing = ref(false)
const titleDraft = ref('')
const urlDraft = ref('')
let editCancelled = false

function startEdit(e: PointerEvent) {
  e.stopPropagation()
  const it = item.value
  if (!it) return
  titleDraft.value = it.title
  urlDraft.value = it.url
  editCancelled = false
  editing.value = true
}

async function saveEdit() {
  if (editCancelled) {
    editCancelled = false
    return
  }
  const it = item.value
  if (!it) return
  const title = titleDraft.value.trim()
  const url = urlDraft.value.trim()
  if (!url) {
    toast.show('URL 不能为空')
    return
  }
  try {
    await chrome.bookmarks.update(it.id, { title, url })
    // 成功：onChanged 事件对账；URL 变化后该条连通性缓存自动回到 pending
  } catch {
    toast.show('保存书签失败')
  }
  editing.value = false
}

function cancelEdit() {
  editCancelled = true
  editing.value = false
}

const item = computed(() => bookmarks.bookmark(props.bookmarkId))
const conn = computed(() =>
  item.value ? connectivity.peek(item.value.url) : { state: 'pending' as ConnStatus, finalUrl: null },
)
const status = computed<ConnStatus>(() => conn.value.state)
/** 可达且发生跳转时的提示信息 */
const redirectInfo = computed<{ kind: 'remap' | 'redirect'; finalUrl: string } | null>(() => {
  if (status.value !== 'reachable' || !item.value) return null
  const finalUrl = conn.value.finalUrl
  if (isDomainRemap(item.value.url, finalUrl) && finalUrl) return { kind: 'remap', finalUrl }
  if (isRedirected(item.value.url, finalUrl) && finalUrl) return { kind: 'redirect', finalUrl }
  return null
})
/** 行 hover 提示：重定向信息优先，否则完整 URL */
const hoverTitle = computed(() => {
  const r = redirectInfo.value
  if (r) return `可达 · 已跳转到 ${r.finalUrl}`
  return item.value?.url ?? ''
})

/** D1：逐条按点击触发 */
async function onCheckClick(e: PointerEvent) {
  e.stopPropagation()
  if (!item.value) return
  const url = item.value.url
  if (status.value === 'checking') return
  // 先置 checking（缓存层会在 check 内处理），触发图标切换
  await connectivity.check(url)
}

/** E1：删除书签，实际执行（乐观更新 + chrome.bookmarks.remove + 失败回滚） */
function performRemove(target: { id: string; parentId: string; title: string; url: string }) {
  const snapshot = { id: target.id, parentId: target.parentId, index: bookmarks.childBookmarks(target.parentId).indexOf(target.id) }
  bookmarks.applyOptimisticRemove(target.id)
  chrome.bookmarks.remove(target.id, () => {
    const err = chrome.runtime.lastError
    if (err) {
      console.warn('[FastBookmark] remove 失败，回滚:', err.message)
      // E1/G1：失败回滚（重新插回原位）
      bookmarks.reconcileCreated({
        id: snapshot.id,
        parentId: snapshot.parentId,
        title: target.title,
        url: target.url,
        index: snapshot.index,
      })
      toast.show(`删除「${target.title}」失败，已还原`)
    }
    // 成功：onRemoved 事件对账（E2 幂等，已删除则 no-op）
  })
}

/** 删除按钮：设置开启时直接删，否则弹自定义确认（带「下次不再提醒」勾选） */
function onDeleteClick(e: PointerEvent) {
  e.stopPropagation()
  const target = item.value
  if (!target) return
  if (settings.skipDeleteConfirm) {
    performRemove(target)
    return
  }
  rememberChoice.value = false
  confirmVisible.value = true
}

function cancelDelete() {
  confirmVisible.value = false
}

/** 确认删除；勾选「下次不再提醒」则持久化设置 */
function confirmDelete() {
  const target = item.value
  if (!target) return
  if (rememberChoice.value) settings.setSkipDeleteConfirm(true)
  confirmVisible.value = false
  performRemove(target)
}

const statusIcon = computed<Record<ConnStatus, string>>(() => ({
  pending: ICONS.STATUS_PENDING,
  checking: ICONS.STATUS_CHECKING,
  reachable: ICONS.STATUS_REACHABLE,
  unreachable: ICONS.STATUS_UNREACHABLE,
}))
/** 连通性按钮最终图标：重定向用 ↪、域名重映射用 ⇄ */
const checkIcon = computed(() => {
  if (status.value === 'checking') return ICONS.STATUS_CHECKING
  if (status.value === 'reachable') {
    if (redirectInfo.value?.kind === 'remap') return ICONS.STATUS_REMAP
    if (redirectInfo.value?.kind === 'redirect') return ICONS.STATUS_REDIRECT
    return ICONS.STATUS_REACHABLE
  }
  return statusIcon.value[status.value]
})
/** 连通性按钮 title */
const checkTitle = computed(() => {
  if (status.value === 'checking') return '检测中…'
  if (status.value === 'pending') return '检测连通性'
  if (status.value === 'unreachable') return '不可达'
  const r = redirectInfo.value
  if (r) return `可达 · 跳转到 ${r.finalUrl}`
  return '可达'
})

/** 单击书签行 -> 新标签页打开（前台） */
function onRowClick() {
  if (shouldSuppressClick()) return
  if (!item.value?.url) return
  chrome.tabs.create({ url: item.value.url })
}

/** 中键 -> 后台打开标签页（并阻止中键自动滚动） */
function onRowAuxClick(e: MouseEvent) {
  if (e.button !== 1) return
  e.preventDefault()
  if (shouldSuppressClick()) return
  if (!item.value?.url) return
  chrome.tabs.create({ url: item.value.url, active: false })
}
</script>

<template>
  <div
    v-if="item"
    class="row"
    :class="{ 'being-dragged': dimmed, highlight }"
    :data-status="status"
    :data-row-index="rowIndex"
    :title="hoverTitle"
    @pointerdown="(e) => emit('pointerdown', e)"
    @click="onRowClick"
    @auxclick="onRowAuxClick"
  >
    <!-- 编辑模式：标题 + URL 两个输入框 -->
    <template v-if="editing">
      <div class="edit-fields" @pointerdown.stop>
        <input v-model="titleDraft" class="edit-input" placeholder="标题" @keydown.enter="saveEdit" @keydown.esc="cancelEdit" />
        <input v-model="urlDraft" class="edit-input" placeholder="URL" @keydown.enter="saveEdit" @keydown.esc="cancelEdit" />
      </div>
      <button type="button" class="btn ok" title="保存" @pointerdown.stop @click.stop="saveEdit">{{ ICONS.SAVE }}</button>
      <button type="button" class="btn del" title="取消" @pointerdown.stop @click.stop="cancelEdit">{{ ICONS.CANCEL }}</button>
    </template>

    <!-- 普通模式 -->
    <template v-else>
      <div class="texts">
        <div class="title">{{ item.title || item.url }}</div>
        <div class="url">{{ item.url }}</div>
      </div>
      <button
        type="button"
        class="btn check"
        :data-redirect="redirectInfo ? '1' : null"
        :title="checkTitle"
        :disabled="status === 'checking'"
        @pointerdown="onCheckClick"
        @click.stop
        @auxclick.stop
      >
        <span :class="{ spin: status === 'checking' }">{{ checkIcon }}</span>
      </button>
      <button type="button" class="btn edit" title="编辑标题/URL" @pointerdown.stop @click.stop="startEdit">
        {{ ICONS.EDIT }}
      </button>
      <button type="button" class="btn del" title="删除" @pointerdown="onDeleteClick" @click.stop @auxclick.stop>
        {{ ICONS.DELETE }}
      </button>
    </template>
  </div>

  <!-- 删除确认弹窗：Teleport 到 body，避免被画布 transform 容器影响 -->
  <Teleport to="body">
    <div v-if="confirmVisible" class="modal-mask" @click="cancelDelete">
      <div class="modal" @click.stop>
        <p class="modal-text">删除书签「{{ item?.title || item?.url }}」？</p>
        <label class="modal-check">
          <input v-model="rememberChoice" type="checkbox" />
          下次不再提醒，直接删除
        </label>
        <div class="modal-actions">
          <button type="button" class="modal-btn" @click="cancelDelete">取消</button>
          <button type="button" class="modal-btn danger" @click="confirmDelete">删除</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
