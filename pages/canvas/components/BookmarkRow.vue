<script setup lang="ts">
/**
 * 书签行（B4）：标题 + URL（限宽截断，悬浮完整链接）+ 连通性按钮 + 删除按钮。
 * 连通性/删除按钮不触发拖拽（C4）：pointerdown stopPropagation。
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { useConnectivityStore } from '../../../src/stores/connectivity'
import { useToastStore } from '../../../src/stores/toast'
import { useSettingsStore } from '../../../src/stores/settings'
import { useCtxMenuStore } from '../../../src/stores/ctxMenu'
import { usePinsStore } from '../../../src/stores/pins'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import { isDomainRemap, isRedirected, type ConnStatus } from '../../../src/lib/connectivity'
import { shouldSuppressClick } from '../../../src/lib/dragGuard'
import { hostOf } from '../../../src/lib/url'
import { ICONS } from '../../../src/lib/icons'
import SiteAvatar from './SiteAvatar.vue'

const props = defineProps<{
  bookmarkId: string
  dragging: boolean
  /** 本行正在被拖拽（淡化显示） */
  dimmed?: boolean
  /** 侧边栏定位时高亮本行（闪烁） */
  highlight?: boolean
}>()

const emit = defineEmits<{ pointerdown: [e: PointerEvent] }>()

const bookmarks = useBookmarksStore()
const connectivity = useConnectivityStore()
const toast = useToastStore()
const settings = useSettingsStore()
const { t, locale } = useI18n()
const pins = usePinsStore()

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
  beginEdit()
}

