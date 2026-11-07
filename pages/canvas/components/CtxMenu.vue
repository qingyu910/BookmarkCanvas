<script setup lang="ts">
/**
 * 全局自定义右键菜单（N 域，方案 D：对象预览头 + 分区）。
 * 数据源 useCtxMenuStore；挂接点（书签行/表格/画布/侧边栏节点）在
 * contextmenu 事件里组装 payload 后 store.open。
 * 关闭时机：选择菜单项 / Esc / 容器外 pointerdown / 容器外 wheel / 失焦 / resize。
 * 子菜单（如「移动到目录…」）：hover 宿主项在侧边展开，右侧溢出自动翻左。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useCtxMenuStore, type CtxMenuItem } from '../../../src/stores/ctxMenu'
import { ICONS } from '../../../src/lib/icons'

const store = useCtxMenuStore()

const el = ref<HTMLElement | null>(null)
/** clamp 后的定位（打开/重开后测量校正） */
const pos = ref({ x: 0, y: 0 })

// ---- 子菜单状态（watcher 会引用，必须先声明；ref 无提升）----
const submenuFor = ref<string | null>(null)
const submenuPos = ref({ x: 0, y: 0 })
const submenuEl = ref<HTMLElement | null>(null)
const submenuItems = ref<CtxMenuItem[]>([])
const focusIndex = ref(-1)
const subFocusIndex = ref(-1)

watch(
  () => [store.visible, store.x, store.y] as const,
  ([on]) => {
    if (!on) return
    pos.value = { x: store.x, y: store.y }
    submenuFor.value = null
    nextTick(adjustPos)
  },
)

function adjustPos() {
  const m = el.value
  if (!m) return
  const w = m.offsetWidth
  const h = m.offsetHeight
  let x = store.x
  let y = store.y
  if (x + w > window.innerWidth - 8) x = Math.max(8, window.innerWidth - w - 8)
  if (y + h > window.innerHeight - 8) y = Math.max(8, window.innerHeight - h - 8)
  pos.value = { x, y }
}

// ---- 子菜单（hover 展开）----

function onItemEnter(item: CtxMenuItem, e: MouseEvent) {
  if (!item.children?.length) {
    submenuFor.value = null
    return
  }
  const host = el.value
  const btn = e.currentTarget as HTMLElement
  if (!host) return
  const hostRect = host.getBoundingClientRect()
  const btnRect = btn.getBoundingClientRect()
  submenuItems.value = item.children
  submenuFor.value = item.id
  // 贴宿主项右侧、顶对齐（微收 6px 形成层叠感）；溢出时 nextTick 翻转
  submenuPos.value = { x: hostRect.width - 6, y: btnRect.top - hostRect.top - 6 }
  nextTick(() => {
    const sm = submenuEl.value
    if (!sm) return
    if (pos.value.x + submenuPos.value.x + sm.offsetWidth > window.innerWidth - 8) {
      submenuPos.value = { x: -(sm.offsetWidth + 4), y: submenuPos.value.y }
    }
    const smH = sm.offsetHeight
    const absTop = pos.value.y + submenuPos.value.y
    if (absTop + smH > window.innerHeight - 8) {
      submenuPos.value = { x: submenuPos.value.x, y: Math.max(6, submenuPos.value.y - (absTop + smH - (window.innerHeight - 8))) }
    }
  })
}

function onItemRun(item: CtxMenuItem) {
  if (item.disabled) return
  if (item.children?.length) return
  store.close()
  item.run?.()
}

function onSubItemRun(item: CtxMenuItem) {
  if (item.disabled) return
  store.close()
  item.run?.()
}

/** 子菜单内键盘上下选择 */
function onSubKey(e: KeyboardEvent) {
  if (!submenuItems.value.length) return
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  const buttons = submenuEl.value?.querySelectorAll<HTMLElement>('.ctx-item')
  if (!buttons?.length) return
  const cur = Math.max(0, subFocusIndex.value)
  const step = e.key === 'ArrowDown' ? 1 : -1
  subFocusIndex.value = (cur + step + buttons.length) % buttons.length
  buttons[subFocusIndex.value]?.focus()
}

