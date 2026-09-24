<script setup lang="ts">
/**
 * 右上角控件（A5）：放大 / 缩小 / 复位 / 适应内容 / 主题切换 / 重新布局 / 随机打乱 / 删除确认开关 / 语言切换。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ICONS } from '../../../src/lib/icons'
import { useLocaleStore } from '../../../src/stores/locale'
import { LOCALE_LABELS, SUPPORTED_LOCALES } from '../../../src/i18n'

defineProps<{ scale: number; theme: 'light' | 'dark'; skipDeleteConfirm: boolean; trashCount: number }>()
defineEmits<{
  'zoom-in': []
  'zoom-out': []
  reset: []
  fit: []
  'toggle-theme': []
  relayout: []
  shuffle: []
  'toggle-delete-confirm': []
  'open-trash': []
  'request-cleanup': []
}>()

const locale = useLocaleStore()
const langOpen = ref(false)

function toggleLang() {
  langOpen.value = !langOpen.value
}

function pickLang(loc: string) {
  void locale.setLocale(loc)
  langOpen.value = false
}

function onDocPointerDown(e: PointerEvent) {
  const root = (e.target as HTMLElement)?.closest?.('.lang-picker')
  if (!root) langOpen.value = false
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') langOpen.value = false
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div class="controls">
    <button type="button" :title="$t('controls.zoomIn')" @click="$emit('zoom-in')"><FontAwesomeIcon :icon="ICONS.ZOOM_IN" /></button>
    <span class="scale">{{ Math.round(scale * 100) }}%</span>
    <button type="button" :title="$t('controls.zoomOut')" @click="$emit('zoom-out')"><FontAwesomeIcon :icon="ICONS.ZOOM_OUT" /></button>
    <button type="button" :title="$t('controls.reset')" @click="$emit('reset')"><FontAwesomeIcon :icon="ICONS.RESET" /></button>
    <button type="button" :title="$t('controls.fitContent')" @click="$emit('fit')"><FontAwesomeIcon :icon="ICONS.FIT" /></button>
    <button type="button" :title="$t('controls.relayout')" @click="$emit('relayout')"><FontAwesomeIcon :icon="ICONS.RELAYOUT" /></button>
    <button type="button" :title="$t('controls.shuffle')" @click="$emit('shuffle')"><FontAwesomeIcon :icon="ICONS.SHUFFLE" /></button>
    <button
      type="button"
      :title="skipDeleteConfirm ? $t('controls.deleteConfirmOn') : $t('controls.deleteConfirmOff')"
      @click="$emit('toggle-delete-confirm')"
    >
      <FontAwesomeIcon :icon="skipDeleteConfirm ? ICONS.CONFIRM_OFF : ICONS.CONFIRM_ON" />
    </button>
    <button type="button" :title="theme === 'dark' ? $t('controls.themeDay') : $t('controls.themeNight')" @click="$emit('toggle-theme')">
      <FontAwesomeIcon :icon="theme === 'dark' ? ICONS.THEME_LIGHT : ICONS.THEME_DARK" />
    </button>

    <!-- 清除空目录（J 域） -->
    <button type="button" :title="$t('cleanup.button')" @click="$emit('request-cleanup')">
      <FontAwesomeIcon :icon="ICONS.BROOM" />
    </button>

    <!-- 回收站入口 -->
    <button
      type="button"
      class="trash-entry"
      :title="$t('trash.open')"
      @click="$emit('open-trash')"
    >
      <FontAwesomeIcon :icon="ICONS.TRASH" />
      <span v-if="trashCount > 0" class="trash-badge">{{ trashCount > 99 ? '99+' : trashCount }}</span>
    </button>

    <!-- 语言选择器 -->
    <div class="lang-picker">
      <button
        type="button"
        class="lang-btn"
        :title="$t('controls.language')"
        :aria-expanded="langOpen"
        aria-haspopup="listbox"
        @click="toggleLang"
      >
        <FontAwesomeIcon :icon="ICONS.LANGUAGE" />
      </button>
      <div v-if="langOpen" class="lang-menu" role="listbox">
        <button
          v-for="loc in SUPPORTED_LOCALES"
          :key="loc"
          type="button"
          class="lang-item"
          :class="{ active: loc === locale.locale }"
          role="option"
          :aria-selected="loc === locale.locale"
          @click="pickLang(loc)"
        >
          {{ LOCALE_LABELS[loc] }}
        </button>
      </div>
    </div>
  </div>
</template>
