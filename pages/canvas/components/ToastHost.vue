<script setup lang="ts">
/**
 * Toast 提示（G1/G2）。
 * role=status + aria-live=polite：读屏用户可听到新增提示；error 用 assertive 立即播报。
 */
import { useToastStore } from '../../../src/stores/toast'

const toast = useToastStore()
</script>

<template>
  <div class="toasts" role="status" aria-live="polite" aria-atomic="false">
    <div v-for="t in toast.items" :key="t.id" class="toast" :data-kind="t.kind" role="alert">
      {{ t.text }}
    </div>
  </div>
</template>