// ---- 全局关闭监听（open 期间挂载）----
function onWinPointerDown(e: PointerEvent) {
  const target = e.target as HTMLElement | null
  if (target?.closest?.('.ctx-menu')) return
  store.close()
}

// ---- 键盘导航（无障碍）：↑↓ 循环焦点、Enter/Space 执行、→ 展开子菜单、← 收起 ----
/** 当前可交互（未禁用）项的下标列表 */
function enabledIndexes(items: CtxMenuItem[]): number[] {
  return items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0)
}

function focusEntry(index: number) {
  const btn = el.value?.querySelectorAll<HTMLElement>(':scope > .ctx-group > .ctx-item')[index]
  btn?.focus()
}

watch(
  () => store.visible,
  (on) => {
    focusIndex.value = -1
    subFocusIndex.value = -1
    if (on) nextTick(() => focusEntry(enabledIndexes(flatItems.value)[0] ?? -1))
  },
)

/** 当前展开的子菜单项（用于 →/← 与焦点切换） */
function openSub(item: CtxMenuItem | undefined) {
  if (!item?.children?.length) return
  submenuItems.value = item.children
  submenuFor.value = item.id
  subFocusIndex.value = 0
  nextTick(() => {
    const sm = submenuEl.value
    sm?.querySelectorAll<HTMLElement>('.ctx-item')[0]?.focus()
  })
}

function onWinKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (submenuFor.value) {
      submenuFor.value = null
      subFocusIndex.value = -1
      focusEntry(focusIndex.value)
    } else {
      store.close()
    }
    e.preventDefault()
    return
  }
  if (!store.visible) return
  const enabled = enabledIndexes(flatItems.value)
  if (!enabled.length) return

  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    // 子菜单打开时方向键由子菜单自行处理
    if (submenuFor.value && (e.target as HTMLElement)?.closest('.ctx-submenu')) return
    e.preventDefault()
    const cur = focusIndex.value < 0 ? -1 : enabled.indexOf(focusIndex.value)
    const step = e.key === 'ArrowDown' ? 1 : -1
    focusIndex.value = enabled[(cur + step + enabled.length) % enabled.length]
    focusEntry(focusIndex.value)
    return
  }
  if ((e.key === 'Enter' || e.key === ' ') && focusIndex.value >= 0) {
    e.preventDefault()
    const item = flatItems.value[focusIndex.value]
    if (item?.children?.length) openSub(item)
    else if (item) onItemRun(item)
    return
  }
  if (e.key === 'ArrowRight' && focusIndex.value >= 0) {
    e.preventDefault()
    openSub(flatItems.value[focusIndex.value])
  }
}

/** 扁平化后的全部菜单项（键盘遍历顺序 = 视觉顺序） */
const flatItems = computed<CtxMenuItem[]>(() => store.groups.flatMap((g) => g.items))

function onWheel(e: WheelEvent) {
  const target = e.target as HTMLElement | null
  if (target?.closest?.('.ctx-menu')) return
  store.close()
}

watch(
  () => store.visible,
  (on) => {
    if (on) {
      window.addEventListener('pointerdown', onWinPointerDown, true)
      window.addEventListener('keydown', onWinKey, true)
      window.addEventListener('wheel', onWheel, { passive: true })
      window.addEventListener('blur', onBlur)
      window.addEventListener('resize', onBlur)
    } else {
      window.removeEventListener('pointerdown', onWinPointerDown, true)
      window.removeEventListener('keydown', onWinKey, true)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('resize', onBlur)
      submenuFor.value = null
    }
  },
)

function onBlur() {
  store.close()
}

