<script setup lang="ts">
/**
 * Popup 仅作入口（A1）：打开画布按钮 + 书签总数显示。
 */
import { computed, onMounted, ref } from 'vue'
import { useBookmarksStore } from '../stores/bookmarks'
import { useThemeStore } from '../stores/theme'
import { useLocaleStore } from '../stores/locale'

const bookmarks = useBookmarksStore()
const theme = useThemeStore()
const locale = useLocaleStore()
const loading = ref(true)

onMounted(async () => {
  void theme.init()
  void locale.init()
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
    <h1 class="title">BookmarkCanvas</h1>
    <p class="count" :data-loading="loading">
      <template v-if="loading">{{ $t('popup.loadingBookmarks') }}</template>
      <template v-else-if="unavailable">{{ $t('popup.apiUnavailable') }}</template>
      <template v-else>{{ $t('popup.bookmarkCount', { count: total }) }}</template>
    </p>
    <button class="open" type="button" :disabled="unavailable" @click="openCanvas">
      {{ $t('popup.openCanvas') }}
    </button>
  </div>
</template>
