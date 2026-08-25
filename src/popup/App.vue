<script setup lang="ts">
/**
 * Popup 仅作入口（A1）：打开画布按钮 + 书签总数显示。
 */
import { computed, onMounted, ref } from 'vue'
import { useBookmarksStore } from '../stores/bookmarks'
import { useThemeStore } from '../stores/theme'

const bookmarks = useBookmarksStore()
const theme = useThemeStore()
const loading = ref(true)

onMounted(async () => {
  void theme.init()
  await bookmarks.load()
  loading.value = false
})

const total = computed(() => bookmarks.bookmarkCount)
const unavailable = computed(() => bookmarks.apiUnavailable)

function openCanvas() {
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/canvas.html') })
  window.close()
}
</script>

<template>
  <div class="popup">
    <h1 class="title">FastBookmark</h1>
    <p class="count" :data-loading="loading">
      <template v-if="loading">书签读取中…</template>
      <template v-else-if="unavailable">书签 API 不可用（请检查扩展权限）</template>
      <template v-else>共 {{ total }} 条书签</template>
    </p>
    <button class="open" type="button" :disabled="unavailable" @click="openCanvas">
      打开书签画布
    </button>
  </div>
</template>
