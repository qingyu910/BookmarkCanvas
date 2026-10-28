<script setup lang="ts">
/**
 * 右下角视图控件（A5 拆分）：缩小 / 比例 / 放大 / 回到 100% / 适应内容 / 重新布局 / 随机打乱。
 * P0-4：顺序改为「− 100% +」（通用心智）。
 * P0-4 修订：百分比不再「单击即跳 100%」（无预期的隐式动作），改为打开预设比例
 * 菜单（Figma / 浏览器同款心智），100% 只作为其中一个可选项；
 * 需要一键复位时用旁边独立的主页钮（房子图标，复用 RESET 槽位）直接落回 100%。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ICONS } from '../../../src/lib/icons'

const props = defineProps<{ scale: number }>()
const emit = defineEmits<{
  'zoom-in': []
  'zoom-out': []
  /** 选中某个预设比例（含 100%） */
  'set-scale': [value: number]
  /** 主页钮：直接回到 100% */
  'reset-scale': []
  fit: []
  relayout: []
  shuffle: []
}>()

/** 预设比例：覆盖常用档位，不列 25%/300% 这类边缘值（滚轮 / +− 仍可到达） */
const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2]

const zoomOpen = ref(false)
const zoomRoot = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLButtonElement | null>(null)

const percent = (s: number) => Math.round(s * 100)
/** 当前比例是否正好落在某个预设上（浮点容差，避免 0.9999 判不中） */
const isActive = (s: number) => Math.abs(props.scale - s) < 0.005

function close(focusTrigger = false) {
  zoomOpen.value = false
  if (focusTrigger) triggerEl.value?.focus()
}

function pick(s: number) {
  // 菜单项点击后整体卸载，焦点交回触发钮，键盘用户不会掉回文档开头
  close(true)
  emit('set-scale', s)
}

function onDocPointerDown(e: PointerEvent) {
  const t = e.target as HTMLElement | null
  if (zoomOpen.value && t && !zoomRoot.value?.contains(t)) close()
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && zoomOpen.value) {
    e.stopPropagation()
    close(true)
  }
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
  <div class="controls view-controls">
    <button type="button" :title="$t('controls.zoomOut')" :aria-label="$t('controls.zoomOut')" @click="$emit('zoom-out')"><FontAwesomeIcon :icon="ICONS.ZOOM_OUT" /></button>
    <div ref="zoomRoot" class="zoom-picker">
      <button
        ref="triggerEl"
        type="button"
        class="scale-btn"
        :title="$t('controls.zoomLevel')"
        :aria-label="`${$t('controls.zoomLevel')} ${percent(scale)}%`"
        :aria-expanded="zoomOpen"
        aria-haspopup="menu"
        @click="zoomOpen = !zoomOpen"
      >
        {{ percent(scale) }}%
      </button>
      <div v-if="zoomOpen" class="zoom-menu" role="menu" :aria-label="$t('controls.zoomLevel')">
        <button
          v-for="s in ZOOM_PRESETS"
          :key="s"
          type="button"
          class="zoom-item"
          :class="{ active: isActive(s) }"
          role="menuitemradio"
          :aria-checked="isActive(s)"
          @click="pick(s)"
        >
          <span class="zoom-item-label">{{ percent(s) }}%</span>
          <span class="zoom-item-check" aria-hidden="true">{{ isActive(s) ? '✓' : '' }}</span>
        </button>
      </div>
    </div>
    <button type="button" :title="$t('controls.zoomIn')" :aria-label="$t('controls.zoomIn')" @click="$emit('zoom-in')"><FontAwesomeIcon :icon="ICONS.ZOOM_IN" /></button>
    <button
      type="button"
      :title="$t('controls.zoomHome')"
      :aria-label="$t('controls.zoomHome')"
      @click="$emit('reset-scale')"
    >
      <FontAwesomeIcon :icon="ICONS.RESET" />
    </button>
    <span class="vc-sep" aria-hidden="true"></span>
    <button type="button" :title="$t('controls.fitContent')" :aria-label="$t('controls.fitContent')" @click="$emit('fit')"><FontAwesomeIcon :icon="ICONS.FIT" /></button>
    <button type="button" :title="$t('controls.relayout')" :aria-label="$t('controls.relayout')" @click="$emit('relayout')"><FontAwesomeIcon :icon="ICONS.RELAYOUT" /></button>
    <button type="button" :title="$t('controls.shuffle')" :aria-label="$t('controls.shuffle')" @click="$emit('shuffle')"><FontAwesomeIcon :icon="ICONS.SHUFFLE" /></button>
  </div>
</template>
