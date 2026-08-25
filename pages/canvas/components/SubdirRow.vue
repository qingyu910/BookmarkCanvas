<script setup lang="ts">
/**
 * 子目录行（B5）：文件夹名 + 路径；点击平移画布到该子目录表。
 * 不可拖拽、不展开内容。
 */
import { computed } from 'vue'
import { ICONS } from '../../../src/lib/icons'
import { useBookmarksStore } from '../../../src/stores/bookmarks'

const props = defineProps<{ dirId: string }>()
defineEmits<{ navigate: [dirId: string] }>()

const bookmarks = useBookmarksStore()
const dir = computed(() => bookmarks.directory(props.dirId))
</script>

<template>
  <div v-if="dir" class="subdir" :title="dir.path" @click="$emit('navigate', dirId)">
    <span class="icon"><FontAwesomeIcon :icon="ICONS.FOLDER" /></span>
    <span class="name">{{ dir.title || '（未命名）' }}</span>
    <span class="path">{{ dir.path }}</span>
  </div>
</template>
