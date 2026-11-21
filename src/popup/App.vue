<script setup lang="ts">
/**
 * Popup 快速取用面板（随机 / 最近添加双 tab）。
 *
 * - 默认「随机」：从全部书签中抽取 20 条（sampleN），「换一批」重新抽；
 *   「随机跳转」从当前这 20 条里再随机打开一条。行点击可直接打开。
 * - 「最近添加」：保留旧面板内容（固定书签 + 最近添加），行尾固定 / 复制 URL / 复制 Markdown。
 * - 搜索：输入即进入搜索结果视图（隐藏 tabs / 随机工具条），清空后回到当前 tab。
 * - 键盘：↑↓ 循环当前可见行；Enter 新标签 / Shift+Enter 新窗口 / Ctrl(Cmd)+Enter 后台标签；Esc 清空。
 */

import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useBookmarksStore } from '../stores/bookmarks'
import { usePinsStore } from '../stores/pins'
import { useThemeStore } from '../stores/theme'
import { useLocaleStore } from '../stores/locale'
import { useTrashStore } from '../stores/trash'
import { searchBookmarks } from '../lib/search'
import { findDuplicates } from '../lib/dedupe'
import { sampleN } from '../lib/sampling'
import { ICONS } from '../lib/icons'
import type { BookmarkNode } from '../lib/tree'

type BookmarkItem = BookmarkNode & { url: string; parentId: string }
type Section = 'pinned' | 'recent' | 'result' | 'random'
type Tab = 'random' | 'recent'
interface Row {
  node: BookmarkItem
  pinned: boolean
  section: Section
}

/** 随机 tab 每批抽取条数 */
const RANDOM_COUNT = 20
/** 最近 tab 默认展示条数，「加载更多」每次追加同样数量 */
const RECENT_PAGE_SIZE = 10

const bookmarks = useBookmarksStore()
const pins = usePinsStore()
const theme = useThemeStore()
const locale = useLocaleStore()
const trash = useTrashStore()
const { t } = useI18n()

const query = ref('')
const sel = ref(-1)
const tab = ref<Tab>('random')
const randomIds = ref<string[]>([])
const recentLimit = ref(RECENT_PAGE_SIZE)
const inputEl = ref<HTMLInputElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
let detachPins: (() => void) | null = null
let copiedTimer: ReturnType<typeof setTimeout> | null = null

const loading = computed(() => !bookmarks.loaded)
const unavailable = computed(() => bookmarks.apiUnavailable)

/** 全部可打开书签（url != null），随机与最近列表的共同数据源 */
const allBookmarks = computed<BookmarkItem[]>(() => {
  const out: BookmarkItem[] = []
  for (const node of Object.values(bookmarks.tree.nodes)) {
    if (node.url != null && node.parentId != null) out.push(node as BookmarkItem)
  }
  return out
})

/** 未固定书签：随机抽样数据源（固定项已在前置区展示，不再参与随机） */
const unpinnedBookmarks = computed<BookmarkItem[]>(() => {
  const pinnedSet = new Set(pins.ids)
  return allBookmarks.value.filter((n) => !pinnedSet.has(n.id))
})

/** 本批随机结果（按抽样顺序；书签被删/被固定后自动过滤） */
const randomRows = computed<Row[]>(() => {
  const pinnedSet = new Set(pins.ids)
  const out: Row[] = []
  for (const id of randomIds.value) {
    const node = bookmarks.bookmark(id)
    if (!node || node.url == null || node.parentId == null) continue
    if (pinnedSet.has(node.id)) continue
    out.push({ node: node as BookmarkItem, pinned: false, section: 'random' })
  }
  return out
})

/** 已固定行：两个 tab 共享的前置区（展示顺序 = 固定先后） */
const pinnedRows = computed<Row[]>(() =>
  pins.pinned.map((node) => ({ node, pinned: true, section: 'pinned' as const })),
)

/** 最近添加：dateAdded 最新的 3 条（排除已固定，避免与固定区重复） */
const recentRows = computed<Row[]>(() => {
  const pinnedSet = new Set(pins.ids)
  return allBookmarks.value
    .filter((n) => !pinnedSet.has(n.id))
    .sort((a, b) => b.dateAdded - a.dateAdded)
    .slice(0, recentLimit.value)
    .map((node) => ({ node, pinned: false, section: 'recent' as const }))
})

