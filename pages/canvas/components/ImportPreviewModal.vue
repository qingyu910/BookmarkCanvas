<script setup lang="ts">
/**
 * 导入预览弹窗（L4）。
 * 展示解析统计（目录/书签数）与重复预检计数；「跳过已存在的书签」开关默认开启；
 * 确认后走 io.runImport（分批 create + 进度，L6~L8）。
 * 预览数据由 CanvasControls 选文件 -> CanvasStage 调 io.loadPreview 后打开本弹窗。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useIoStore } from '../../../src/stores/io'
import { ICONS } from '../../../src/lib/icons'

const io = useIoStore()

const emit = defineEmits<{ close: [] }>()

const skipDuplicates = ref(true)

const preview = computed(() => io.preview)
const importing = computed(() => io.importing)
const progress = computed(() => io.progress)
/** 没有重复项时开关无意义，禁用 */
const canSkip = computed(() => (preview.value?.duplicates ?? 0) > 0)
const progressPct = computed(() => {
  if (!progress.value || !progress.value.total) return 0
  return Math.min(100, Math.round((progress.value.done / progress.value.total) * 100))
})

function close() {
  if (importing.value) return // 导入进行中不允许关闭
  io.clearPreview()
  emit('close')
}

async function confirmImport() {
  if (!preview.value) return
  await io.runImport(skipDuplicates.value)
  emit('close')
}

/** Esc 关闭（导入中忽略）；导入中 Enter 不触发确认防误触 */
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    close()
  }
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div class="modal-mask" @click="close">
      <div class="modal import-modal" @click.stop>
        <p class="modal-text import-title">
          <FontAwesomeIcon :icon="ICONS.IMPORT" class="import-title-icon" />
          {{ $t('io.importTitle') }}
        </p>

        <div v-if="preview" class="import-stats">
          <span>{{ $t('io.importStats', { dirs: preview.stats.dirs, bookmarks: preview.stats.bookmarks }) }}</span>
          <span v-if="preview.duplicates > 0" class="import-dup">
            {{ $t('io.importDup', { count: preview.duplicates }) }}
          </span>
          <span v-else class="import-nodup">{{ $t('io.importNoDup') }}</span>
        </div>

        <label class="modal-check" :class="{ disabled: !canSkip }">
          <input v-model="skipDuplicates" type="checkbox" :disabled="!canSkip" />
          {{ $t('io.skipDup') }}
        </label>
        <p class="import-hint">{{ $t('io.importHint') }}</p>

        <!-- 导入进度（L6 分批执行） -->
        <div v-if="importing && progress" class="import-progress">
          <div class="import-progress-bar">
            <div class="import-progress-fill" :style="{ width: `${progressPct}%` }" />
          </div>
          <span class="import-progress-text">{{ $t('io.importing', { done: progress.done, total: progress.total }) }}</span>
        </div>

        <div class="modal-actions">
          <button type="button" class="modal-btn" :disabled="importing" @click="close">{{ $t('common.cancel') }}</button>
          <button type="button" class="modal-btn danger" :disabled="importing || !preview" @click="confirmImport">
            {{ $t('io.importAction') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
