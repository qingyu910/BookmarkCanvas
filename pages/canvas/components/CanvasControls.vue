<script setup lang="ts">
/**
 * 右下角控件（A5）：放大 / 缩小 / 复位 / 适应内容 / 主题切换 / 重新布局 / 随机打乱 / 删除确认开关。
 */
import { ICONS } from '../../../src/lib/icons'

defineProps<{ scale: number; theme: 'light' | 'dark'; skipDeleteConfirm: boolean }>()
defineEmits<{
  'zoom-in': []
  'zoom-out': []
  reset: []
  fit: []
  'toggle-theme': []
  relayout: []
  shuffle: []
  'toggle-delete-confirm': []
}>()
</script>

<template>
  <div class="controls">
    <button type="button" title="放大" @click="$emit('zoom-in')"><FontAwesomeIcon :icon="ICONS.ZOOM_IN" /></button>
    <span class="scale">{{ Math.round(scale * 100) }}%</span>
    <button type="button" title="缩小" @click="$emit('zoom-out')"><FontAwesomeIcon :icon="ICONS.ZOOM_OUT" /></button>
    <button type="button" title="复位" @click="$emit('reset')"><FontAwesomeIcon :icon="ICONS.RESET" /></button>
    <button type="button" title="适应内容" @click="$emit('fit')"><FontAwesomeIcon :icon="ICONS.FIT" /></button>
    <button type="button" title="重新布局（竖向铺满）" @click="$emit('relayout')"><FontAwesomeIcon :icon="ICONS.RELAYOUT" /></button>
    <button type="button" title="随机打乱" @click="$emit('shuffle')"><FontAwesomeIcon :icon="ICONS.SHUFFLE" /></button>
    <button
      type="button"
      :title="skipDeleteConfirm ? '删除确认：已关闭（点击开启）' : '删除确认：已开启（点击关闭）'"
      @click="$emit('toggle-delete-confirm')"
    >
      <FontAwesomeIcon :icon="skipDeleteConfirm ? ICONS.CONFIRM_OFF : ICONS.CONFIRM_ON" />
    </button>
    <button type="button" :title="theme === 'dark' ? '切换日间模式' : '切换夜间模式'" @click="$emit('toggle-theme')">
      <FontAwesomeIcon :icon="theme === 'dark' ? ICONS.THEME_LIGHT : ICONS.THEME_DARK" />
    </button>
  </div>
</template>