/** 搜索结果（DFS 先序，截前 6 条） */
const resultList = computed<BookmarkItem[]>(() => {
  const q = query.value.trim()
  if (!q) return []
  return searchBookmarks(bookmarks.tree, bookmarks.rootId, q)
    .flatMap((id) => {
      const n = bookmarks.bookmark(id)
      return n ? [n] : []
    })
    .slice(0, 6)
})

const showResults = computed(() => query.value.trim().length > 0)

const rows = computed<Row[]>(() => {
  if (showResults.value) {
    return resultList.value.map((node) => ({
      node,
      pinned: pins.has(node.id),
      section: 'result' as const,
    }))
  }
  const top = pinnedRows.value
  return tab.value === 'random' ? [...top, ...randomRows.value] : [...top, ...recentRows.value]
})

const randomHint = computed(() => {
  if (!bookmarks.loaded || bookmarks.apiUnavailable) return ''
  const total = unpinnedBookmarks.value.length
  if (!total) return ''
  if (total <= RANDOM_COUNT) return t('popup.randomAll', { total })
  return t('popup.randomHint', { total, count: randomRows.value.length })
})

const randomDisabled = computed(
  () => !bookmarks.loaded || bookmarks.apiUnavailable || randomRows.value.length === 0,
)

/** 最近 tab 是否还有更多可加载（搜索态不提供加载更多） */
const hasMoreRecent = computed(
  () =>
    !showResults.value &&
    tab.value === 'recent' &&
    unpinnedBookmarks.value.length > recentLimit.value,
)

function loadMoreRecent() {
  recentLimit.value += RECENT_PAGE_SIZE
}

// 固定/取消固定会让行数变化（recent 排除已固定），clamp 选中项
watch(
  () => rows.value.length,
  (len) => {
    if (!len) {
      sel.value = -1
      return
    }
    if (sel.value >= len) sel.value = len - 1
  },
)

// 搜索输入即回到结果首行；清空后随机 tab 不预选任何行（避免误以为它是本次随机结果）
watch(query, () => {
  sel.value = showResults.value ? 0 : tab.value === 'random' ? -1 : 0
  listEl.value?.scrollTo({ top: 0 })
})

// 键盘选中行跟随滚动，20 条随机列表下也能一直看到当前项
watch(sel, () => {
  void nextTick(() => {
    listEl.value?.querySelector<HTMLElement>('.row.sel')?.scrollIntoView({ block: 'nearest' })
  })
})

// ---- 随机 ----

function refreshRandom() {
  if (!bookmarks.loaded || bookmarks.apiUnavailable) {
    randomIds.value = []
    return
  }
  randomIds.value = sampleN(unpinnedBookmarks.value, RANDOM_COUNT).map((node) => node.id)
  sel.value = -1
  listEl.value?.scrollTo({ top: 0 })
  inputEl.value?.focus()
}

function switchTab(next: Tab) {
  if (tab.value === next) return
  tab.value = next
  sel.value = next === 'random' ? -1 : 0
  listEl.value?.scrollTo({ top: 0 })
  if (next === 'random' && !randomIds.value.length) refreshRandom()
  inputEl.value?.focus()
}

/** 从当前这批 20 条里随机打开一条 */
function openRandomPick() {
  const target = sampleN(randomRows.value, 1)[0]
  if (target) openRow(target)
}

// ---- 行为 ----

function canvasUrl(view?: 'trash' | 'dedupe'): string {
  const base = chrome.runtime.getURL('pages/canvas.html')
  return view ? `${base}?view=${view}` : base
}

function openCanvas(view?: 'trash' | 'dedupe') {
  chrome.tabs.create({ url: canvasUrl(view) })
  window.close()
}

/** Enter 新标签前台 / Shift+Enter 新窗口 / Ctrl(Cmd)+Enter 后台标签 */
function openRow(row: Row, opts: { window?: boolean; background?: boolean } = {}) {
  if (opts.window) void chrome.windows.create({ url: row.node.url, focused: true })
  else chrome.tabs.create({ url: row.node.url, active: opts.background !== true })
  window.close()
}

const copied = ref<string | null>(null)

