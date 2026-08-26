# BookmarkCanvas 图标统一单色化 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 把约 16 处文字/彩色 emoji 图标统一为单色 Unicode 文本符号，收敛到集中常量表 `src/lib/icons.ts`。

**架构：** 新建 `src/lib/icons.ts` 导出 `ICONS` 常量表（唯一图标源），4 个画布组件把模板与脚本里的字面量替换为常量引用。纯字面量替换，无逻辑变更、无样式变更、无新增资源。

**技术栈：** Vue 3 SFC（`<script setup>`）、TypeScript、vitest。

**执行约束（重要）：**
1. **本项目不是 git 仓库**——计划中的 commit 步骤一律跳过，每任务以「重读核对」收尾。
2. **用户全局偏好：不主动执行 build/编译/运行类命令。** 计划里的 `vitest` 命令是 TDD 所需；执行代理运行前必须先说明理由并征得用户同意，或由用户自行运行。拿不到运行许可时，以重读代码替代验证，并在汇报中标注「未验证」。
3. 规格依据：`docs/superpowers/specs/2026-08-25-icon-glyphs-design.md`（逐槽位选字表在第 3 节）。
4. ⚠ VS15（U+FE0E）是不可见字符。实现中一律用可见转义 `'\uFE0E'` 书写（`'⚡\uFE0E'`），禁止直接粘贴不可见字符。

---

## 文件结构

| 文件 | 动作 | 职责 |
|---|---|---|
| `src/lib/icons.ts` | 创建 | 唯一图标源：`ICONS` 常量表，含语义命名与 VS15 注释 |
| `tests/unit/icons.test.ts` | 创建 | 守护测试：VS15 不丢失、常量非空 |
| `pages/canvas/components/CanvasControls.vue` | 修改 | 右下角 8 个控件按钮换用常量 |
| `pages/canvas/components/DirectoryTable.vue` | 修改 | 表头 3 个按钮（批量检测/重命名/删除目录）换用常量 |
| `pages/canvas/components/BookmarkRow.vue` | 修改 | 连通性状态图标映射 + 编辑/保存/取消/删除按钮换用常量 |
| `pages/canvas/components/SubdirRow.vue` | 修改 | 文件夹图标换用常量 |

不改：`src/popup/`（无图标）、所有 `.css`（已确认无 `content:` 图标）、`styles.css` 的 `.spin` 动画（继续作用于 ⟳）。

---

### 任务 1：常量表与守护测试（TDD）

**文件：**
- 创建：`tests/unit/icons.test.ts`
- 创建：`src/lib/icons.ts`

- [ ] **步骤 1：编写失败的测试**

创建 `tests/unit/icons.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { ICONS } from '../../src/lib/icons'

describe('ICONS 常量表', () => {
  it('含 VS15 的两个常量以 \\uFE0E 结尾（防不可见字符丢失）', () => {
    expect(ICONS.CHECK_ALL.endsWith('\uFE0E')).toBe(true)
    expect(ICONS.THEME_LIGHT.endsWith('\uFE0E')).toBe(true)
  })

  it('所有常量值为非空字符串', () => {
    for (const [name, value] of Object.entries(ICONS)) {
      expect(typeof value, name).toBe('string')
      expect(value.length, name).toBeGreaterThan(0)
    }
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`npx vitest run tests/unit/icons.test.ts`（需用户同意，见执行约束 2）
预期：FAIL，报 `Cannot find module '../../src/lib/icons'`

- [ ] **步骤 3：创建 icons.ts**

创建 `src/lib/icons.ts`（注意 `CHECK_ALL` / `THEME_LIGHT` 用可见转义书写 VS15）：

```ts
/**
 * 图标常量：统一单色 Unicode 文本符号，颜色继承 currentColor，随主题自动适配。
 * 注意：CHECK_ALL / THEME_LIGHT 结尾的 U+FE0E 是不可见的 VS15 强制单色字符
 * （此处用可见转义书写），手动编辑时勿删。
 */
