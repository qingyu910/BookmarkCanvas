<script setup lang="ts">
/**
 * 画布页入口（A2）。
 * 装配数据：加载书签树 -> 加载位置 -> 与存活目录对齐 -> 挂事件监听。
 */
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useBookmarksStore } from '../../src/stores/bookmarks'
import { usePositionsStore } from '../../src/stores/positions'
import { useViewportStore } from '../../src/stores/viewport'
import { useThemeStore } from '../../src/stores/theme'
import { useSettingsStore } from '../../src/stores/settings'
import { useSidebarStore } from '../../src/stores/sidebar'
import { useLocaleStore } from '../../src/stores/locale'
import { useTrashStore } from '../../src/stores/trash'
import { usePinsStore } from '../../src/stores/pins'
import CanvasStage from './components/CanvasStage.vue'

const bookmarks = useBookmarksStore()
const positions = usePositionsStore()
const viewport = useViewportStore()
const theme = useThemeStore()
const settings = useSettingsStore()
const sidebar = useSidebarStore()
const locale = useLocaleStore()
const trash = useTrashStore()
const pins = usePinsStore()

const ready = ref(false)
let detach: (() => void) | null = null
let detachPins: (() => void) | null = null

onMounted(async () => {
  await Promise.all([
    positions.load(),
    viewport.load(),
    theme.init(),
    settings.load(),
    sidebar.load(),
    locale.init(),
    trash.load(),
    pins.load(),
  ])
  await bookmarks.load()
  // 默认展开第一级目录（依赖书签树就绪；旧版折叠数据在此迁移）
  sidebar.initExpansion()
  // 目录集合变化（含首次）时重算位置：新目录补槽、已删除清理（F2）
  watch(
    () => bookmarks.directoryIds.join(','),
    () => positions.syncToLiveDirs(),
    { immediate: true },
  )
  // 画布打开期间实时同步（F4）
  detach = bookmarks.attachListeners()
  // 固定书签跨页面同步：popup 改固定项时画布实时跟随（与 popup 对称的 storage 对账）
  detachPins = pins.attachStorageListener()
  ready.value = true
})

onBeforeUnmount(() => {
  detach?.()
  detachPins?.()
})
</script>

<template>
  <div class="canvas-root">
    <CanvasStage v-if="ready && !bookmarks.apiUnavailable" />

    <!-- G4：书签 API 不可用的空状态 -->
    <div v-else-if="ready && bookmarks.apiUnavailable" class="empty">
      <p>{{ $t('canvas.apiUnavailable') }}</p>
    </div>
    <div v-else class="empty">
      <p>{{ $t('canvas.loading') }}</p>
    </div>
  </div>
</template>