async function copyRow(row: Row, kind: 'url' | 'md') {
  try {
    const text =
      kind === 'md' ? `[${row.node.title || row.node.url}](${row.node.url})` : row.node.url
    await navigator.clipboard.writeText(text)
    copied.value = `${row.node.id}:${kind}`
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied.value = null), 1200)
  } catch {
    // 复制失败静默：popup 生命周期短，不引入 toast 基建
  }
}

async function togglePin(row: Row) {
  await pins.toggle(row.node.id)
}

// ---- 键盘流 ----

function onKeydown(e: KeyboardEvent) {
  const len = rows.value.length
  if (e.key === 'ArrowDown') {
    if (len) {
      sel.value = sel.value < 0 ? 0 : (sel.value + 1) % len
      e.preventDefault()
    }
  } else if (e.key === 'ArrowUp') {
    if (len) {
      sel.value = sel.value < 0 ? len - 1 : (sel.value - 1 + len) % len
      e.preventDefault()
    }
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const row = sel.value >= 0 ? rows.value[sel.value] : undefined
    if (row) openRow(row, { window: e.shiftKey, background: e.ctrlKey || e.metaKey })
  } else if (e.key === 'Escape') {
    query.value = ''
    sel.value = tab.value === 'random' ? -1 : 0
  }
}

// ---- 展示辅助 ----

const FAV_COLORS = ['#378ADD', '#7F77DD', '#1D9E75', '#BA7517', '#D85A30', '#D4537E']

function hostOf(node: BookmarkItem): string {
  try {
    return new URL(node.url).hostname
  } catch {
    return node.url
  }
}

function colorOf(node: BookmarkItem): string {
  const s = hostOf(node) || node.title || node.url
  let h = 7
  for (const ch of s) h = (h * 31 + (ch.codePointAt(0) ?? 0)) | 0
  return FAV_COLORS[Math.abs(h) % FAV_COLORS.length]
}

function letterOf(node: BookmarkItem): string {
  const s = (node.title || hostOf(node) || node.url).trim()
  return s ? s.charAt(0).toUpperCase() : '?'
}

function sectionLabel(section: Section): string {
  if (section === 'pinned') return t('popup.pinned')
  if (section === 'recent') return t('popup.recent')
  if (section === 'random') return t('popup.tabRandom')
  return `${t('popup.results')} · ${rows.value.length}`
}

/** 去重可清理数（重复组内除保留项外均可删），快捷入口角标 */
const dupCount = computed(() =>
  bookmarks.loaded && !bookmarks.apiUnavailable
    ? findDuplicates(bookmarks.tree).reduce((n, g) => n + g.members.length - 1, 0)
    : 0,
)

onMounted(async () => {
  void theme.init()
  void locale.init()
  detachPins = pins.attachStorageListener()
  await Promise.all([pins.load(), trash.load()])
  await bookmarks.load()
  refreshRandom()
  inputEl.value?.focus()
})

onBeforeUnmount(() => {
  detachPins?.()
  if (copiedTimer) clearTimeout(copiedTimer)
})
</script>

