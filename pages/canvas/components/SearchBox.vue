<script setup lang="ts">
/**
 * 搜索书签（I 域）：顶部中央悬浮框。
 * 输入即实时定位首个匹配（I3）；↑/↓ 循环切换匹配项；Enter 确认关闭；
 * Esc / 取消恢复打开前的视口快照。匹配计算与视口移动由父级（CanvasStage）经 props/emit 完成。
 */
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ICONS } from '../../../src/lib/icons'

const props = defineProps<{ active: number; total: number }>()
const emit = defineEmits<{
  /** query 变化（父级实时重算 matches） */
  query: [q: string]
  /** 选择第 index 个匹配（含初始定位与 ↑/↓） */
  select: [index: number]
  /** Enter：确认并关闭 */
  confirm: []
  /** Esc / 取消：父级恢复视口快照后关闭 */
  cancel: []
}>()

const { t } = useI18n()
const input = ref<HTMLInputElement | null>(null)
/** 是否已有输入：静息态不显示「无匹配」「清除」，否则搜索框自带噪声 */
const hasQuery = ref(false)

defineExpose({
  focus: () => input.value?.focus(),
  /** 结束搜索时清空输入框（非受控；程序化赋值不触发 input 事件） */
  clear: () => {
    if (input.value) input.value.value = ''
    hasQuery.value = false
  },
})

function onInput(e: Event) {
  const value = (e.target as HTMLInputElement).value
  hasQuery.value = value.length > 0
  emit('query', value)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    e.preventDefault()
    emit('confirm')
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('cancel')
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    emit('select', (props.active + 1) % Math.max(props.total, 1))
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    emit('select', (props.active - 1 + props.total) % Math.max(props.total, 1))
  }
}
</script>

<template>
  <div class="fb-search" role="search">
    <span class="icon"><FontAwesomeIcon :icon="ICONS.SEARCH" /></span>
    <input
      ref="input"
      class="input"
      type="text"
      :placeholder="$t('search.placeholder')"
      :aria-label="t('search.open')"
      @input="onInput"
      @keydown="onKeydown"
    />
    <span v-if="hasQuery && total > 0" class="counter">{{ $t('search.counter', { active: active + 1, total }) }}</span>
    <span v-else-if="hasQuery" class="counter muted">{{ $t('search.noResult') }}</span>
    <button
      v-if="hasQuery"
      type="button"
      class="btn"
      :title="t('search.close')"
      :aria-label="t('search.close')"
      @click="emit('cancel')"
    >
      <FontAwesomeIcon :icon="ICONS.CANCEL" />
    </button>
  </div>
</template>