export const ICONS = {
  ZOOM_IN: '＋',
  ZOOM_OUT: '－',
  RESET: '⌂',
  FIT: '◱',
  RELAYOUT: '⊞',
  SHUFFLE: '⤨',
  CONFIRM_ON: '⊙', // 删除确认：开（需确认）
  CONFIRM_OFF: '⊘', // 删除确认：关（直接删）
  THEME_LIGHT: '☀\uFE0E', // ☀ + VS15
  THEME_DARK: '☾',
  CHECK_ALL: '⚡\uFE0E', // ⚡ + VS15
  EDIT: '✎',
  DELETE: '✕',
  FOLDER: '🗀',
  STATUS_PENDING: '◌',
  STATUS_CHECKING: '⟳',
  STATUS_REACHABLE: '●',
  STATUS_UNREACHABLE: '✕',
  STATUS_REDIRECT: '↪',
  STATUS_REMAP: '⇄',
  SAVE: '✓',
  CANCEL: '✕',
} as const
```

- [ ] **步骤 4：运行测试验证通过**

运行：`npx vitest run tests/unit/icons.test.ts`
预期：2 个用例全部 PASS

- [ ] **步骤 5：重读核对（代替 commit）**

重读 `src/lib/icons.ts`，对照规格第 3 节逐行核对 22 个常量的值与语义名一致；确认 `CHECK_ALL`、`THEME_LIGHT` 使用 `\uFE0E` 转义书写。

---

### 任务 2：CanvasControls.vue 替换

**文件：**
- 修改：`pages/canvas/components/CanvasControls.vue`

- [ ] **步骤 1：添加导入**

在 `<script setup lang="ts">` 块的注释之后、`defineProps` 之前插入：

```
旧（定位用）：
defineProps<{ scale: number; theme: 'light' | 'dark'; skipDeleteConfirm: boolean }>()

新：
import { ICONS } from '../../../src/lib/icons'

defineProps<{ scale: number; theme: 'light' | 'dark'; skipDeleteConfirm: boolean }>()
```

- [ ] **步骤 2：替换 6 个单字符按钮**

逐一替换（每处一行，`旧 → 新`）：

```
旧：<button type="button" title="放大" @click="$emit('zoom-in')">＋</button>
新：<button type="button" title="放大" @click="$emit('zoom-in')">{{ ICONS.ZOOM_IN }}</button>

旧：<button type="button" title="缩小" @click="$emit('zoom-out')">－</button>
新：<button type="button" title="缩小" @click="$emit('zoom-out')">{{ ICONS.ZOOM_OUT }}</button>

旧：<button type="button" title="复位" @click="$emit('reset')">⌂</button>
新：<button type="button" title="复位" @click="$emit('reset')">{{ ICONS.RESET }}</button>

旧：<button type="button" title="适应内容" @click="$emit('fit')">⛶</button>
新：<button type="button" title="适应内容" @click="$emit('fit')">{{ ICONS.FIT }}</button>

旧：<button type="button" title="重新布局（竖向铺满）" @click="$emit('relayout')">▦</button>
新：<button type="button" title="重新布局（竖向铺满）" @click="$emit('relayout')">{{ ICONS.RELAYOUT }}</button>

旧：<button type="button" title="随机打乱" @click="$emit('shuffle')">🎲</button>
新：<button type="button" title="随机打乱" @click="$emit('shuffle')">{{ ICONS.SHUFFLE }}</button>
```

- [ ] **步骤 3：替换两个状态切换按钮**

```
旧：      {{ skipDeleteConfirm ? '🔕' : '🔔' }}
新：      {{ skipDeleteConfirm ? ICONS.CONFIRM_OFF : ICONS.CONFIRM_ON }}

旧：      {{ theme === 'dark' ? '☀' : '☾' }}
新：      {{ theme === 'dark' ? ICONS.THEME_LIGHT : ICONS.THEME_DARK }}
```

语义核对：`skipDeleteConfirm === true`（免确认）显示 ⊘（CONFIRM_OFF）；`theme === 'dark'` 时显示 ☀（含 VS15，点击切回日间），与规格第 6 节一致。

- [ ] **步骤 4：重读核对**

重读整个文件：确认图标字符仅剩 `{{ ICONS.* }}` 插值，无残留字面量；所有 `title` 属性与 `@click` 未动；`ICONS` 的 10 个引用名（ZOOM_IN、ZOOM_OUT、RESET、FIT、RELAYOUT、SHUFFLE、CONFIRM_OFF、CONFIRM_ON、THEME_LIGHT、THEME_DARK）均在任务 1 的常量表中存在。

---

### 任务 3：DirectoryTable.vue 替换

**文件：**
- 修改：`pages/canvas/components/DirectoryTable.vue`

- [ ] **步骤 1：添加导入**

```
旧：
import { TABLE_WIDTH, type Point } from '../../../src/lib/layout'
import type { DropTarget } from '../composables/useDragAndDrop'