<template>
  <div class="popup">
    <div class="search-wrap">
      <FontAwesomeIcon :icon="ICONS.SEARCH" class="search-ico" />
      <input
        ref="inputEl"
        v-model="query"
        class="search"
        type="text"
        :placeholder="$t('popup.searchPh')"
        :disabled="unavailable"
        spellcheck="false"
        autocomplete="off"
        @keydown="onKeydown"
      />
    </div>

    <div v-if="!showResults" class="tabs" role="tablist">
      <button
        type="button"
        class="tab"
        :class="{ active: tab === 'random' }"
        role="tab"
        :aria-selected="tab === 'random'"
        aria-controls="bookmark-list"
        @click="switchTab('random')"
      >
        {{ $t('popup.tabRandom') }}
        <span v-if="bookmarks.loaded && !unavailable" class="tab-count">{{ randomRows.length }}</span>
      </button>
      <button
        type="button"
        class="tab"
        :class="{ active: tab === 'recent' }"
        role="tab"
        :aria-selected="tab === 'recent'"
        aria-controls="bookmark-list"
        @click="switchTab('recent')"
      >
        {{ $t('popup.recent') }}
      </button>
    </div>

    <template v-if="!showResults && tab === 'random'">
      <div class="random-bar">
        <button
          type="button"
          class="random-jump"
          :disabled="randomDisabled"
          :title="$t('popup.randomJumpTitle', { count: randomRows.length })"
          @click="openRandomPick"
        >
          <FontAwesomeIcon :icon="ICONS.DICE" />
          {{ $t('popup.randomJump') }}
        </button>
        <button
          type="button"
          class="random-refresh"
          :disabled="randomDisabled"
          :title="$t('popup.refreshList')"
          @click="refreshRandom"
        >
          <FontAwesomeIcon :icon="ICONS.SHUFFLE" />
          {{ $t('popup.refreshList') }}
        </button>
      </div>
      <p v-if="randomHint" class="random-hint">{{ randomHint }}</p>
    </template>

    <div id="bookmark-list" ref="listEl" class="list">
      <div v-if="loading" class="empty">{{ $t('popup.loadingBookmarks') }}</div>
      <div v-else-if="unavailable" class="empty">{{ $t('popup.apiUnavailable') }}</div>
      <template v-else-if="rows.length">
        <template v-for="(row, i) in rows" :key="row.node.id">
          <div
            v-if="(i > 0 || row.section !== 'random') && (i === 0 || rows[i - 1].section !== row.section)"
            class="sec"
          >
            {{ sectionLabel(row.section) }}
          </div>
          <div class="row" :class="{ sel: i === sel }" @click="openRow(row)" @mouseenter="sel = i">
            <span class="fav" :style="{ background: colorOf(row.node) }">{{ letterOf(row.node) }}</span>
            <span class="meta">
              <span class="t">{{ row.node.title || row.node.url }}</span>
              <span class="d">{{ hostOf(row.node) }}</span>
            </span>
            <span class="ops" @click.stop @pointerdown.stop>
              <button
                type="button"
                class="op"
                :class="{ on: row.pinned }"
                :title="row.pinned ? $t('popup.unpin') : $t('popup.pin')"
                :aria-label="row.pinned ? $t('popup.unpin') : $t('popup.pin')"
                @click="togglePin(row)"
              >
                <FontAwesomeIcon :icon="ICONS.KEEP" />
              </button>
              <button
                type="button"
                class="op"
                :title="$t('popup.copyUrl')"
                :aria-label="$t('popup.copyUrl')"
                @click="copyRow(row, 'url')"
              >
                <FontAwesomeIcon :icon="copied === row.node.id + ':url' ? ICONS.SAVE : ICONS.CLONE" />
              </button>
              <button
                type="button"
                class="op"
                :title="$t('popup.copyMd')"
                :aria-label="$t('popup.copyMd')"
                @click="copyRow(row, 'md')"
              >
                <FontAwesomeIcon :icon="copied === row.node.id + ':md' ? ICONS.SAVE : ICONS.COPY_MD" />
              </button>
            </span>
          </div>
        </template>
        <button v-if="hasMoreRecent" type="button" class="load-more" @click="loadMoreRecent">
          {{ $t('popup.loadMore') }}
        </button>
      </template>
      <div v-else class="empty">
        {{ showResults ? $t('popup.noResult') : tab === 'random' ? $t('popup.noBookmarks') : $t('popup.noData') }}
      </div>
    </div>

    <div class="quick">
      <button type="button" class="quick-btn primary" :disabled="unavailable" @click="openCanvas()">
        <FontAwesomeIcon :icon="ICONS.BOOKMARK" />{{ $t('popup.openCanvas') }}
      </button>
      <button type="button" class="quick-btn" :disabled="unavailable" @click="openCanvas('trash')">
        <FontAwesomeIcon :icon="ICONS.TRASH" />{{ $t('trash.open') }}
        <span v-if="trash.count" class="cnt">{{ trash.count }}</span>
      </button>
      <button type="button" class="quick-btn" :disabled="unavailable" @click="openCanvas('dedupe')">
        <FontAwesomeIcon :icon="ICONS.CLONE" />{{ $t('dedupe.open') }}
        <span v-if="dupCount" class="cnt">{{ dupCount }}</span>
      </button>
    </div>

    <div class="foot">
      <span>{{ loading || unavailable ? '—' : $t('popup.bookmarkCount', { count: bookmarks.bookmarkCount }) }}</span>
      <span>{{ loading ? '—' : $t('popup.trashStat', { count: trash.count }) }}</span>
    </div>
  </div>
</template>