// ---- suppressNext 一次性语义兜底 ----
// 置位方（右键拖拽平移结束）期望「吞掉紧随的第一个 contextmenu」；正常路径由
// CanvasStage 根 handler 消费重置，但存在事件未经过根 handler 的路径（如指针
// 跨界释放到侧边栏上方）。此处冒泡到 window 时兜底清标志（open 路径已在中间
// 层 stopPropagation，不会误清）。
function onWinContextMenuReset() {
  if (store.suppressNext) store.suppressNext = false
}
onMounted(() => window.addEventListener('contextmenu', onWinContextMenuReset))
onBeforeUnmount(() => window.removeEventListener('contextmenu', onWinContextMenuReset))

/** 预览头图标：书签 / 目录 / 画布 */
function headerIcon(kind: string) {
  if (kind === 'dir') return ICONS.FOLDER
  if (kind === 'canvas') return ICONS.RELAYOUT
  return ICONS.BOOKMARK
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.visible"
      ref="el"
      class="ctx-menu"
      :style="{ left: `${pos.x}px`, top: `${pos.y}px` }"
      role="menu"
      @mouseleave="submenuFor = null"
      @contextmenu.prevent
    >
      <!-- 对象预览头（方案 D）：标题 + 副标题 + 连通状态点 -->
      <div v-if="store.header" class="ctx-head">
        <span class="ctx-head-icon"><FontAwesomeIcon :icon="headerIcon(store.header.kind)" /></span>
        <span class="ctx-head-meta">
          <span class="ctx-head-title">{{ store.header.title }}</span>
          <span v-if="store.header.subtitle" class="ctx-head-sub">{{ store.header.subtitle }}</span>
        </span>
        <span
          v-if="store.header.status"
          class="ctx-head-status"
          :data-status="store.header.status"
          :title="store.header.status === 'reachable' ? $t('conn.reachable') : store.header.status === 'unreachable' ? $t('conn.unreachable') : store.header.status === 'uncertain' ? $t('conn.uncertain') : store.header.status === 'checking' ? $t('conn.checking') : $t('conn.pending')"
        />
      </div>

      <!-- 分区项列表 -->
      <template v-for="(group, gi) in store.groups" :key="gi">
        <div class="ctx-group" :class="{ 'ctx-danger-zone': group.danger }">
          <div v-if="group.label" class="ctx-group-label">{{ group.label }}</div>
          <button
            v-for="item in group.items"
            :key="item.id"
            type="button"
            class="ctx-item"
            :class="{ danger: item.danger, disabled: item.disabled, submenu: item.children?.length }"
            :disabled="item.disabled"
            role="menuitem"
            @mouseenter="onItemEnter(item, $event)"
            @click="onItemRun(item)"
            @keydown="onWinKey"
          >
            <span class="ctx-item-icon"><FontAwesomeIcon v-if="item.icon" :icon="item.icon" /></span>
            <span class="ctx-item-label">{{ item.label }}</span>
            <FontAwesomeIcon v-if="item.children?.length" :icon="ICONS.CHEVRON_RIGHT" class="ctx-sub-arrow" />
          </button>
        </div>
      </template>

      <!-- 子菜单（宿主项 hover 展开） -->
      <div
        v-if="submenuFor"
        ref="submenuEl"
        class="ctx-submenu"
        :style="{ left: `${submenuPos.x}px`, top: `${submenuPos.y}px` }"
        role="menu"
      >
        <button
          v-for="sub in submenuItems"
          :key="sub.id"
          type="button"
          class="ctx-item"
          :class="{ disabled: sub.disabled }"
          :disabled="sub.disabled"
          role="menuitem"
          @click="onSubItemRun(sub)"
          @keydown="onSubKey"
        >
          <span class="ctx-item-label">{{ sub.label }}</span>
          <span v-if="sub.subtitle" class="ctx-item-sub">{{ sub.subtitle }}</span>
        </button>
      </div>
    </div>
  </Teleport>
</template>
