<script setup lang="ts">
/**
 * 子目录行（B5）：文件夹名 + 路径；点击平移画布到该子目录表。
 * 可拖拽（C6）：拖动本行 = 移动该子目录的父级归属，落点为别的表体（追加为子目录）或侧边栏树。
 * 不可展开内容。
 */
import { computed } from 'vue'
import { ICONS } from '../../../src/lib/icons'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { shouldSuppressClick } from '../../../src/lib/dragGuard'

const props = defineProps<{
  dirId: string
  /** 本行正在被拖拽（淡化显示，与 BookmarkRow 一致） */
  dimmed?: boolean
}>()
const emit = defineEmits<{
  navigate: [dirId: string]
  /** 拖拽入口：pointerdown 冒泡到 DirectoryTable -> dnd.onDirPointerDown（C6） */
  pointerdown: [e: PointerEvent]
}>()

const bookmarks = useBookmarksStore()
const dir = computed(() => bookmarks.directory(props.dirId))
/** 子目录条目数（书签 + 子目录）：行内第二行给「N 项」，替代原先与表名重复的路径 */
const itemCount = computed(() => (dir.value ? bookmarks.rawChildren(props.dirId).length : 0))

/** 拖拽刚结束时浏览器会补发 click，须吞掉以免误触发导航（C4，与 BookmarkRow 一致） */
function onClick() {
  if (shouldSuppressClick()) return
  emit('navigate', props.dirId)
}
</script>

<template>
  <div
    v-if="dir"
    class="subdir"
    :class="{ 'being-dragged': dimmed }"
    :data-child-id="dirId"
    role="button"
    tabindex="0"
    :title="dir.path"
    :aria-label="dir.title || $t('common.untitled')"
    @pointerdown="(e) => emit('pointerdown', e)"
    @click="onClick"
    @keydown.enter="onClick"
    @keydown.space.prevent="onClick"
  >
    <span class="site-avatar folder"><FontAwesomeIcon :icon="ICONS.FOLDER" /></span>
    <span class="texts">
      <span class="name">{{ dir.title || $t('common.untitled') }}</span>
      <span class="path">{{ $t('dir.countItems', { count: itemCount }) }}</span>
    </span>
  </div>
</template>
