<script setup lang="ts">
/**
 * Toast 提示（G1/G2）。
 */
import { useToastStore } from '../../../src/stores/toast'

const toast = useToastStore()
</script>

<template>
  <div class="toasts">
    <div v-for="t in toast.items" :key="t.id" class="toast" :data-kind="t.kind">
      {{ t.text }}
    </div>
  </div>
</template>