新：
import { TABLE_WIDTH, type Point } from '../../../src/lib/layout'
import { ICONS } from '../../../src/lib/icons'
import type { DropTarget } from '../composables/useDragAndDrop'
```

- [ ] **步骤 2：替换表头 3 个按钮**

```
旧：<span :class="{ spin: batchChecking }">{{ batchChecking ? '⟳' : '⚡' }}</span>
新：<span :class="{ spin: batchChecking }">{{ batchChecking ? ICONS.STATUS_CHECKING : ICONS.CHECK_ALL }}</span>

旧：<button v-if="!isRoot" type="button" title="重命名目录" class="hbtn" @click="startEditName">✏️</button>
新：<button v-if="!isRoot" type="button" title="重命名目录" class="hbtn" @click="startEditName">{{ ICONS.EDIT }}</button>

旧：<button v-if="!isRoot" type="button" title="删除目录" class="hbtn" @click="onRequestDelete">🗑</button>
新：<button v-if="!isRoot" type="button" title="删除目录" class="hbtn" @click="onRequestDelete">{{ ICONS.DELETE }}</button>
```

注意：`<span :class="{ spin: batchChecking }">` 原样保留——⟳ 的旋转动画依赖该 class。

- [ ] **步骤 3：重读核对**

确认 `ICONS` 已导入；三处替换的绑定（`:class`、`v-if`、`@click`）未动；文件内无 ✏️ 🗑 ⟳ ⚡ 字面量残留。

---

### 任务 4：BookmarkRow.vue 替换

**文件：**
- 修改：`pages/canvas/components/BookmarkRow.vue`

- [ ] **步骤 1：添加导入**

```
旧：
import { isDomainRemap, isRedirected, type ConnStatus } from '../../../src/lib/connectivity'
import { shouldSuppressClick } from '../../../src/lib/dragGuard'

新：
import { isDomainRemap, isRedirected, type ConnStatus } from '../../../src/lib/connectivity'
import { shouldSuppressClick } from '../../../src/lib/dragGuard'
import { ICONS } from '../../../src/lib/icons'
```

- [ ] **步骤 2：替换 statusIcon 映射**

```
旧：
const statusIcon = computed<Record<ConnStatus, string>>(() => ({
  pending: '?',
  checking: '⟳',
  reachable: '●',
  unreachable: '✕',
}))

新：
const statusIcon = computed<Record<ConnStatus, string>>(() => ({
  pending: ICONS.STATUS_PENDING,
  checking: ICONS.STATUS_CHECKING,
  reachable: ICONS.STATUS_REACHABLE,
  unreachable: ICONS.STATUS_UNREACHABLE,
}))
```

- [ ] **步骤 3：替换 checkIcon 映射**

```
旧：
const checkIcon = computed(() => {
  if (status.value === 'checking') return '⟳'
  if (status.value === 'reachable') {
    if (redirectInfo.value?.kind === 'remap') return '⇄'
    if (redirectInfo.value?.kind === 'redirect') return '↪'
    return '●'
  }
  return statusIcon.value[status.value]
})

新：
const checkIcon = computed(() => {
  if (status.value === 'checking') return ICONS.STATUS_CHECKING
  if (status.value === 'reachable') {
    if (redirectInfo.value?.kind === 'remap') return ICONS.STATUS_REMAP
    if (redirectInfo.value?.kind === 'redirect') return ICONS.STATUS_REDIRECT
    return ICONS.STATUS_REACHABLE
  }
  return statusIcon.value[status.value]
})
```

- [ ] **步骤 4：替换模板 4 个按钮**

```
旧：<button type="button" class="btn ok" title="保存" @pointerdown.stop @click.stop="saveEdit">✓</button>
新：<button type="button" class="btn ok" title="保存" @pointerdown.stop @click.stop="saveEdit">{{ ICONS.SAVE }}</button>

旧：<button type="button" class="btn del" title="取消" @pointerdown.stop @click.stop="cancelEdit">✕</button>
新：<button type="button" class="btn del" title="取消" @pointerdown.stop @click.stop="cancelEdit">{{ ICONS.CANCEL }}</button>

旧：
      <button type="button" class="btn edit" title="编辑标题/URL" @pointerdown.stop @click.stop="startEdit">
        ✏️
      </button>
