<script setup lang="ts">
/**
 * 右上角控件（A5）：删除确认开关 / 清除空目录 / 回收站。
 * K/L 域扩展：去重入口、导入（隐藏 file input）、导出（下拉菜单）。
 * 视图布局类拆至 ViewControls（右下角）；主题切换与语言切换移至侧边栏底部。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ICONS } from '../../../src/lib/icons'

defineProps<{ skipDeleteConfirm: boolean; trashCount: number }>()
const emit = defineEmits<{
  'toggle-delete-confirm': []
  'open-trash': []
  'request-cleanup': []
  'open-dedupe': []
  /** 文件已选中并读出文本（Netscape HTML 或 JSON 快照） */
  'import-text': [text: string]
  export: [kind: 'html' | 'json']
}>()

const exportOpen = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

function pickExport(kind: 'html' | 'json') {
  exportOpen.value = false
  emit('export', kind)
}

function onDocPointerDown(e: PointerEvent) {
  const target = e.target as HTMLElement
  if (!target?.closest?.('.export-picker')) exportOpen.value = false
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    exportOpen.value = false
  }
}

/** 导入：触发隐藏文件选择；选中后读文本上抛（L3 解析在 io store） */
function pickImport() {
  fileInput.value?.click()
}

async function onFileChosen(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // 允许重复选择同一文件
  if (!file) return
  const text = await file.text()
  emit('import-text', text)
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
    <!-- 回收站入口：操作栏最左侧，紧邻删除确认（两者语义相关） -->
    <button
      type="button"
      class="trash-entry"
      :title="$t('trash.open')"
      :aria-label="$t('trash.open')"
      @click="$emit('open-trash')"
    >
      <FontAwesomeIcon :icon="ICONS.TRASH" />
      <span v-if="trashCount > 0" class="trash-badge">{{ trashCount > 99 ? '99+' : trashCount }}</span>
    </button>

    <button
      type="button"
      :title="skipDeleteConfirm ? $t('controls.deleteConfirmOn') : $t('controls.deleteConfirmOff')"
      :aria-label="skipDeleteConfirm ? $t('controls.deleteConfirmOn') : $t('controls.deleteConfirmOff')"
      @click="$emit('toggle-delete-confirm')"
    >
      <FontAwesomeIcon :icon="skipDeleteConfirm ? ICONS.CONFIRM_OFF : ICONS.CONFIRM_ON" />
    </button>

    <!-- 清除空目录（J 域） -->
    <button type="button" :title="$t('cleanup.button')" :aria-label="$t('cleanup.button')" @click="$emit('request-cleanup')">
      <FontAwesomeIcon :icon="ICONS.BROOM" />
    </button>

    <!-- 去重入口（K 域） -->
    <button type="button" :title="$t('dedupe.open')" :aria-label="$t('dedupe.open')" @click="$emit('open-dedupe')">
      <FontAwesomeIcon :icon="ICONS.CLONE" />
    </button>

    <!-- 导入（L 域）：隐藏 file input，accept 限 HTML/JSON -->
    <button type="button" :title="$t('io.importBtn')" :aria-label="$t('io.importBtn')" @click="pickImport">
      <FontAwesomeIcon :icon="ICONS.IMPORT" />
    </button>
    <input
      ref="fileInput"
      type="file"
      accept=".html,.htm,.json,application/json,text/html"
      class="io-file-input"
      @change="onFileChosen"
    />

    <!-- 导出（L 域）：下拉菜单 -->
    <div class="export-picker">
      <button
        type="button"
        class="export-btn"
        :title="$t('io.exportBtn')"
        :aria-label="$t('io.exportBtn')"
        :aria-expanded="exportOpen"
        aria-haspopup="menu"
        @click="exportOpen = !exportOpen"
      >
        <FontAwesomeIcon :icon="ICONS.EXPORT" />
      </button>
      <div v-if="exportOpen" class="lang-menu export-menu" role="menu">
        <button type="button" class="lang-item" role="menuitem" @click="pickExport('html')">
          {{ $t('io.exportHtml') }}
        </button>
        <button type="button" class="lang-item" role="menuitem" @click="pickExport('json')">
          {{ $t('io.exportJson') }}
        </button>
      </div>
    </div>
  </div>
</template>
