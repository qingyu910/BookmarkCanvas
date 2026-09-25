<script setup lang="ts">
/**
 * 右下角视图控件（A5 拆分）：放大 / 缩小 / 比例 / 复位 / 适应内容 / 重新布局 / 随机打乱。
 * 视觉复用 .controls 骨架，定位改到画布右下角；功能动作仍由 CanvasStage 提供。
 */
import { ICONS } from '../../../src/lib/icons'

defineProps<{ scale: number }>()
defineEmits<{
  'zoom-in': []
  'zoom-out': []
  reset: []
  fit: []
  relayout: []
  shuffle: []
}>()
</script>

<template>
  <div class="controls view-controls">
    <button type="button" :title="$t('controls.zoomIn')" :aria-label="$t('controls.zoomIn')" @click="$emit('zoom-in')"><FontAwesomeIcon :icon="ICONS.ZOOM_IN" /></button>
    <span class="scale">{{ Math.round(scale * 100) }}%</span>
    <button type="button" :title="$t('controls.zoomOut')" :aria-label="$t('controls.zoomOut')" @click="$emit('zoom-out')"><FontAwesomeIcon :icon="ICONS.ZOOM_OUT" /></button>
    <button type="button" :title="$t('controls.reset')" :aria-label="$t('controls.reset')" @click="$emit('reset')"><FontAwesomeIcon :icon="ICONS.RESET" /></button>
    <button type="button" :title="$t('controls.fitContent')" :aria-label="$t('controls.fitContent')" @click="$emit('fit')"><FontAwesomeIcon :icon="ICONS.FIT" /></button>
    <button type="button" :title="$t('controls.relayout')" :aria-label="$t('controls.relayout')" @click="$emit('relayout')"><FontAwesomeIcon :icon="ICONS.RELAYOUT" /></button>
    <button type="button" :title="$t('controls.shuffle')" :aria-label="$t('controls.shuffle')" @click="$emit('shuffle')"><FontAwesomeIcon :icon="ICONS.SHUFFLE" /></button>
  </div>
</template>