/** 无参版：右键菜单「编辑标题 / URL」复用 */
function beginEdit() {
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
/** 行内只显示站点：完整 URL 交给悬停卡，避免 33 行叠出一条灰噪带 */
const urlHost = computed(() => hostOf(item.value?.url ?? ''))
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
// ---- 悬浮信息卡（I 域扩展）：展示标题/完整 URL/收藏时间/连通性，Teleport 到 body ----
const cardVisible = ref(false)
const cardX = ref(0)
const cardY = ref(0)
let cardTimer: ReturnType<typeof setTimeout> | null = null

/** 收藏时间（dateAdded，毫秒）；0 视为未知 */
const addedAtText = computed(() => {
  const ts = item.value?.dateAdded ?? 0
  if (!ts) return '—'
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(ts)
})

/** 卡片内的连通性状态文案（五态） */
const statusText = computed(() => {
  switch (status.value) {
    case 'reachable':
      return t('conn.reachable')
    case 'unreachable':
      return t('conn.unreachable')
    case 'uncertain':
      return t('conn.uncertain')
    case 'checking':
      return t('conn.checking')
    default:
      return t('conn.pending')
  }
})

/** 进入行：记录锚点（视口内夹取），延迟 300ms 显示，避免扫过时闪烁 */
function onCardEnter(e: MouseEvent) {
  cardX.value = Math.max(8, Math.min(e.clientX + 14, window.innerWidth - 336))
  cardY.value = Math.max(8, Math.min(e.clientY + 16, window.innerHeight - 176))
  if (cardTimer) clearTimeout(cardTimer)
  cardTimer = setTimeout(() => (cardVisible.value = true), 300)
}

/** 离开行：立即隐藏 */
function onCardLeave() {
  if (cardTimer) {
    clearTimeout(cardTimer)
    cardTimer = null
  }
  cardVisible.value = false
}

onBeforeUnmount(() => {
  if (cardTimer) clearTimeout(cardTimer)
})

/** D1：逐条按点击触发；已有结果时再次点击 = 强制重检（忽略会话缓存） */
async function onCheckClick(e: PointerEvent) {
  e.stopPropagation()
  if (!item.value) return
  const url = item.value.url
  if (status.value === 'checking') return
  const force = status.value !== 'pending'
  // 先置 checking（缓存层会在 check 内处理），触发图标切换
  await connectivity.check(url, force)
}

/** E1：删除书签（store action：乐观更新 + chrome.bookmarks.remove + 失败回滚 + toast） */
function performRemove(id: string) {
  void bookmarks.deleteBookmark(id)
}

/** 删除按钮：设置开启时直接删，否则弹自定义确认（带「下次不再提醒」勾选） */
function onDeleteClick(e: PointerEvent) {
  e.stopPropagation()
  requestDelete()
}

/** 无参版：右键菜单「删除」复用（确认弹窗 / 直删策略与按钮一致） */
function requestDelete() {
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
/** 连通性按钮 title：final 态提示可重检 */
const checkTitle = computed(() => {
  if (status.value === 'checking') return t('conn.checking')
  if (status.value === 'pending') return t('conn.check')
  const stateText =
    status.value === 'unreachable'
      ? t('conn.unreachable')
      : status.value === 'uncertain'
        ? t('conn.uncertain')
        : t('conn.reachable')
  return `${stateText} · ${t('conn.recheck')}`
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

// ---- 右键菜单（N 域，方案 D：预览头 + 打开 / 编辑与整理 / 危险区）----
const ctx = useCtxMenuStore()

function onRowContextMenu(e: MouseEvent) {
  const it = item.value
  if (!it) return
  if (editing.value) {
    // 编辑态保留浏览器原生菜单（输入框右键粘贴）：必须阻止冒泡，
    // 否则事件会到达表格/画布根并被 preventDefault 后弹出自定义菜单。
    e.stopPropagation()
    return
  }
  if (ctx.suppressNext) return // 右键拖拽平移画布结束，吞掉本次 contextmenu
  e.preventDefault()
  e.stopPropagation()
  const children = ctx.buildMoveTargets(it.id, it.parentId)
  ctx.open({
    x: e.clientX,
    y: e.clientY,
    header: { kind: 'bookmark', title: it.title || it.url, subtitle: it.url, status: status.value },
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
          { id: 'edit', label: t('bookmark.editTitle'), icon: ICONS.EDIT, run: beginEdit },
          {
            id: 'check',
            label: t('conn.check'),
            icon: ICONS.CHECK_ALL,
            disabled: status.value === 'checking',
            run: () => {
              void connectivity.check(it.url, status.value !== 'pending')
            },
          },
          { id: 'move', label: t('ctx.moveTo'), icon: ICONS.STATUS_REMAP, disabled: children.length === 0, children },
          { id: 'copy', label: t('ctx.copyLink'), icon: ICONS.CLONE, run: () => void ctx.copyLink(it.url) },
          {
            id: 'pin',
            label: pins.has(it.id) ? t('ctx.unpin') : t('ctx.pin'),
            icon: ICONS.KEEP,
            run: () => void pins.toggle(it.id),
          },
        ],
      },
      {
        label: t('ctx.groupDanger'),
        danger: true,
        items: [{ id: 'delete', label: t('common.delete'), icon: ICONS.DELETE, danger: true, run: requestDelete }],
      },
    ],
  })
}
</script>

<template>
  <div
    v-if="item"
    class="row"
    :class="{ 'being-dragged': dimmed, highlight }"
    :data-status="status"
    :data-child-id="bookmarkId"
    @pointerdown="(e) => emit('pointerdown', e)"
    @mouseenter="onCardEnter"
    @mouseleave="onCardLeave"
    @click="onRowClick"
    @auxclick="onRowAuxClick"
    @contextmenu="onRowContextMenu"
  >
    <!-- 编辑模式：标题 + URL 两个输入框 -->
    <template v-if="editing">
      <!-- 编辑态：输入区的 pointerdown/click/auxclick 均不冒泡到整行，
           否则点输入框会触发行点击跳转（同侧边栏 .leaf-edit 模式） -->
      <div class="edit-fields" @pointerdown.stop @click.stop @auxclick.stop>
        <input v-model="titleDraft" class="edit-input" :placeholder="$t('bookmark.titlePh')" @keydown.enter="saveEdit" @keydown.esc="cancelEdit" />
        <input v-model="urlDraft" class="edit-input" :placeholder="$t('bookmark.urlPh')" @keydown.enter="saveEdit" @keydown.esc="cancelEdit" />
      </div>
      <button type="button" class="btn ok" :title="$t('common.save')" :aria-label="$t('common.save')" @pointerdown.stop @click.stop="saveEdit"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
      <button type="button" class="btn del" :title="$t('common.cancel')" :aria-label="$t('common.cancel')" @pointerdown.stop @click.stop="cancelEdit"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
    </template>

    <!-- 普通模式 -->
    <template v-else>
      <SiteAvatar :url="item.url" :title="item.title" />
      <div class="texts">
        <div class="title">{{ item.title || item.url }}</div>
        <div class="url">{{ urlHost }}</div>
      </div>
      <!-- 状态只占一个 6px 点：默认安静，异常才发声（P1-1） -->
      <span
        v-if="status !== 'pending' && status !== 'checking'"
        class="status-dot"
        :data-status="status"
        :data-redirect="redirectInfo ? '1' : null"
        :title="checkTitle"
      />
      <button
        type="button"
        class="btn check"
        :class="{ 'is-checking': status === 'checking' }"
        :data-redirect="redirectInfo ? '1' : null"
        :title="checkTitle"
        :aria-label="checkTitle"
        :disabled="status === 'checking'"
        @pointerdown="onCheckClick"
        @click.stop
        @auxclick.stop
      >
        <span :class="{ spin: status === 'checking' }"><FontAwesomeIcon :icon="checkIcon" /></span>
      </button>
      <button type="button" class="btn edit" :title="$t('bookmark.editTitle')" :aria-label="$t('bookmark.editTitle')" @pointerdown.stop @click.stop="startEdit">
        <FontAwesomeIcon :icon="ICONS.EDIT" />
      </button>
      <button type="button" class="btn del" :title="$t('common.delete')" :aria-label="$t('common.delete')" @pointerdown="onDeleteClick" @click.stop @auxclick.stop>
        <FontAwesomeIcon :icon="ICONS.DELETE" />
      </button>
    </template>
  </div>

  <!-- 悬浮信息卡：标题 / 完整 URL / 收藏时间 / 连通性（含跳转信息）；pointer-events:none 不挡交互 -->
  <Teleport to="body">
    <div
      v-if="cardVisible && item"
      class="bm-hover-card"
      :style="{ left: `${cardX}px`, top: `${cardY}px` }"
    >
      <div class="hc-title">{{ item.title || item.url }}</div>
      <div class="hc-url">{{ item.url }}</div>
      <div class="hc-meta">
        <span class="hc-label">{{ $t('bookmark.tipAdded') }}</span>
        <span>{{ addedAtText }}</span>
      </div>
      <div class="hc-meta">
        <span class="hc-label">{{ $t('conn.statusLabel') }}</span>
        <span class="hc-status" :data-status="status">{{ statusText }}</span>
        <span v-if="redirectInfo" class="hc-redirect">{{ $t('conn.jumpedTo', { url: redirectInfo.finalUrl }) }}</span>
      </div>
    </div>
  </Teleport>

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
