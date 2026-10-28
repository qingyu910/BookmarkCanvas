<script setup lang="ts">
/**
 * 设置面板（P0-4 / P1-2）：齿轮 + 弹层。
 * 底部不再常驻「中文」「Font Awesome（现行）」这类实现名，全部收进这里：
 * 外观（日/夜）· 语言 · 图标风格 · 删除前确认。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useSettingsStore } from '../../../src/stores/settings'
import { useThemeStore } from '../../../src/stores/theme'
import { useLocaleStore } from '../../../src/stores/locale'
import { LOCALE_LABELS, SUPPORTED_LOCALES } from '../../../src/i18n'
import { ICON_THEME_LIST, iconThemeLabelKey, type IconThemeId } from '../../../src/lib/iconThemes'
import { ICONS } from '../../../src/lib/icons'

withDefaults(defineProps<{ direction?: 'up' | 'down' }>(), { direction: 'up' })

const settings = useSettingsStore()
const theme = useThemeStore()
const locale = useLocaleStore()

const open = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLButtonElement | null>(null)

function close() {
  open.value = false
  triggerEl.value?.focus()
}

function onDocPointerDown(e: PointerEvent) {
  const t = e.target as HTMLElement | null
  if (open.value && t && !rootEl.value?.contains(t)) open.value = false
}
function onDocKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) close()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown)
  document.addEventListener('keydown', onDocKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onDocKey)
})

function pickIconTheme(id: IconThemeId) {
  settings.setIconTheme(id)
}
</script>

<template>
  <div ref="rootEl" class="settings-root">
    <button
      ref="triggerEl"
      type="button"
      class="sidebar-tool-btn"
      :title="$t('controls.settings')"
      :aria-label="$t('controls.settings')"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="open = !open"
    >
      <FontAwesomeIcon :icon="ICONS.SETTINGS" />
    </button>

    <div
      v-if="open"
      class="settings-pop"
      :class="direction"
      role="dialog"
      aria-modal="false"
      :aria-label="$t('settings.title')"
    >
      <p class="settings-title">{{ $t('settings.title') }}</p>

      <!-- 外观 -->
      <div class="settings-group">
        <span class="settings-group-label">{{ $t('settings.appearance') }}</span>
        <div class="seg" role="group" :aria-label="$t('settings.appearance')">
          <button
            type="button"
            class="seg-btn"
            :class="{ active: theme.theme === 'light' }"
            :aria-pressed="theme.theme === 'light'"
            @click="theme.setTheme('light')"
          >
            {{ $t('settings.light') }}
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: theme.theme === 'dark' }"
            :aria-pressed="theme.theme === 'dark'"
            @click="theme.setTheme('dark')"
          >
            {{ $t('settings.dark') }}
          </button>
        </div>
      </div>

      <!-- 语言 -->
      <div class="settings-group">
        <span class="settings-group-label">{{ $t('controls.language') }}</span>
        <div class="settings-list" role="listbox" :aria-label="$t('controls.language')">
          <button
            v-for="loc in SUPPORTED_LOCALES"
            :key="loc"
            type="button"
            class="settings-item"
            :class="{ active: loc === locale.locale }"
            role="option"
            :aria-selected="loc === locale.locale"
            @click="locale.setLocale(loc)"
          >
            {{ LOCALE_LABELS[loc] }}
          </button>
        </div>
      </div>

      <!-- 图标风格 -->
      <div class="settings-group">
        <span class="settings-group-label">{{ $t('controls.iconTheme') }}</span>
        <div class="settings-list" role="listbox" :aria-label="$t('controls.iconTheme')">
          <button
            v-for="t in ICON_THEME_LIST"
            :key="t.id"
            type="button"
            class="settings-item"
            :class="{ active: t.id === settings.iconTheme }"
            role="option"
            :aria-selected="t.id === settings.iconTheme"
            @click="pickIconTheme(t.id)"
          >
            {{ $t(iconThemeLabelKey(t.id)) }}
          </button>
        </div>
      </div>

      <div class="settings-sep" role="separator" />

      <!-- 删除前确认 -->
      <label class="settings-row">
        <span class="settings-row-main">
          <span class="settings-label">{{ $t('settings.deleteConfirm') }}</span>
          <span class="settings-hint">{{ $t('settings.deleteConfirmHint') }}</span>
        </span>
        <input
          type="checkbox"
          class="settings-switch"
          :checked="!settings.skipDeleteConfirm"
          @change="settings.setSkipDeleteConfirm(!($event.target as HTMLInputElement).checked)"
        />
      </label>
    </div>
  </div>
</template>
