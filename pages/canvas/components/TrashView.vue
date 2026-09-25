<script setup lang="ts">
/**
 * 回收站全屏覆盖视图（E 域扩展）。
 * 列出 fb_trash 中的快照条目，支持单条/批量恢复、彻底删除、清空，以及 TTL 配置。
 * 由 CanvasControls 的入口按钮触发；不跳转、不离开画布（z-index 高于表格、低于确认弹窗）。
 * 恢复走 trash store：DFS 用 chrome.bookmarks.create 重建子树（拿新 id），不碰现有书签树逻辑。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useTrashStore } from '../../../src/stores/trash'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { useLocaleStore } from '../../../src/stores/locale'
import { ICONS } from '../../../src/lib/icons'
import { TTL_PRESETS, countSubtree, isDirNode, daysUntilExpiry } from '../../../src/lib/trash'
import i18n from '../../../src/i18n'

const trash = useTrashStore()
const bookmarks = useBookmarksStore()
const locale = useLocaleStore()

const emit = defineEmits<{ close: [] }>()

const selected = ref<Set<string>>(new Set())
const purgeTarget = ref<{ kind: 'single' | 'batch' | 'all'; name?: string; ids?: string[] } | null>(null)
const customTtl = ref('')
const customTtlOpen = ref(false)

/** 距过期剩余天数（ Infinity = 永不过期；<=0 表示今日清理） */
function expiresIn(entryId: string): number | null {
  const e = trash.entries.find((x) => x.id === entryId)
  if (!e) return null
  return daysUntilExpiry(e, trash.ttlDays, Date.now())
}

/** 原位置路径：原父目录仍存在时返回其完整路径，否则 null（originGone） */
function originPath(entryId: string): string | null {
  const e = trash.entries.find((x) => x.id === entryId)
  if (!e) return null
  const parent = bookmarks.directory(e.originParentId)
  if (!parent) return null
  return parent.path ? `${parent.path}/${parent.title}` : parent.title
}

function fmtDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString(locale.locale)
  } catch {
    return new Date(ts).toLocaleDateString()
  }
}

const hasSelection = computed(() => selected.value.size > 0)

