<script setup lang="ts">
/**
 * 去重全屏覆盖视图（K 域，交互对齐回收站）。
 * 进入不自动扫描：页内点击「开始检测」触发全树扫描（K4）；
 * 结果按重复组卡片列出，每组保留项（keepId）不可勾选、其余默认勾选（K6）；
 * 快捷操作：全局工具条（重置勾选/清空勾选/删除选中）+ 组内「保留此项」。
 * 删除复用 dedupe store -> bookmarks.deleteBookmark（乐观更新 + 回收站 capture + 失败回滚，K5）。
 */
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useDedupeStore } from '../../../src/stores/dedupe'
import { ICONS } from '../../../src/lib/icons'

const dedupe = useDedupeStore()

const emit = defineEmits<{ close: [] }>()

const hasSelection = computed(() => dedupe.selectedCount > 0)

/** Esc 退出视图（与回收站一致） */
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

function close() {
  emit('close')
}
</script>

<template>
  <div class="trash-overlay">
    <!-- 头部：返回 / 标题 / 保留策略 / 计数 -->
    <header class="trash-head">
      <button type="button" class="trash-back" :title="$t('trash.back')" :aria-label="$t('trash.back')" @click="close">
        <FontAwesomeIcon :icon="ICONS.SIDEBAR_HIDE" />
      </button>
      <div class="trash-title">
        <FontAwesomeIcon :icon="ICONS.CLONE" class="trash-title-icon" />
        <span>{{ $t('dedupe.title') }}</span>
        <span v-if="dedupe.scanned" class="trash-count">{{ $t('dedupe.duplicateTotal', { count: dedupe.duplicateCount }) }}</span>
      </div>

      <div class="trash-ttl">
        <span class="trash-ttl-label">{{ $t('dedupe.strategyLabel') }}</span>
        <div class="trash-ttl-buttons">
          <button
            type="button"
            class="ttl-btn"
            :class="{ active: dedupe.strategy === 'first' }"
            @click="dedupe.setStrategy('first')"
          >
            {{ $t('dedupe.keepFirst') }}
          </button>
          <button
            type="button"
            class="ttl-btn"
            :class="{ active: dedupe.strategy === 'latest' }"
            @click="dedupe.setStrategy('latest')"
          >
            {{ $t('dedupe.keepLatest') }}
          </button>
        </div>
      </div>

      <span v-if="dedupe.deletedCount > 0" class="dedupe-deleted">
        {{ $t('dedupe.deleted', { count: dedupe.deletedCount }) }}
      </span>
    </header>

    <!-- 主体 -->
    <div class="trash-body">
      <!-- 未扫描：引导态 -->
      <div v-if="!dedupe.scanned" class="trash-empty">
        <FontAwesomeIcon :icon="ICONS.CLONE" class="trash-empty-icon" />
        <p>{{ $t('dedupe.initialHint') }}</p>
        <button type="button" class="dedupe-scan-btn" :disabled="dedupe.scanning" @click="dedupe.scan()">
          <FontAwesomeIcon :icon="ICONS.SEARCH" :spin="dedupe.scanning" />
          {{ dedupe.scanning ? $t('dedupe.scanning') : $t('dedupe.startScan') }}
        </button>
      </div>

      <!-- 已扫描但无重复 -->
      <div v-else-if="!dedupe.groups.length" class="trash-empty">
        <FontAwesomeIcon :icon="ICONS.UNIQUE" class="trash-empty-icon" />
        <p>{{ $t('dedupe.noDup') }}</p>
        <p class="trash-empty-hint">{{ $t('dedupe.noDupHint') }}</p>
        <button type="button" class="dedupe-scan-btn" @click="dedupe.scan()">
          <FontAwesomeIcon :icon="ICONS.SEARCH" />
          {{ $t('dedupe.rescan') }}
        </button>
      </div>

      <!-- 重复组列表 -->
      <ul v-else class="dedupe-groups">
        <li v-for="g in dedupe.groups" :key="g.key" class="dedupe-group">
          <div class="dedupe-group-head">
            <span class="dedupe-group-url" :title="g.url">{{ g.url }}</span>
            <span class="dedupe-group-count">{{ $t('dedupe.groupCount', { count: g.members.length }) }}</span>
          </div>
          <ul class="dedupe-member-list">
            <li
              v-for="m in g.members"
              :key="m.id"
              class="dedupe-member"
              :class="{ kept: m.id === g.keepId, checked: dedupe.selected.has(m.id) }"
            >
              <label v-if="m.id !== g.keepId" class="dedupe-check">
                <input type="checkbox" :checked="dedupe.selected.has(m.id)" @change="dedupe.toggle(m.id)" />
              </label>
              <span v-else class="dedupe-keep-badge">{{ $t('dedupe.keep') }}</span>

              <div class="dedupe-member-main">
                <div class="dedupe-member-title">{{ m.title || $t('common.untitled') }}</div>
                <div class="dedupe-member-meta">
                  <span v-if="m.path">{{ $t('dedupe.locatedAt', { path: m.path }) }}</span>
                  <span v-else>{{ $t('dedupe.locatedRoot') }}</span>
                </div>
              </div>

              <button
                v-if="m.id !== g.keepId"
                type="button"
                class="dedupe-keep-this"
                :title="$t('dedupe.keepThis')"
                :aria-label="$t('dedupe.keepThis')"
                @click="dedupe.setKeep(g.key, m.id)"
              >
                <FontAwesomeIcon :icon="ICONS.KEEP" />
              </button>
            </li>
          </ul>
        </li>
      </ul>
    </div>

    <!-- 底部工具条 -->
    <footer v-if="dedupe.groups.length" class="trash-foot">
      <button type="button" class="foot-select" :disabled="!dedupe.groups.length" @click="dedupe.selectAll()">
        {{ $t('dedupe.resetSel') }}
      </button>
      <button type="button" class="foot-select" :disabled="!hasSelection" @click="dedupe.clearSelection()">
        {{ $t('dedupe.clearSel') }}
      </button>
      <span class="foot-selected">{{ $t('dedupe.selected', { count: dedupe.selectedCount }) }}</span>
      <div class="foot-spacer" />
      <button type="button" class="foot-btn purge" :disabled="!hasSelection" @click="dedupe.deleteSelected()">
        {{ $t('dedupe.deleteSel', { count: dedupe.selectedCount }) }}
      </button>
    </footer>
  </div>
</template>
