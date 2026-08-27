<script setup lang="ts">
/**
 * 书签行（B4）：标题 + URL（限宽截断，悬浮完整链接）+ 连通性按钮 + 删除按钮。
 * 连通性/删除按钮不触发拖拽（C4）：pointerdown stopPropagation。
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { useConnectivityStore } from '../../../src/stores/connectivity'
import { useToastStore } from '../../../src/stores/toast'
import { useSettingsStore } from '../../../src/stores/settings'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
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
const { t } = useI18n()

/** 删除确认弹窗状态 */
const confirmVisible = ref(false)
const rememberChoice = ref(false)

/** 内联编辑状态：标题与 URL 编辑（bookmarks.editBookmark 持久化） */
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
    toast.show(t('bookmark.urlEmpty'))
    return
  }
  // store action：乐观更新 + 失败回滚 + toast；URL 变化后该条连通性缓存自动回到 pending
  await bookmarks.editBookmark(it.id, { title, url })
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
  if (r) return t('conn.reachableJumped', { url: r.finalUrl })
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

/** E1：删除书签（store action：乐观更新 + chrome.bookmarks.remove + 失败回滚 + toast） */
function performRemove(id: string) {
  void bookmarks.deleteBookmark(id)
}

/** 删除按钮：设置开启时直接删，否则弹自定义确认（带「下次不再提醒」勾选） */
function onDeleteClick(e: PointerEvent) {
  e.stopPropagation()
  const target = item.value
  if (!target) return
  if (settings.skipDeleteConfirm) {
    performRemove(target.id)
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
  performRemove(target.id)
}

/** 连通性五态图标映射（静态常量，无需每实例重建） */
const STATUS_ICON: Record<ConnStatus, IconDefinition> = {
  pending: ICONS.STATUS_PENDING,
  checking: ICONS.STATUS_CHECKING,
  reachable: ICONS.STATUS_REACHABLE,
  unreachable: ICONS.STATUS_UNREACHABLE,
  uncertain: ICONS.STATUS_UNCERTAIN,
}
/** 连通性按钮最终图标：跳转用外链箭头、域名重映射用左右箭头 */
const checkIcon = computed<IconDefinition>(() => {
  if (status.value === 'checking') return ICONS.STATUS_CHECKING
  if (status.value === 'reachable') {
    if (redirectInfo.value?.kind === 'remap') return ICONS.STATUS_REMAP
    if (redirectInfo.value?.kind === 'redirect') return ICONS.STATUS_REDIRECT
    return ICONS.STATUS_REACHABLE
  }
  return STATUS_ICON[status.value]
})
/** 连通性按钮 title */
const checkTitle = computed(() => {
  if (status.value === 'checking') return t('conn.checking')
  if (status.value === 'pending') return t('conn.check')
  if (status.value === 'unreachable') return t('conn.unreachable')
  if (status.value === 'uncertain') return t('conn.uncertain')
  const r = redirectInfo.value
  if (r) return t('conn.reachableRedirect', { url: r.finalUrl })
  return t('conn.reachable')
})

/** 单击书签行 -> 新标签页打开（前台）；编辑态不跳转 */
function onRowClick() {
  if (editing.value) return
  if (shouldSuppressClick()) return
  if (!item.value?.url) return
  chrome.tabs.create({ url: item.value.url })
}

/** 中键 -> 后台打开标签页（并阻止中键自动滚动）；编辑态不跳转 */
function onRowAuxClick(e: MouseEvent) {
  if (e.button !== 1) return
  e.preventDefault()
  if (editing.value) return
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
    :data-child-id="bookmarkId"
    :title="hoverTitle"
    @pointerdown="(e) => emit('pointerdown', e)"
    @click="onRowClick"
    @auxclick="onRowAuxClick"
  >
    <!-- 编辑模式：标题 + URL 两个输入框 -->
    <template v-if="editing">
      <!-- 编辑态：输入区的 pointerdown/click/auxclick 均不冒泡到整行，
           否则点输入框会触发行点击跳转（同侧边栏 .leaf-edit 模式） -->
      <div class="edit-fields" @pointerdown.stop @click.stop @auxclick.stop>
        <input v-model="titleDraft" class="edit-input" :placeholder="$t('bookmark.titlePh')" @keydown.enter="saveEdit" @keydown.esc="cancelEdit" />
        <input v-model="urlDraft" class="edit-input" :placeholder="$t('bookmark.urlPh')" @keydown.enter="saveEdit" @keydown.esc="cancelEdit" />
      </div>
      <button type="button" class="btn ok" :title="$t('common.save')" @pointerdown.stop @click.stop="saveEdit"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
      <button type="button" class="btn del" :title="$t('common.cancel')" @pointerdown.stop @click.stop="cancelEdit"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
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
        <span :class="{ spin: status === 'checking' }"><FontAwesomeIcon :icon="checkIcon" /></span>
      </button>
      <button type="button" class="btn edit" :title="$t('bookmark.editTitle')" @pointerdown.stop @click.stop="startEdit">
        <FontAwesomeIcon :icon="ICONS.EDIT" />
      </button>
      <button type="button" class="btn del" :title="$t('common.delete')" @pointerdown="onDeleteClick" @click.stop @auxclick.stop>
        <FontAwesomeIcon :icon="ICONS.DELETE" />
      </button>
    </template>
  </div>

  <!-- 删除确认弹窗：Teleport 到 body，避免被画布 transform 容器影响 -->
  <Teleport to="body">
    <div v-if="confirmVisible" class="modal-mask" @click="cancelDelete">
      <div class="modal" @click.stop>
        <p class="modal-text">{{ $t('bookmark.deleteConfirm', { name: item?.title || item?.url }) }}</p>
        <label class="modal-check">
          <input v-model="rememberChoice" type="checkbox" />
          {{ $t('bookmark.skipConfirmLabel') }}
        </label>
        <div class="modal-actions">
          <button type="button" class="modal-btn" @click="cancelDelete">{{ $t('common.cancel') }}</button>
          <button type="button" class="modal-btn danger" @click="confirmDelete">{{ $t('common.delete') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
