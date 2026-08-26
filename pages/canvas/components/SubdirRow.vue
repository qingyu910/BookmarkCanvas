<script setup lang="ts">
/**
 * 子目录行（B5）：文件夹名 + 路径；点击平移画布到该子目录表。
 * 不可拖拽、不展开内容。
 */
import { computed } from 'vue'
import { ICONS } from '../../../src/lib/icons'
import { useBookmarksStore } from '../../../src/stores/bookmarks'
import { shouldSuppressClick } from '../../../src/lib/dragGuard'

const props = defineProps<{ dirId: string }>()
const emit = defineEmits<{ navigate: [dirId: string] }>()

const bookmarks = useBookmarksStore()
const dir = computed(() => bookmarks.directory(props.dirId))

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
    role="button"
    tabindex="0"
    :title="dir.path"
    :aria-label="dir.title || $t('common.untitled')"
    @click="onClick"
    @keydown.enter="onClick"
    @keydown.space.prevent="onClick"
  >
    <span class="icon"><FontAwesomeIcon :icon="ICONS.FOLDER" /></span>
    <span class="name">{{ dir.title || $t('common.untitled') }}</span>
    <span class="path">{{ dir.path }}</span>
  </div>
</template>
