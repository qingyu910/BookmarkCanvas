<script setup lang="ts">
/**
 * 站点标识（P1-1）：20px 字母块。
 * 行首有身份，表格才有「列」的感觉；颜色由 host 哈希决定，同一站点恒定同色，
 * 不请求网络（favicon 作为后续增强，当前不引入远程依赖）。
 */
import { computed } from 'vue'
import { hostOf } from '../../../src/lib/url'

const props = defineProps<{
  url: string
  title?: string
}>()

const host = computed(() => hostOf(props.url))
/** 首字：优先标题首字母（中文取首字），退化到 host 首字符 */
const letter = computed(() => {
  const src = (props.title || '').trim() || host.value || '?'
  return Array.from(src)[0]?.toUpperCase() ?? '?'
})
/** host -> 稳定色相：同一站点始终同色，跨主题只改明度 */
const hue = computed(() => {
  let h = 0
  for (const ch of host.value) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
})
</script>

<template>
  <span class="site-avatar" :style="{ '--h': hue }" aria-hidden="true">{{ letter }}</span>
</template>