function toggleSelect(id: string) {
  const s = new Set(selected.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  selected.value = s
}

function toggleSelectAll() {
  if (selected.value.size === trash.entries.length) {
    selected.value = new Set()
  } else {
    selected.value = new Set(trash.entries.map((e) => e.id))
  }
}

const allSelected = computed(() => trash.entries.length > 0 && selected.value.size === trash.entries.length)

/** TTL 按钮文案（7/30/60/90/永不/自定义） */
const ttlOptions = computed(() => [
  ...TTL_PRESETS.map((d) => ({ value: d, label: i18n.global.t('trash.ttlDays', { days: d }) })),
  { value: 0, label: i18n.global.t('trash.ttlNever') },
  { value: -1, label: i18n.global.t('trash.ttlCustom') },
])

function pickTtl(value: number) {
  if (value === -1) {
    customTtlOpen.value = true
    return
  }
  trash.setTtl(value)
  customTtlOpen.value = false
}

function applyCustomTtl() {
  const n = parseInt(customTtl.value, 10)
  if (!Number.isFinite(n) || n < 0) return
  trash.setTtl(n)
  customTtlOpen.value = false
  customTtl.value = ''
}

function ttlActive(value: number): boolean {
  if (value === -1) return customTtlOpen.value
  // 自定义值（非预设、非0）高亮「自定义」
  if (value === 0) return trash.ttlDays === 0
  return trash.ttlDays === value
}

// ---- 恢复 ----
async function restoreOne(id: string) {
  await trash.restore(id)
  selected.value.delete(id)
  selected.value = new Set(selected.value)
}

async function restoreSelected() {
  const ids = [...selected.value]
  await trash.restoreBatch(ids)
  selected.value = new Set()
}

// ---- 彻底删除（带确认） ----
function askPurgeOne(id: string, name: string) {
  purgeTarget.value = { kind: 'single', name, ids: [id] }
}
function askPurgeSelected() {
  if (!selected.value.size) return
  purgeTarget.value = { kind: 'batch', ids: [...selected.value] }
}
function askClearAll() {
  if (!trash.entries.length) return
  purgeTarget.value = { kind: 'all' }
}

const purgeConfirmText = computed(() => {
  const t = purgeTarget.value
  if (!t) return ''
  if (t.kind === 'single') return i18n.global.t('trash.purgeConfirm', { name: t.name })
  if (t.kind === 'all') return i18n.global.t('trash.clearAllConfirm')
  return i18n.global.t('trash.purgeBatchConfirm', { count: t.ids?.length ?? 0 })
})

function confirmPurge() {
  const t = purgeTarget.value
  if (!t) return
  if (t.kind === 'single' || t.kind === 'batch') {
    trash.purgeBatch(t.ids ?? [])
  } else {
    trash.clearAll()
  }
  selected.value = new Set()
  purgeTarget.value = null
}

/** Esc：弹窗打开时先关弹窗，否则退出回收站；弹窗打开时 Enter = 确认 */
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    if (purgeTarget.value) purgeTarget.value = null
    else emit('close')
  } else if (e.key === 'Enter' && purgeTarget.value) {
    e.preventDefault()
    confirmPurge()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

function itemTitle(e: { subtree: { title: string } }): string {
  return e.subtree.title || i18n.global.t('common.untitled')
}

/** 仅书签条目可跳转：前台新标签页打开快照中的 url（目录无 url 不响应） */
function openEntryUrl(e: { subtree: { url: string | null } }) {
  if (!e.subtree.url) return
  chrome.tabs.create({ url: e.subtree.url })
}
</script>

<template>
  <div class="trash-overlay">
    <!-- 头部 -->
    <header class="trash-head">
      <button type="button" class="trash-back" :title="$t('trash.back')" :aria-label="$t('trash.back')" @click="emit('close')">
        <FontAwesomeIcon :icon="ICONS.SIDEBAR_HIDE" />
      </button>
      <div class="trash-title">
        <FontAwesomeIcon :icon="ICONS.TRASH" class="trash-title-icon" />
        <span>{{ $t('trash.title') }}</span>
        <span class="trash-count">{{ $t('trash.count', { count: trash.count }) }}</span>
      </div>

      <div class="trash-ttl">
        <span class="trash-ttl-label">{{ $t('trash.ttlLabel') }}</span>
        <div class="trash-ttl-buttons">
          <button
            v-for="opt in ttlOptions"
            :key="opt.value"
            type="button"
            class="ttl-btn"
            :class="{ active: ttlActive(opt.value) }"
            @click="pickTtl(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
        <div v-if="customTtlOpen" class="ttl-custom">
          <input
            v-model="customTtl"
            type="number"
            min="0"
            class="ttl-input"
            :placeholder="$t('trash.ttlCustomPh')"
            @keyup.enter="applyCustomTtl"
          />
          <button type="button" class="ttl-apply" @click="applyCustomTtl">{{ $t('trash.ttlCustomApply') }}</button>
        </div>
      </div>

      <!-- 视图切换：列表 / 网格（E6 扩展，持久化偏好） -->
      <div class="trash-view-toggle">
        <button
          type="button"
          class="view-btn"
          :class="{ active: trash.view === 'list' }"
          :title="$t('trash.viewList')"
          :aria-label="$t('trash.viewList')"
          @click="trash.setView('list')"
        >
          <FontAwesomeIcon :icon="ICONS.LIST_VIEW" />
        </button>
        <button
          type="button"
          class="view-btn"
          :class="{ active: trash.view === 'grid' }"
          :title="$t('trash.viewGrid')"
          :aria-label="$t('trash.viewGrid')"
          @click="trash.setView('grid')"
        >
          <FontAwesomeIcon :icon="ICONS.GRID_VIEW" />
        </button>
      </div>

      <button
        v-if="trash.entries.length"
        type="button"
        class="trash-clearall"
        @click="askClearAll"
      >
        {{ $t('trash.clearAll') }}
      </button>
    </header>

    <!-- 列表 -->
    <div class="trash-body">
      <div v-if="!trash.entries.length" class="trash-empty">
        <FontAwesomeIcon :icon="ICONS.TRASH" class="trash-empty-icon" />
        <p>{{ $t('trash.empty') }}</p>
        <p class="trash-empty-hint">{{ $t('trash.emptyHint') }}</p>
      </div>

      <ul v-else-if="trash.view === 'list'" class="trash-list">
        <li v-for="e in trash.entries" :key="e.id" class="trash-item" :class="{ checked: selected.has(e.id) }">
          <label class="trash-check">
            <input type="checkbox" :checked="selected.has(e.id)" @change="toggleSelect(e.id)" />
          </label>

          <FontAwesomeIcon :icon="isDirNode(e.subtree) ? ICONS.FOLDER : ICONS.BOOKMARK" class="trash-item-icon" />

          <div class="trash-item-main">
            <div
              class="trash-item-title"
              :class="{ link: e.subtree.url }"
              @click="openEntryUrl(e)"
            >{{ itemTitle(e) }}</div>
            <div class="trash-item-meta">
              <span class="meta-count">{{ $t('trash.item', { count: countSubtree(e.subtree) }) }}</span>
              <span class="meta-sep">·</span>
              <span v-if="originPath(e.id)" class="meta-origin">{{ $t('trash.originAt', { path: originPath(e.id) }) }}</span>
              <span v-else class="meta-origin gone">{{ $t('trash.originGone') }}</span>
              <span class="meta-sep">·</span>
              <span class="meta-date">{{ $t('trash.deletedAt', { date: fmtDate(e.deletedAt) }) }}</span>
            </div>
          </div>

          <div class="trash-expire">
            <span v-if="trash.ttlDays <= 0" class="badge never">{{ $t('trash.neverExpire') }}</span>
            <span v-else-if="(expiresIn(e.id) ?? 1) <= 0" class="badge today">{{ $t('trash.expiresInToday') }}</span>
            <span v-else class="badge">{{ $t('trash.expiresIn', { days: expiresIn(e.id) }) }}</span>
          </div>

          <div class="trash-item-actions">
            <button type="button" class="tbtn restore" :title="$t('trash.restore')" :aria-label="$t('trash.restore')" @click="restoreOne(e.id)">
              <FontAwesomeIcon :icon="ICONS.RESTORE" />
            </button>
            <button type="button" class="tbtn purge" :title="$t('trash.purge')" :aria-label="$t('trash.purge')" @click="askPurgeOne(e.id, itemTitle(e))">
              <FontAwesomeIcon :icon="ICONS.DELETE" />
            </button>
          </div>
        </li>
      </ul>

      <!-- 网格视图：精简卡片（图标+标题+过期徽章），详情与操作 hover/选中显现 -->
      <div v-else class="trash-grid">
        <div
          v-for="e in trash.entries"
          :key="e.id"
          class="grid-card"
          :class="{ checked: selected.has(e.id) }"
          :title="`${itemTitle(e)} · ${$t('trash.item', { count: countSubtree(e.subtree) })} · ${originPath(e.id) ? $t('trash.originAt', { path: originPath(e.id) }) : $t('trash.originGone')} · ${$t('trash.deletedAt', { date: fmtDate(e.deletedAt) })}`"
          @click="toggleSelect(e.id)"
        >
          <label class="grid-check" @click.stop>
            <input type="checkbox" :checked="selected.has(e.id)" @change="toggleSelect(e.id)" />
          </label>
          <div class="grid-actions">
            <button type="button" class="tbtn restore" :title="$t('trash.restore')" :aria-label="$t('trash.restore')" @click.stop="restoreOne(e.id)">
              <FontAwesomeIcon :icon="ICONS.RESTORE" />
            </button>
            <button type="button" class="tbtn purge" :title="$t('trash.purge')" :aria-label="$t('trash.purge')" @click.stop="askPurgeOne(e.id, itemTitle(e))">
              <FontAwesomeIcon :icon="ICONS.DELETE" />
            </button>
          </div>
          <FontAwesomeIcon :icon="isDirNode(e.subtree) ? ICONS.FOLDER : ICONS.BOOKMARK" class="grid-icon" />
          <div
            class="grid-title"
            :class="{ link: e.subtree.url }"
            @click.stop="openEntryUrl(e)"
          >{{ itemTitle(e) }}</div>
          <div class="grid-expire">
            <span v-if="trash.ttlDays <= 0" class="badge never">{{ $t('trash.neverExpire') }}</span>
            <span v-else-if="(expiresIn(e.id) ?? 1) <= 0" class="badge today">{{ $t('trash.expiresInToday') }}</span>
            <span v-else class="badge">{{ $t('trash.expiresIn', { days: expiresIn(e.id) }) }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 底部批量操作 -->
    <footer v-if="trash.entries.length" class="trash-foot">
      <button type="button" class="foot-select" @click="toggleSelectAll">
        {{ allSelected ? $t('common.cancel') : $t('trash.selectAll') }}
      </button>
      <span class="foot-selected">{{ $t('trash.selected', { count: selected.size }) }}</span>
      <div class="foot-spacer" />
      <button type="button" class="foot-btn restore" :disabled="!hasSelection" @click="restoreSelected">
        {{ $t('trash.batchRestore') }}
      </button>
      <button type="button" class="foot-btn purge" :disabled="!hasSelection" @click="askPurgeSelected">
        {{ $t('trash.batchPurge') }}
      </button>
    </footer>

    <!-- 彻底删除确认弹窗（复用 modal 样式） -->
    <div v-if="purgeTarget" class="modal-mask" @click="purgeTarget = null">
      <div class="modal" @click.stop>
        <p class="modal-text">{{ purgeConfirmText }}</p>
        <div class="modal-actions">
          <button type="button" class="modal-btn" @click="purgeTarget = null">{{ $t('common.cancel') }}</button>
          <button type="button" class="modal-btn danger" @click="confirmPurge">{{ $t('trash.purge') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>