新：
      <button type="button" class="btn edit" title="编辑标题/URL" @pointerdown.stop @click.stop="startEdit">
        {{ ICONS.EDIT }}
      </button>

旧：
      <button type="button" class="btn del" title="删除" @pointerdown="onDeleteClick" @click.stop @auxclick.stop>
        🗑
      </button>
新：
      <button type="button" class="btn del" title="删除" @pointerdown="onDeleteClick" @click.stop @auxclick.stop>
        {{ ICONS.DELETE }}
      </button>
```

注意：连通性按钮本体（`class="btn check"`）不含字面量图标（图标来自 `checkIcon` 计算属性），无需改动。

- [ ] **步骤 5：重读核对**

确认两个计算属性引用的 7 个常量名与任务 1 定义一致；4 个按钮的 `@pointerdown.stop`/`@click.stop`/`@auxclick.stop` 均未动；文件内无 ✏️ 🗑 ⟳ ● ✕ ✓ ? ↪ ⇄ 字面量残留（`?` 仅指图标用途，其他代码中的三元 `?` 不算）。

---

### 任务 5：SubdirRow.vue 替换

**文件：**
- 修改：`pages/canvas/components/SubdirRow.vue`

- [ ] **步骤 1：添加导入**

```
旧：
import { computed } from 'vue'

新：
import { computed } from 'vue'
import { ICONS } from '../../../src/lib/icons'
```

- [ ] **步骤 2：替换文件夹图标**

```
旧：<span class="icon">📁</span>
新：<span class="icon">{{ ICONS.FOLDER }}</span>
```

- [ ] **步骤 3：重读核对**

确认导入路径正确（`pages/canvas/components/` 上三级为项目根）；`@click` 与 `:title` 未动。

---

### 任务 6：全局验证与交付

**文件：** 无新增修改，纯验证。

- [ ] **步骤 1：残留扫描**

在 `pages/` 与 `src/popup/` 范围内搜索所有旧/新图标字符，预期**零命中**（所有图标已收敛进 `src/lib/icons.ts`）：

```
Grep pattern: ⌂|⛶|▦|🎲|🔔|🔕|☀|☾|⟳|⚡|✏|🗑|📁|◱|⊞|⤨|⊙|⊘|✎|◌|●|✓|↪|⇄|🗀
路径：pages/、src/popup/
```

注意 `＋` `－` `✕` 不纳入扫描（全角加减号与普通 ✕ 难以可靠区分于文本），用第 2 步的文件重读覆盖。

- [ ] **步骤 2：全量重读 5 个文件**

逐个重读 `icons.ts`、4 个组件，对照规格第 3 节核对每处槽位的最终字符；确认 `＋` `－` `✕` 也只出现在 `ICONS.*` 插值中。

- [ ] **步骤 3：测试回归（需用户同意）**

运行：`npm test`
预期：全部既有单测 + 新增 `icons.test.ts` 通过。

- [ ] **步骤 4：出具交付说明**

向用户汇报，包含：
1. 改动文件清单与各槽位最终图标
2. **未验证项**：视觉效果未在本机 Chrome 确认（未跑 build）
3. 用户手动验证步骤：
   - `npm run build`，Chrome 打开 `chrome://extensions` → 加载已解压的扩展程序 → 选 `dist/chromium`
   - popup → 打开书签画布
   - 浅色主题检查：右下角控件栏（＋ － ⌂ ◱ ⊞ ⤨ ⊙/⊘ ☾）、任一表头（⚡（VS15） ✎ ✕）、书签行（◌ ⟳ ● ✕ ↪ ⇄ ✎ ✓ ✕ ✕）、子目录行（🗀）
   - 右下角切到深色主题，再扫一遍同上位置，确认符号颜色随主题变化、无彩色渲染（重点：⚡（VS15） 与 ☀（含 VS15） 是否为单色）

---

## 规格覆盖核对（自检用）

| 规格章节 | 覆盖任务 |
|---|---|
| §3 选字表（20 行） | 任务 1（常量值）+ 任务 2-5（各处替换） |
| §4 常量表方案 | 任务 1 |
| §5 文件改动清单 | 任务 1-5 一一对应 |
| §6 细节规则（确认开关语义 / spin / VS15） | 任务 2 步骤 3、任务 3 步骤 2、任务 1 步骤 3 |
| §7 守护测试 | 任务 1 |
| §8 验证与风险 | 任务 6 |
