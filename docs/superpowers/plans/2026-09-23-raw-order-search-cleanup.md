# 原始顺序 + 搜索书签 + 清除空目录 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 表格与侧边栏按 chrome 原始顺序展示（书签/文件夹混合），拖拽与新建统一到原始 index 空间；新增顶部搜索框（实时定位、↑/↓ 循环、Esc 恢复视口）；新增级联清除空目录按钮。

**架构：** 方案 A「单一索引空间」——渲染顺序与拖拽落点统一用 `rawChildren`（childIds 原始混合顺序），删除书签子序列换算；`childBookmarks`/`childSubdirs` getter 保留给统计/布局/批量检测。搜索与清除空目录各加一个纯函数模块到 `src/lib/`（外部依赖注入，符合项目单测约定），UI 复用现有定位通道（centerOn + highlightBookmarkId）与删除通道（deleteDirectory）。

**技术栈：** Vue 3 + Pinia + TypeScript + vitest（node 环境，无 DOM）。

**规格：** `docs/superpowers/specs/2026-09-23-raw-order-search-cleanup-design.md`

**工作区注意：** 工作树里已有一批未提交的 typecheck 修复（`src/components.d.ts` 新文件 + 5 个修改文件），属于另一件事。执行本计划的任务 1 之前，先执行任务 0 把这批改动独立提交。

---

## 文件结构

| 文件 | 职责 | 变更 |
|---|---|---|
| `src/lib/cleanup.ts` | 新建：级联空目录判定纯函数 | 创建 |
| `src/lib/search.ts` | 新建：书签搜索纯函数 | 创建 |
| `src/stores/bookmarks.ts` | 数据 store | +`dirSlotToApiIndex`；`bookmarkSlotToApiIndex` 无书签时落表尾 |
| `pages/canvas/components/DirectoryTable.vue` | 画布表格 | 表体按 `rawChildren` 单列表渲染；新建落点切换 |
| `pages/canvas/components/BookmarkRow.vue` | 书签行 | 删 `rowIndex` prop / `data-row-index` |
| `pages/canvas/components/SidebarTreeNode.vue` | 侧边栏树 | 单列表渲染（原始顺序） |
| `pages/canvas/composables/useDragAndDrop.ts` | 拖拽 | hitTest 合一，删 `bookmarkSlotToApiIndex` 调用 |
| `pages/canvas/components/CanvasStage.vue` | 事件汇合 | 挂 SearchBox、清除空目录入口 |
| `pages/canvas/components/CanvasControls.vue` | 右下控件 | +清除空目录按钮 |
| `pages/canvas/components/SearchBox.vue` | 新建 | 搜索 UI（输入/计数/快捷键） |
| `src/lib/icons.ts` | 图标表 | +SEARCH、BROOM |
| `src/i18n/locales/zh-CN.ts`（+其余 4 个） | 文案 | +search / cleanup 两节 |
| `tests/unit/cleanup.test.ts` | 新建 | collectEmptyDirs 单测 |
| `tests/unit/search.test.ts` | 新建 | searchBookmarks 单测 |
| `tests/unit/bookmarks-actions.test.ts` | 既有 | +dirSlotToApiIndex、+无书签边界用例 |
| `requirements.md` | 需求 | B2 改写；+I/J 域 |
| `CLAUDE.md` | 架构文档 | 同步数据流描述 |

### 关键既有约定（工作者必读）

- **数据流双通道**：所有变更走 store 高层 action（乐观更新→chrome API→失败回滚+toast），`onCreated/onMoved/onRemoved/onChanged` 事件对账幂等。本计划**不新增**任何直接 `chrome.bookmarks.*` 调用。
- **索引语义**：`childIds[dirId]` 是 chrome 原始混合顺序，其下标 = chrome API 统一 index。`moveBookmark/moveDirectory` 的 `target.index` 语义 =「插入前」的 childIds 下标（UI 槽位含被操作节点）；同目录后移时 action 内部做 -1 修正——落点计算永远给插入前的下标。
- **样式**：页面样式统一在 `pages/canvas/styles.css`，不写 SFC `<style>`。
- **注释**：源码注释保留需求域编号引用（如 `// I2`、`// J1`）。
- **单测**：只覆盖 `src/lib/` 纯逻辑，node 环境无 DOM；外部依赖参数注入。

---

### 任务 0：提交工作区已有的 typecheck 修复

**文件：** 工作区现有改动：`src/components.d.ts`（新建）、`src/shims-vue.d.ts`、`src/stores/locale.ts`、`src/stores/trash.ts`、`pages/canvas/components/CanvasStage.vue`、`tests/unit/layout.test.ts`、`tests/unit/trash.test.ts`。

- [ ] **步骤 0.1：确认改动集**

运行：`git status --short`
预期恰好为（顺序可不同）：
```
 M extension-env.d.ts
 M pages/canvas/components/CanvasStage.vue
 M src/shims-vue.d.ts
 M src/stores/locale.ts
 M src/stores/trash.ts
 M tests/unit/layout.test.ts
 M tests/unit/trash.test.ts
?? src/components.d.ts
```
若出现其他文件，停下向用户确认。

- [ ] **步骤 0.2：提交**

```bash
git add src/components.d.ts src/shims-vue.d.ts src/stores/locale.ts src/stores/trash.ts \
  pages/canvas/components/CanvasStage.vue tests/unit/layout.test.ts tests/unit/trash.test.ts
git commit -m "fix: 拆分 vue 模块增强消除类型整体替换；修正类型错误与错误用例"
```

说明：`extension-env.d.ts` 仅换行符差异（numstat 为空），**不加入**提交。

- [ ] **步骤 0.3：验证**

运行：`npm run typecheck && npx vitest run --reporter=basic 2>&1 | tail -5`
预期：typecheck 无输出退出码 0；`Tests 109 passed (109)`。

---

### 任务 1：`collectEmptyDirs` 纯函数（J1）

**文件：**
- 创建：`src/lib/cleanup.ts`
- 测试：`tests/unit/cleanup.test.ts`

- [ ] **步骤 1.1：编写失败的测试**

创建 `tests/unit/cleanup.test.ts`：

```typescript
import { describe, expect, it } from 'vitest'
import type { BookmarkNode, BookmarkTree } from '../../src/lib/tree'
import { collectEmptyDirs } from '../../src/lib/cleanup'

/** 测试建树工具：spec 为 [id, parentId, isDir] 列表，按数组序登记 childIds */
function buildTree(spec: [string, string | null, boolean][]): BookmarkTree {
  const nodes: Record<string, BookmarkNode> = {}
  const childIds: Record<string, string[]> = {}
  for (const [id, parentId, isDir] of spec) {
    nodes[id] = { id, parentId, title: id, url: isDir ? null : 'https://example.com', index: 0, path: '' }
  }
  for (const [id, parentId] of spec) {
    if (parentId === null) continue // 根不登记到任何 childIds
    ;(childIds[parentId] ??= []).push(id)
  }
  return { nodes, childIds }
}

describe('collectEmptyDirs', () => {
  const root = 'r'
  //      r
  //     / \
  //   d1   d2
  //   |    |\
  //   b1   d3 d4
  //        |   \
  //        b2   d5
  it('级联：内容全为可清空目录的目录也算空（B 案语义）', () => {
    const tree = buildTree([
      [root, null, true],
      ['d1', root, true], ['b1', 'd1', false],
      ['d2', root, true], ['d3', 'd2', true], ['b2', 'd3', false],
      ['d4', 'd2', true], ['d5', 'd4', true],
    ])
    // d3(含 b2) 非空；d4+d5、d2 级联为空；d1 含书签不清
    expect(collectEmptyDirs(tree, root).sort()).toEqual(['d2', 'd4', 'd5'])
  })

  it('根与根的直接子目录永不参与（J1 豁免）', () => {
    const tree = buildTree([
      [root, null, true],
      ['bookmarks_bar', root, true],
      ['other', root, true],
    ])
    // 根的直接子级即便为空也不清除
    expect(collectEmptyDirs(tree, root)).toEqual([])
  })

  it('混合内容（含书签 + 非空子目录）不清', () => {
    const tree = buildTree([
      [root, null, true],
      ['d1', root, true], ['b1', 'd1', false],
      ['d2', 'd1', true], ['b2', 'd2', false],
    ])
    expect(collectEmptyDirs(tree, root)).toEqual([])
  })

  it('返回最外层集合（DFS 先序，父先于子）', () => {
    const tree = buildTree([
      [root, null, true],
      ['d1', root, true],
      ['d2', 'd1', true],
      ['d3', root, true],
    ])
    // d1 可级联带走 d2，故只收最外层：d1、d3
    expect(collectEmptyDirs(tree, root)).toEqual(['d1', 'd3'])
  })
})
```

- [ ] **步骤 1.2：运行测试验证失败**

运行：`npx vitest run tests/unit/cleanup.test.ts`
预期：FAIL，`Failed to resolve import "../../src/lib/cleanup"`（模块不存在）。

- [ ] **步骤 1.3：实现**

创建 `src/lib/cleanup.ts`：

```typescript
/**
 * 画布整理：级联空目录判定（J1）。
 * 空目录语义（B 案）：childIds 为空的目录为空；子项全为「可清空目录」的目录也为空。
 * 根目录与根的直接子目录是浏览器固定容器（书签栏/其他书签等），永不参与。
 * 纯函数，可直接单测。
 */
import type { BookmarkTree } from './tree'

/**
 * 收集「可清除」的最外层空目录 id（DFS 先序，父先于子）。
 * 返回最小删除集合：对集合逐个 removeTree 即可级联带走内层空壳。
 */
export function collectEmptyDirs(tree: BookmarkTree, rootId: string | null): string[] {
  const exempt = new Set<string>(rootId ? [rootId] : [])
  for (const c of tree.childIds[rootId ?? ''] ?? []) exempt.add(c)

  const isDir = (id: string): boolean => tree.nodes[id]?.url == null
  /** 目录为空 ⇔ 所有子项都是目录且都为空 */
  const isEmpty = (id: string): boolean => {
    for (const c of tree.childIds[id] ?? []) {
      if (!isDir(c) || !isEmpty(c)) return false
    }
    return true
  }

  const out: string[] = []
  const walk = (dirId: string): void => {
    for (const c of tree.childIds[dirId] ?? []) {
      if (!isDir(c)) continue
      walk(c)
      if (!exempt.has(c) && isEmpty(c)) out.push(c)
    }
  }
  walk(rootId ?? '')
  return out
}
```

说明：递归 `isEmpty` 在深层树上有重复计算（最坏 O(n²)），但书签目录深度极浅（≤10 层量级），保持实现直白，不上记忆化。

- [ ] **步骤 1.4：运行测试验证通过**

运行：`npx vitest run tests/unit/cleanup.test.ts`
预期：PASS（4 个用例）。

- [ ] **步骤 1.5：Commit**

```bash
git add src/lib/cleanup.ts tests/unit/cleanup.test.ts
git commit -m "feat(lib): collectEmptyDirs 级联空目录判定（J1）"
```

---

### 任务 2：`searchBookmarks` 纯函数（I2）

**文件：**
- 创建：`src/lib/search.ts`
- 测试：`tests/unit/search.test.ts`

- [ ] **步骤 2.1：编写失败的测试**

创建 `tests/unit/search.test.ts`：

```typescript
import { describe, expect, it } from 'vitest'
import type { BookmarkNode, BookmarkTree } from '../../src/lib/tree'
import { searchBookmarks } from '../../src/lib/search'

function buildTree(
  spec: [string, string | null, boolean][],
  titles: Record<string, string> = {},
  urls: Record<string, string> = {},
): BookmarkTree {
  const nodes: Record<string, BookmarkNode> = {}
  const childIds: Record<string, string[]> = {}
  for (const [id, parentId, isDir] of spec) {
    nodes[id] = {
      id, parentId,
      title: titles[id] ?? id,
      url: isDir ? null : (urls[id] ?? 'https://example.com'),
      index: 0, path: '',
    }
  }
  for (const [id, parentId] of spec) {
    if (parentId === null) continue
    ;(childIds[parentId] ??= []).push(id)
  }
  return { nodes, childIds }
}

describe('searchBookmarks', () => {
  const root = 'r'
  //      r
  //     / \
  //   d1   d2
  //   |    |
  //   b1   b2
  const tree = buildTree(
    [
      [root, null, true],
      ['d1', root, true], ['b1', 'd1', false],
      ['d2', root, true], ['b2', 'd2', false],
    ],
    { d1: '前端', d2: '后端', b1: 'Vue 官网', b2: 'vuex' },
    { b1: 'https://vuejs.org', b2: 'https://vuex.vuejs.org' },
  )

  it('空查询返回空数组', () => {
    expect(searchBookmarks(tree, root, '')).toEqual([])
    expect(searchBookmarks(tree, root, '   ')).toEqual([])
  })

  it('标题匹配（大小写不敏感）', () => {
    expect(searchBookmarks(tree, root, 'VUE')).toEqual(['b1', 'b2'])
  })

  it('URL 匹配', () => {
    expect(searchBookmarks(tree, root, 'vuejs.org')).toEqual(['b1', 'b2'])
  })

  it('目录名不参与匹配（只搜书签）', () => {
    expect(searchBookmarks(tree, root, '前端')).toEqual([])
  })

  it('DFS 先序：先 d1 子树后 d2 子树', () => {
    expect(searchBookmarks(tree, root, 'v')).toEqual(['b1', 'b2'])
  })

  it('无匹配返回空数组', () => {
    expect(searchBookmarks(tree, root, 'react')).toEqual([])
  })
})
```

- [ ] **步骤 2.2：运行测试验证失败**

运行：`npx vitest run tests/unit/search.test.ts`
预期：FAIL，`Failed to resolve import "../../src/lib/search"`。

- [ ] **步骤 2.3：实现**

创建 `src/lib/search.ts`：

```typescript
/**
 * 书签搜索（I2）：标题 + URL 大小写不敏感子串匹配，只搜书签。
 * 结果按树 DFS 先序（与表格/侧边栏的原始顺序视觉一致）。
 * 纯函数，可直接单测。
 */
import type { BookmarkTree } from './tree'

/** 归一：小写 + NFKC（全半角归一） */
function norm(s: string): string {
  return s.toLowerCase().normalize('NFKC')
}

export function searchBookmarks(tree: BookmarkTree, rootId: string | null, query: string): string[] {
  const q = norm(query.trim())
  if (!q) return []
  const out: string[] = []
  const walk = (dirId: string): void => {
    for (const c of tree.childIds[dirId] ?? []) {
      const n = tree.nodes[c]
      if (!n) continue
      if (n.url == null) {
        walk(c)
      } else if (norm(n.title).includes(q) || norm(n.url).includes(q)) {
        out.push(c)
      }
    }
  }
  walk(rootId ?? '')
  return out
}
```

- [ ] **步骤 2.4：运行测试验证通过**

运行：`npx vitest run tests/unit/search.test.ts`
预期：PASS（6 个用例）。

- [ ] **步骤 2.5：Commit**

```bash
git add src/lib/search.ts tests/unit/search.test.ts
git commit -m "feat(lib): searchBookmarks 纯函数（I2）"
```

---

### 任务 3：store 索引函数 — `dirSlotToApiIndex` + `bookmarkSlotToApiIndex` 边界修正

**文件：**
- 修改：`src/stores/bookmarks.ts`（getters 区域，`bookmarkSlotToApiIndex` 约 98-115 行）
- 测试：`tests/unit/bookmarks-actions.test.ts`

- [ ] **步骤 3.1：编写失败的测试**

先打开 `tests/unit/bookmarks-actions.test.ts` 看既有用例如何初始化 store（pinia `createPinia`/`setActivePinia` + tree 构造方式），**完全沿用该模式**，在文件末尾追加（若文件已有 `flattenTree` 导入则复用）：

```typescript
describe('dirSlotToApiIndex / bookmarkSlotToApiIndex 边界', () => {
  /** childIds['1'] = ['b1', 'd1', 'b2', 'd2']（原始混合顺序） */
  function mixedTree(): void {
    bookmarks.tree = flattenTree({
      id: 'root', title: '',
      children: [
        {
          id: '1', title: 'bar',
          children: [
            { id: 'b1', title: 'b1', url: 'https://b1' },
            { id: 'd1', title: 'd1', children: [] },
            { id: 'b2', title: 'b2', url: 'https://b2' },
            { id: 'd2', title: 'd2', children: [] },
          ],
        },
      ],
    })
    bookmarks.rootId = 'root'
  }

  it('dirSlotToApiIndex：最后一个目录之后', () => {
    mixedTree()
    // 最后一个目录 d2 在 childIds 下标 3 → 插到其后 = 4
    expect(bookmarks.dirSlotToApiIndex('1')).toBe(4)
  })

  it('dirSlotToApiIndex：无目录时落表尾', () => {
    bookmarks.tree = flattenTree({
      id: 'root', title: '',
      children: [{ id: '1', title: 'bar', children: [{ id: 'b1', title: 'b1', url: 'https://b1' }] }],
    })
    expect(bookmarks.dirSlotToApiIndex('1')).toBe(1)
  })

  it('bookmarkSlotToApiIndex：无书签时落表尾（边界修正）', () => {
    bookmarks.tree = flattenTree({
      id: 'root', title: '',
      children: [{ id: '1', title: 'bar', children: [{ id: 'd1', title: 'd1', children: [] }] }],
    })
    expect(bookmarks.bookmarkSlotToApiIndex('1', 0)).toBe(1)
  })
})
```

注意：`flattenTree` 入参形状以 `src/lib/tree.ts` 的 `RawNode`（`parentId?/index?/children?` 均可选）为准；`bookmarks` 指该测试文件顶层已初始化的 store 实例。

- [ ] **步骤 3.2：运行测试验证失败**

运行：`npx vitest run tests/unit/bookmarks-actions.test.ts`
预期：FAIL，`bookmarks.dirSlotToApiIndex is not a function`。

- [ ] **步骤 3.3：实现**

`src/stores/bookmarks.ts` getters 中，把 `bookmarkSlotToApiIndex` 整体替换为：

```typescript
    /**
     * 书签显示位置（childBookmarks 下标）-> 统一 childIds 位置。
     * 语义为「插到第 displayIndex 个书签之前」；没有书签时落表尾（新建=追加直觉，F5）。
     */
    bookmarkSlotToApiIndex(state) {
      return (parentId: string, displayIndex: number): number => {
        const children = state.tree.childIds[parentId] ?? []
        let seen = 0
        let lastBmPos = -1
        for (let i = 0; i < children.length; i++) {
          if (state.tree.nodes[children[i]]?.url != null) {
            if (seen === displayIndex) return i
            seen++
            lastBmPos = i
          }
        }
        // 原实现 lastBmPos+1 在无书签时得 0（表头）；改为表尾
        return lastBmPos >= 0 ? lastBmPos + 1 : children.length
      }
    },

    /** 新建子目录的默认 index（F5）：最后一个目录之后；无目录时落表尾。与 bookmarkSlotToApiIndex 对称 */
    dirSlotToApiIndex(state) {
      return (parentId: string): number => {
        const children = state.tree.childIds[parentId] ?? []
        let lastDirPos = -1
        for (let i = 0; i < children.length; i++) {
          if (state.tree.nodes[children[i]]?.url == null) lastDirPos = i
        }
        return lastDirPos >= 0 ? lastDirPos + 1 : children.length
      }
    },
```

- [ ] **步骤 3.4：运行测试验证通过**

运行：`npx vitest run tests/unit/bookmarks-actions.test.ts`
预期：PASS。若既有 `bookmarkSlotToApiIndex` 用例有「无书签时得 0」断言会红——按新语义（表尾）改断言，属本任务范围。

- [ ] **步骤 3.5：Commit**

```bash
git add src/stores/bookmarks.ts tests/unit/bookmarks-actions.test.ts
git commit -m "feat(store): dirSlotToApiIndex 与 bookmarkSlotToApiIndex 表尾边界修正"
```

---

### 任务 4：渲染层改原始顺序（DirectoryTable + BookmarkRow + SidebarTreeNode）

**文件：**
- 修改：`pages/canvas/components/DirectoryTable.vue`（script 53-57 行、模板表体 234-271 行）
- 修改：`pages/canvas/components/BookmarkRow.vue`（props 24-25 行、模板 194 行）
- 修改：`pages/canvas/components/SidebarTreeNode.vue`（注释 9 行、script 205-207 行、模板 256-292 行）

- [ ] **步骤 4.1：DirectoryTable 表体单列表**

script 替换（原 53-57 行）：

```typescript
const dir = computed(() => bookmarks.directory(props.dirId))
/** 原始混合顺序子项（B2 新语义：与 chrome 书签管理器一致） */
const childIds = computed(() => bookmarks.rawChildren(props.dirId))
const isEmpty = computed(() => childIds.value.length === 0)
const isDirId = (id: string): boolean => bookmarks.tree.nodes[id]?.url == null
/** 批量检测用的书签子集（childBookmarks getter 保留给统计/布局用途） */
const bookmarkIds = computed(() => bookmarks.childBookmarks(props.dirId))
```

模板表体 `.fb-table-body`（原 234-271 行）替换为：

```html
<div class="fb-table-body" :data-dir-id="dirId">
  <template v-for="id in childIds" :key="id">
    <SubdirRow
      v-if="isDirId(id)"
      :dir-id="id"
      :dimmed="draggingDirId === id"
      @pointerdown="(e) => emit('dirPointerdown', e, id)"
      @click="emit('navigate', id)"
    />
    <BookmarkRow
      v-else
      :bookmark-id="id"
      :dragging="dragging"
      :dimmed="draggingBookmarkId === id"
      :highlight="highlightBookmarkId === id"
      @pointerdown="(e) => emit('rowPointerdown', e, id)"
    />
  </template>
  <!-- 内联新建行（F5）保持表体末尾；无 data-child-id，不参与落点换算 -->
  <div v-if="creatingBookmark" class="row">
    <div class="edit-fields" @pointerdown.stop @click.stop>
      <input ref="newBmTitleRef" v-model="newBmTitle" class="edit-input" :placeholder="$t('bookmark.titlePh')" @keydown.enter="commitNewBookmark" @keydown.esc="cancelNewBookmark" />
      <input v-model="newBmUrl" class="edit-input" :placeholder="$t('bookmark.urlPh')" @keydown.enter="commitNewBookmark" @keydown.esc="cancelNewBookmark" />
    </div>
    <button type="button" class="btn ok" :title="$t('common.save')" @pointerdown.stop @click.stop="commitNewBookmark"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
    <button type="button" class="btn del" :title="$t('common.cancel')" @pointerdown.stop @click.stop="cancelNewBookmark"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
  </div>
  <div v-if="creatingDir" class="subdir">
    <span class="icon"><FontAwesomeIcon :icon="ICONS.FOLDER" /></span>
    <input ref="newDirTitleRef" v-model="newDirTitle" class="edit-input" :placeholder="$t('common.untitled')" @keydown.enter="commitNewDir" @keydown.esc="cancelNewDir" />
    <button type="button" class="btn ok" :title="$t('common.save')" @pointerdown.stop @click.stop="commitNewDir"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
    <button type="button" class="btn del" :title="$t('common.cancel')" @pointerdown.stop @click.stop="cancelNewDir"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
  </div>
  <div v-if="isEmpty && !creatingBookmark && !creatingDir" class="empty-row">{{ $t('dir.empty') }}</div>
</div>
```

同步：删除确认弹窗计数改 `{ count: childIds.length }`；删除不再使用的 `subdirIds` computed；`checkAll` 继续用 `bookmarkIds`；模板 245 行注释中 `data-row-index` 字样删除。

- [ ] **步骤 4.2：BookmarkRow 删 rowIndex**

`BookmarkRow.vue`：props 删除 `rowIndex: number` 及其注释（24-25 行），模板删除 `:data-row-index="rowIndex"`（194 行）。完成后 Grep `data-row-index` 确认全仓零残留。

- [ ] **步骤 4.3：SidebarTreeNode 单列表**

script 替换（原 205-207 行）：

```typescript
// ---- 子项显示顺序（原始混合顺序，B2 新语义）----
// 拖拽落点按行 rect 半区换算（见 useSidebarDrag），不依赖独立槽元素。
const displayIds = computed<string[]>(() => bookmarks.rawChildren(props.dirId))
const isDirId = (id: string): boolean => bookmarks.tree.nodes[id]?.url == null
```

`hasChildren`（40 行）改为 `computed(() => displayIds.value.length > 0)`；`isEmpty`（102 行）改为 `computed(() => displayIds.value.length === 0)`；`bookmarkIds`/`subdirIds` computed 删除（确认删除确认弹窗 300 行计数改用 `displayIds.length`）。

辅助函数改 id 参数（197-203 行）：

```typescript
/** 书签叶显示名 / hover URL */
function leafLabel(id: string): string {
  const it = bookmarks.bookmark(id)
  return it?.title || it?.url || ''
}
function leafUrl(id: string): string {
  return bookmarks.bookmark(id)?.url ?? ''
}
```

模板 `.tree-children`（原 257-292 行）替换：

```html
<div v-if="expanded" class="tree-children">
  <template v-for="id in displayIds" :key="id">
    <SidebarTreeNode v-if="isDirId(id)" :dir-id="id" :depth="depth + 1" />
    <div
      v-else
      class="tree-leaf"
      :data-leaf-id="id"
      :class="{ 'drag-source': isLeafDragSource(id) }"
      @click="onBookmarkClick(id)"
      @dblclick="(e: MouseEvent) => startBookmarkEdit(e, id)"
      @pointerdown="(e: PointerEvent) => onBookmarkPointerDown(e, id)"
    >
      <span class="leaf-icon"><FontAwesomeIcon :icon="ICONS.BOOKMARK" /></span>
      <template v-if="bookmarkEditingId === id">
        <div class="leaf-edit" @pointerdown.stop @click.stop>
          <input v-model="bmTitleDraft" class="tree-edit-input" :placeholder="$t('bookmark.titlePh')" @keydown.enter="saveBookmarkEdit" @keydown.esc="cancelBookmarkEdit" />
          <input v-model="bmUrlDraft" class="tree-edit-input" :placeholder="$t('bookmark.urlPh')" @keydown.enter="saveBookmarkEdit" @keydown.esc="cancelBookmarkEdit" @blur="saveBookmarkEdit" />
        </div>
        <button type="button" class="nbtn ok-btn" :title="$t('common.save')" @pointerdown.stop @click.stop="saveBookmarkEdit"><FontAwesomeIcon :icon="ICONS.SAVE" /></button>
        <button type="button" class="nbtn del-btn" :title="$t('common.cancel')" @pointerdown.stop @click.stop="cancelBookmarkEdit"><FontAwesomeIcon :icon="ICONS.CANCEL" /></button>
      </template>
      <template v-else>
        <span class="leaf-name" :title="leafUrl(id)">{{ leafLabel(id) }}</span>
        <span class="node-actions" @pointerdown.stop @click.stop>
          <button type="button" class="nbtn del-btn" :title="$t('common.delete')" @click="(e: MouseEvent) => onBookmarkDelete(e, id)"><FontAwesomeIcon :icon="ICONS.DELETE" /></button>
        </span>
      </template>
    </div>
  </template>
</div>
```

顶部注释第 9 行「子项渲染：书签行在前、子目录在后（与 B2 一致）」改为「子项渲染：原始混合顺序（B2 新语义）」。

- [ ] **步骤 4.4：验证 + typecheck**

运行：`npx vitest run --reporter=basic 2>&1 | tail -5 && npm run typecheck 2>&1 | tail -3`
预期：单测全绿（渲染层不在单测覆盖内，靠 typecheck + 任务 9 手测）；typecheck 零错误。

- [ ] **步骤 4.5：Commit**

```bash
git add pages/canvas/components/DirectoryTable.vue pages/canvas/components/BookmarkRow.vue pages/canvas/components/SidebarTreeNode.vue
git commit -m "feat(ui): 表格与侧边栏按 chrome 原始顺序展示（B2 方案A）"
```

---

### 任务 5：拖拽层合一（useDragAndDrop）+ 新建落点切换（F5）

**文件：**
- 修改：`pages/canvas/composables/useDragAndDrop.ts`（hitTest 177-222、dirHitTest 234-285、commitRowMove 334-344、onPointerMove 两处调用点）
- 修改：`pages/canvas/components/DirectoryTable.vue`（commitNewBookmark 164-175、commitNewDir 188-193）

- [ ] **步骤 5.1：hitTest 合一**

`useDragAndDrop.ts`：删除旧 `hitTest`（177-222 行）与旧 `dirHitTest`（含其上方重复的 JSDoc 块 224-233 行与函数体 234-285 行），替换为：

```typescript
  /** 命中检测（C2/C6）：光标下的表体 + 原始 index 空间的插入位置 + 插入线坐标。
   *  行收集统一 [data-child-id]（书签行与目录行都有），DOM 顺序 = childIds 顺序（B2 新语义）→ 恒等映射。
   *  目录拖拽禁入自身/后代表体（环检测）；书签拖拽无限制（C2 含本表重排）。 */
  function hitTest(clientX: number, clientY: number, source: { kind: 'row' | 'dir'; id: string }): DropTarget | null {
    const els = document.elementsFromPoint(clientX, clientY)
    let body: HTMLElement | null = null
    for (const el of els) {
      if (el instanceof HTMLElement && el.classList.contains('fb-table-body')) {
        body = el
        break
      }
    }
    if (!body) return null
    const tableId = body.dataset.dirId
    if (!tableId) return null
    if (source.kind === 'dir') {
      if (tableId === source.id) return null // 不可拖入自身
      if (bookmarks.descendantDirIds(source.id).includes(tableId)) return null // 不可拖入后代
    }

    const rows = Array.from(body.querySelectorAll<HTMLElement>('[data-child-id]'))
    const rects = rows.map((r) => r.getBoundingClientRect())

    // 光标越过某行中线则插到该行之前
    let insertRowIndex = rows.length
    for (let i = 0; i < rects.length; i++) {
      if (clientY < rects[i].top + rects[i].height / 2) {
        insertRowIndex = i
        break
      }
    }

    // DOM 行 -> 原始 index：以目标行 childId 在 childIds 中的下标为插入点
    const children = bookmarks.rawChildren(tableId)
    let insertIndex: number
    let lineScreenY: number
    let lineScreenX: number
    if (insertRowIndex < rows.length) {
      const id = rows[insertRowIndex].dataset.childId
      insertIndex = id ? children.indexOf(id) : children.length
      if (insertIndex < 0) insertIndex = children.length
      lineScreenY = rects[insertRowIndex].top
      lineScreenX = rects[insertRowIndex].left
    } else if (rects.length) {
      insertIndex = children.length // 追加末尾
      lineScreenY = rects[rects.length - 1].bottom
      lineScreenX = rects[rects.length - 1].left
    } else {
      insertIndex = 0
      const br = body.getBoundingClientRect()
      lineScreenY = br.top
      lineScreenX = br.left
    }
    const content = opts.toContent(lineScreenX, lineScreenY)
    return { tableId, insertIndex, lineY: content.y, lineX: content.x }
  }
```

`onPointerMove` 两处调用点替换：

```typescript
    // 目录拖拽分支（原 dirHitTest 调用处，约 154 行）
    dropTarget.value = hitTest(e.clientX, e.clientY, { kind: 'dir', id: press.state.dirId })
```

```typescript
    // 书签拖拽分支（原 hitTest 调用处，约 173 行）
    dropTarget.value = hitTest(e.clientX, e.clientY, { kind: 'row', id: press.state.bookmarkId })
```

`commitRowMove` 替换（约 334-344 行）：

```typescript
  /** C3：委托 store action（乐观更新 -> chrome.bookmarks.move -> 失败回滚 + toast，G1） */
  async function commitRowMove(
    state: Extract<DragState, { kind: 'row' }>,
    target: DropTarget,
  ) {
    const { bookmarkId } = state
    if (!bookmarks.bookmark(bookmarkId)) return
    // insertIndex 已是原始 childIds 位置（B2 新语义恒等映射）；同目录后移修正由 store action 处理
    await bookmarks.moveBookmark(bookmarkId, { parentId: target.tableId, index: target.insertIndex })
  }
```

`commitDirMove` 不变（本来就是恒等）。文件头注释更新：C6 段补一句「目录行同表重排在新语义下自然成立（落点为父表体而非自身表体）」。

- [ ] **步骤 5.2：新建落点切换（F5）**

`DirectoryTable.vue` 两个 commit 函数替换：

```typescript
async function commitNewBookmark() {
  const title = newBmTitle.value.trim()
  const url = newBmUrl.value.trim()
  if (!url) {
    toast.show(t('bookmark.urlEmpty'))
    return
  }
  creatingBookmark.value = false
  // index：最后一个书签之后（bookmarkSlotToApiIndex 已含无书签落表尾修正）
  const index = bookmarks.bookmarkSlotToApiIndex(props.dirId, bookmarks.childBookmarks(props.dirId).length)
  await bookmarks.createBookmark({ parentId: props.dirId, title, url, index })
}
```

```typescript
async function commitNewDir() {
  const title = newDirTitle.value.trim() || t('common.untitled')
  creatingDir.value = false
  // index：最后一个目录之后（F5 新语义；无目录落表尾）
  await bookmarks.createDirectory({
    parentId: props.dirId,
    title,
    index: bookmarks.dirSlotToApiIndex(props.dirId),
  })
}
```

- [ ] **步骤 5.3：验证 + typecheck + 构建**

运行：`npx vitest run --reporter=basic 2>&1 | tail -5 && npm run typecheck 2>&1 | tail -3 && npm run build 2>&1 | tail -2`
预期：单测全绿；typecheck 零错误；`Extension built for production in dist\chromium`。

- [ ] **步骤 5.4：Commit**

```bash
git add pages/canvas/composables/useDragAndDrop.ts pages/canvas/components/DirectoryTable.vue
git commit -m "feat(dnd): 拖拽落点统一原始 index 空间，新建子项落点按类别收尾"
```

---

### 任务 6：i18n 文案 + 图标注册

**文件：**
- 修改：`src/lib/icons.ts`（导入区 7-40 行、ICONS 表 42-75 行）
- 修改：`src/i18n/locales/zh-CN.ts`（末尾 toast 节前插入两节）；其余 4 个 locale 文件（`zh-TW.ts`/`en.ts`/`ja.ts`/`ko.ts`）按各自 schema 同步翻译

- [ ] **步骤 6.1：图标注册**

`src/lib/icons.ts`：`@fortawesome/free-solid-svg-icons` 导入列表追加 `faBroom`、`faMagnifyingGlass`（保持字母序插入：`faBroom` 放 `faBookmark` 前，`faMagnifyingGlass` 放 `faMagnifyingGlassMinus` 前）；ICONS 表追加：

```typescript
  SEARCH: faMagnifyingGlass, // 搜索书签
  BROOM: faBroom, // 清除空目录
```

`tests/unit/icons.test.ts` 的键清单登记 `SEARCH`、`BROOM`（先打开该文件看既有清单格式，照做）。

- [ ] **步骤 6.2：zh-CN 文案**

`src/i18n/locales/zh-CN.ts` 在 `trash` 节后追加：

```typescript
  search: {
    open: '搜索书签（Ctrl+F）',
    close: '关闭搜索',
    placeholder: '搜索书签（标题 / URL）',
    noResult: '无匹配书签',
    counter: '{active}/{total}',
  },
  cleanup: {
    button: '清除空目录',
    confirmTitle: '将删除以下空目录：',
    more: '……以及另外 {count} 个',
    confirmAction: '删除',
    done: '已清除 {count} 个空目录',
    none: '没有可清除的空目录',
    failed: '清除空目录中断（部分已删除）',
  },
```

- [ ] **步骤 6.3：其余 4 个 locale 同步**

打开 `zh-TW.ts`/`en.ts`/`ja.ts`/`ko.ts`，按各自现有风格补同样两键节（`MessageSchema` 类型约束会强制结构一致，typecheck 兜底）。英文参考：

```typescript
  search: {
    open: 'Search bookmarks (Ctrl+F)',
    close: 'Close search',
    placeholder: 'Search bookmarks (title / URL)',
    noResult: 'No matching bookmarks',
    counter: '{active}/{total}',
  },
  cleanup: {
    button: 'Clean empty folders',
    confirmTitle: 'The following empty folders will be deleted:',
    more: '…and {count} more',
    confirmAction: 'Delete',
    done: 'Removed {count} empty folders',
    none: 'No empty folders to clean',
    failed: 'Cleanup interrupted (some folders were removed)',
  },
```

繁体/日/韩按语义翻译（zh-TW 与 zh-CN 措辞对齐；ja：`空のフォルダを削除` 等；ko：`빈 폴더 정리` 等）。

- [ ] **步骤 6.4：验证**

运行：`npx vitest run --reporter=basic 2>&1 | tail -4 && npm run typecheck 2>&1 | tail -3`
预期：icons 测试通过；typecheck 零错误（MessageSchema 强制 5 个 locale 结构一致）。

- [ ] **步骤 6.5：Commit**

```bash
git add src/lib/icons.ts src/i18n/locales/ tests/unit/icons.test.ts
git commit -m "feat(i18n): 搜索与清除空目录文案、图标注册"
```

---

### 任务 7：SearchBox 组件 + CanvasStage 集成（I1/I3/I4）

**文件：**
- 创建：`pages/canvas/components/SearchBox.vue`
- 修改：`pages/canvas/components/CanvasStage.vue`（script 挂载、模板插入 SearchBox）
- 修改：`pages/canvas/styles.css`（搜索框样式，放在侧边栏样式块附近）

- [ ] **步骤 7.1：SearchBox 组件**

创建 `pages/canvas/components/SearchBox.vue`：

```vue
<script setup lang="ts">
/**
 * 搜索书签（I 域）：顶部中央悬浮框。
 * 输入即实时定位首个匹配（I3）；↑/↓ 循环切换匹配项；Enter 确认关闭；
 * Esc / 取消恢复打开前的视口快照。匹配计算与视口移动由父级（CanvasStage）经 props/emit 完成。
 */
import { computed, ref, watch } from 'vue'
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
const q = ref('')

watch(q, (v) => emit('query', v))

/** 父级打开后聚焦（v-if 挂载即执行） */
input.value?.focus()
defineExpose({ focus: () => input.value?.focus() })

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
      v-model="q"
      class="input"
      type="text"
      :placeholder="$t('search.placeholder')"
      :aria-label="$t('search.open')"
      @keydown="onKeydown"
    />
    <span v-if="total > 0" class="counter">{{ $t('search.counter', { active: active + 1, total }) }}</span>
    <span v-else-if="q.trim()" class="counter muted">{{ $t('search.noResult') }}</span>
    <button type="button" class="btn" :title="$t('search.close')" @click="emit('cancel')">
      <FontAwesomeIcon :icon="ICONS.CANCEL" />
    </button>
  </div>
</template>
```

注意：`input.value?.focus()` 顶层调用在 setup 时 ref 尚未挂载，实际聚焦交给步骤 7.2 的 `nextTick`；`defineExpose({ focus })` 保留给外部重聚焦。

- [ ] **步骤 7.2：CanvasStage 集成**

`CanvasStage.vue` script 追加（import 区加 `SearchBox`、`nextTick`）：

```typescript
// ---- 搜索书签（I 域）----
import { searchBookmarks } from '../../../src/lib/search'

const searchOpen = ref(false)
const searchQuery = ref('')
const searchMatches = ref<string[]>([])
const searchActive = ref(0)
/** 打开搜索时的视口快照（Esc/取消恢复；搜索期间视口变动不持久化） */
let viewportSnapshot: { scale: number; tx: number; ty: number } | null = null

function openSearch() {
  viewportSnapshot = { scale: transform.state.scale, tx: transform.state.tx, ty: transform.state.ty }
  searchOpen.value = true
  searchActive.value = 0
  nextTick(() => searchBoxRef.value?.focus())
}

function closeSearch() {
  searchOpen.value = false
  searchQuery.value = ''
  searchMatches.value = []
  searchActive.value = 0
  viewportSnapshot = null
}

function cancelSearch() {
  if (viewportSnapshot) {
    viewport.set(viewportSnapshot.scale, viewportSnapshot.tx, viewportSnapshot.ty)
    transform.state.scale = viewportSnapshot.scale
    transform.state.tx = viewportSnapshot.tx
    transform.state.ty = viewportSnapshot.ty
  }
  closeSearch()
}

/** I3：输入即实时定位（含首匹配）；快照在首次即将移动前抓取 */
function onSearchQuery(q: string) {
  searchQuery.value = q
  searchMatches.value = searchBookmarks(bookmarks.tree, bookmarks.rootId, q)
  searchActive.value = 0
  if (searchMatches.value.length) locateBookmark(searchMatches.value[0])
}

function onSearchSelect(index: number) {
  if (!searchMatches.value.length) return
  searchActive.value = index
  locateBookmark(searchMatches.value[index])
}

const searchBoxRef = ref<InstanceType<typeof SearchBox> | null>(null)

/** 搜索定位 = 现有侧边栏书签定位通道（展开祖先 + 居中 + 闪烁） */
function locateBookmark(id: string) {
  onLocateBookmark(id)
}

// Ctrl+F 唤起（I1）
function onStageKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    if (!searchOpen.value) openSearch()
  }
}
onMounted(() => window.addEventListener('keydown', onStageKeydown))
```

既有 `onMounted`（59-63 行）已有监听注册块——把 `window.addEventListener('keydown', onStageKeydown)` 合并进既有 `onMounted`，`onBeforeUnmount` 里对称移除，**不要新开第二个 onMounted**。`onMounted` 若尚未 import 则加入 vue 导入。

模板：`.stage` 之前（`.stage-wrap` 内、`Sidebar` 之后）插入：

```html
<SearchBox
  v-if="searchOpen"
  ref="searchBoxRef"
  :active="searchActive"
  :total="searchMatches.length"
  @query="onSearchQuery"
  @select="onSearchSelect"
  @confirm="closeSearch"
  @cancel="cancelSearch"
/>
```

样式 `pages/canvas/styles.css` 追加（沿用现有变量名，先打开文件确认 `--panel`/`--border` 等变量实际名称再写）：

```css
.fb-search {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: var(--panel-bg);
  border: 1px solid var(--panel-border);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
  z-index: 60;
}
.fb-search .input { border: none; outline: none; background: transparent; width: 220px; font-size: 13px; color: var(--text); }
.fb-search .icon { color: var(--text-secondary); }
.fb-search .counter { font-size: 12px; color: var(--text-secondary); white-space: nowrap; }
.fb-search .counter.muted { opacity: 0.7; }
.fb-search .btn { border: none; background: none; cursor: pointer; color: var(--text-secondary); }
```

**持久化抑制（关键）**：`useCanvasTransform` 的 `centerOn/zoomAt/onPanEnd` 都会 `persist()` 写 `fb_viewport`。搜索期间的定位走 `centerOn` 会污染持久化。按规格「搜索期间视口变动不写入 fb_viewport」：在 `useCanvasTransform` 增加暂停标志——

```typescript
  /** 视口持久化暂停（搜索临时态，I3）：暂停期间 set() 不落盘，恢复时由调用方显式写回 */
  const persistSuspended = ref(false)
  function setPersistSuspended(v: boolean) {
    persistSuspended.value = v
  }
  function persist() {
    if (persistSuspended.value) return
    viewport.set(state.scale, state.tx, state.ty)
  }
```

返回值追加 `persistSuspended, setPersistSuspended`。CanvasStage 在 `openSearch` 里 `transform.setPersistSuspended(true)`，`closeSearch`/`cancelSearch` 里 `transform.setPersistSuspended(false)`。`cancelSearch` 恢复快照后手动 `viewport.set(...)` 一次写回（上面代码已含）。

- [ ] **步骤 7.3：验证 + typecheck**

运行：`npm run typecheck 2>&1 | tail -3`
预期：零错误。运行 `npm run dev` 手测（任务 9 汇总清单的搜索部分）。

- [ ] **步骤 7.4：Commit**

```bash
git add pages/canvas/components/SearchBox.vue pages/canvas/components/CanvasStage.vue pages/canvas/composables/useCanvasTransform.ts pages/canvas/styles.css
git commit -m "feat(search): 搜索书签实时定位（I1-I4，Ctrl+F / ↑↓ / Esc 恢复视口）"
```

---

### 任务 8：清除空目录入口 + 确认弹窗（J2/J3）

**文件：**
- 修改：`pages/canvas/components/CanvasControls.vue`（props/emit/按钮）
- 修改：`pages/canvas/components/CanvasStage.vue`（确认弹窗 + 执行逻辑）
- 修改：`pages/canvas/styles.css`（清单样式，若复用 `.modal` 则仅需微调）

- [ ] **步骤 8.1：CanvasControls 加按钮**

props 追加 `cleanupCount: number`（可清空目录数，用于无操作时禁用提示）；emits 追加 `'request-cleanup': []`。按钮插在「删除确认开关」按钮之后：

```html
<button
  type="button"
  :title="$t('cleanup.button')"
  @click="$emit('request-cleanup')"
>
  <FontAwesomeIcon :icon="ICONS.BROOM" />
</button>
```

- [ ] **步骤 8.2：CanvasStage 确认弹窗与执行**

`CanvasStage.vue` script 追加：

```typescript
// ---- 清除空目录（J 域）----
import { collectEmptyDirs } from '../../../src/lib/cleanup'

const cleanupConfirmVisible = ref(false)
const cleanupDirs = ref<string[]>([])
const CLEANUP_LIST_MAX = 8

/** 收集时排除正被回收/恢复操作改动的树？无此并发场景，直接按当前树计算 */
function requestCleanup() {
  cleanupDirs.value = collectEmptyDirs(bookmarks.tree, bookmarks.rootId)
  if (!cleanupDirs.value.length) {
    toastStore.show(t('cleanup.none'), 'info')
    return
  }
  cleanupConfirmVisible.value = true
}

function dirLabel(id: string): string {
  const d = bookmarks.directory(id)
  return d ? `${d.title || $t common.untitled}（${d.path || '—'}）` : id
}

/** J3：逐棵复用 deleteDirectory（乐观更新 + 回收站 capture + 失败回滚 + toast）。
 *  单棵失败即停止本轮（已删的不回滚），toast 报告计数。 */
async function performCleanup() {
  cleanupConfirmVisible.value = false
  const targets = cleanupDirs.value
  cleanupDirs.value = []
  let done = 0
  for (const id of targets) {
    // 逐棵重判：前一棵的删除可能已级联带走它（onRemoved 对账后子树消失）
    if (!bookmarks.directory(id)) continue
    const ok = await bookmarks.deleteDirectory(id)
    if (!ok) {
      toastStore.show(t('cleanup.failed', { count: done }), 'info')
      return
    }
    done++
  }
  toastStore.show(t('cleanup.done', { count: done }), 'info')
}
```

注意：`toastStore`/`t` 在 CanvasStage 已有则复用现有实例名（先读文件确认；CanvasStage 现未引 toast 与 useI18n，需新增 `import { useI18n } from 'vue-i18n'` 与 `const { t } = useI18n()`、`const toastStore = useToastStore()`）。`dirLabel` 里模板串按项目 i18n 风格改为 `t('common.untitled')` 拼接。

模板：CanvasControls 事件绑定追加 `@request-cleanup="requestCleanup"` 与 `:cleanup-count`（现无消费方时传 `cleanupDirs.value.length` 或省略——按 YAGNI，props 只加 `cleanupCount` 若确实不用则不加，实现时从简：**不加 props，仅加 emit**）。确认弹窗（Teleport to body，复用 `.modal-mask/.modal` 样式）：

```html
<Teleport to="body">
  <div v-if="cleanupConfirmVisible" class="modal-mask" @click="cleanupConfirmVisible = false">
    <div class="modal" @click.stop>
      <p class="modal-text">{{ $t('cleanup.confirmTitle') }}</p>
      <ul class="cleanup-list">
        <li v-for="id in cleanupDirs.slice(0, 8)" :key="id">{{ dirLabel(id) }}</li>
      </ul>
      <p v-if="cleanupDirs.length > 8" class="cleanup-more">
        {{ $t('cleanup.more', { count: cleanupDirs.length - 8 }) }}
      </p>
      <div class="modal-actions">
        <button type="button" class="modal-btn" @click="cleanupConfirmVisible = false">{{ $t('common.cancel') }}</button>
        <button type="button" class="modal-btn danger" @click="performCleanup">{{ $t('cleanup.confirmAction') }}</button>
      </div>
    </div>
  </div>
</Teleport>
```

`styles.css` 追加：

```css
.cleanup-list { max-height: 240px; overflow: auto; margin: 8px 0; padding-left: 20px; font-size: 12px; color: var(--text-secondary); }
.cleanup-more { font-size: 12px; color: var(--text-secondary); }
```

- [ ] **步骤 8.3：验证 + typecheck**

运行：`npm run typecheck 2>&1 | tail -3`
预期：零错误。

- [ ] **步骤 8.4：Commit**

```bash
git add pages/canvas/components/CanvasControls.vue pages/canvas/components/CanvasStage.vue pages/canvas/styles.css
git commit -m "feat(cleanup): 级联清除空目录（J1-J3，清单确认 + 复用 deleteDirectory）"
```

---

### 任务 9：文档更新（requirements.md + CLAUDE.md）

**文件：**
- 修改：`requirements.md`（B2、F5 改写；末尾「非目标」前插入 I/J 两域）
- 修改：`CLAUDE.md`（核心数据流段 B2 表述、非目标注记、测试约定）

- [ ] **步骤 9.1：requirements.md**

B2（第 18 行）改为：

```markdown
- **B2** 表体按 **chrome 原始保存顺序**展示（书签与子目录混合，= childIds 原始顺序）；侧边栏树同序
```

F5（第 56 行）改为：

```markdown
- **F5** 表内新建:每张表表头入口新建子书签/子目录,内联编辑行保存后 `chrome.bookmarks.create`(临时 id 乐观创建 + 失败回滚)。落点:+书签插到最后一个书签之后、+目录插到最后一个目录之后(均无对应项时落表尾)
```

「## 非目标」之前插入：

```markdown
## I. 搜索

- **I1** 入口：画布顶部中央悬浮搜索框；Ctrl+F 唤起并聚焦
- **I2** 匹配：`src/lib/search.ts` 纯函数，标题+URL 大小写不敏感（NFKC 归一）子串匹配，只搜书签，结果按 DFS 先序
- **I3** 交互：输入即实时定位首个匹配（展开祖先 + 视口居中 + 行高亮闪烁）；↑/↓ 循环切换匹配、画布逐步跟随；面板显示「当前/总数」；Enter 确认关闭；Esc/取消恢复搜索前视口快照（搜索期间视口变动不持久化）
- **I4** 无结果：显示无匹配提示，不移动视口

## J. 整理

- **J1** 级联空目录判定：`src/lib/cleanup.ts` 纯函数；空目录 = 无子项，或子项全为可清空目录；根与根的直接子级永不参与
- **J2** 提交集合：最外层空目录（removeTree 级联带走内层空壳）；确认弹窗列出清单（超 8 条折叠计数）
- **J3** 删除通道：逐棵复用 `deleteDirectory` action（乐观更新 + 回收站 capture + 失败回滚）；单棵失败停止本轮，已删不回滚；toast 报告计数
```

- [ ] **步骤 9.2：CLAUDE.md**

「核心数据流」段（51 行）把「（B2「书签在前、子目录在后」只是派生规则）」改为「（B2 新语义：表格/侧边栏渲染顺序 = childIds 原始混合顺序；`childBookmarks`/`childSubdirs` 仅用于统计/布局/批量检测）」。

「易踩的坑」的 v1 非目标注记（68 行）追加：搜索（I 域）与清除空目录（J 域）已纳入实现。

「三个入口」之后的画布页布局段补一句：搜索框 SearchBox 挂在 `.stage-wrap` 内，Ctrl+F 唤起；清除空目录按钮在 CanvasControls，确认清单复用 `.modal` 样式。

- [ ] **步骤 9.3：Commit**

```bash
git add requirements.md CLAUDE.md
git commit -m "docs: B2 原始顺序改写与 I(搜索)/J(整理) 需求域"
```

---

### 任务 10：全量回归 + 手动验收

- [ ] **步骤 10.1：全量自动验证**

运行：`npm run typecheck 2>&1 | tail -3 && npx vitest run --reporter=basic 2>&1 | tail -4 && npm run build 2>&1 | tail -2`
预期：typecheck 零错误；全部单测通过（109 既有 + 新增约 13）；构建成功。

- [ ] **步骤 10.2：手动验收（dev 加载 dist/chromium，headed）**

前置：`npm run build`，Chrome 加载 `chrome://extensions` → 开发者模式 → 加载已解压 → `dist/chromium`。先在某目录制造混合顺序数据（书签与文件夹交错）。

清单：
1. **顺序**：表格与侧边栏均为原始混合顺序，与 Chrome 书签管理器一致
2. **拖书签**：本表重排、跨表移动、经过文件夹行时插入线位置准确（文件夹行参与落点）；落侧边栏仍可用
3. **拖文件夹行**：同表重排、跨表移动（变父级）、禁入自身表体与后代表体；落侧边栏可用
4. **新建**：+书签落最后一个书签后；+目录落最后一个目录后；空目录里两者都落表尾
5. **搜索**：Ctrl+F 聚焦；输入实时定位+闪烁；↑/↓ 循环且画布跟随；Enter 关闭留位；Esc 恢复打开前视口；关闭后普通平移正常持久化（暂停解除）
6. **清除空目录**：无空目录时 toast 提示；有则弹清单确认；级联空壳一次收走；含书签目录不受影响；回收站出现对应条目（可恢复）
7. **回归**：批量检测、删除/改名、回收站恢复、主题/语言切换、视口持久化均正常

- [ ] **步骤 10.3：收尾提交（如有手测修正）**

```bash
git add -A && git commit -m "fix: 手动验收修正"
```
（无修正则跳过）

---

## 自检记录（编写者已完成）

1. **规格覆盖度**：B2 渲染（任务 4）、拖拽归一（任务 5）、+书签/+目录落点（任务 3+5）、I1-I4（任务 2+7）、J1-J3（任务 1+8）、i18n/图标（任务 6）、文档（任务 9）、验收（任务 10）——无遗漏。
2. **占位符**：无「待定/TODO」；任务 3.1 与 6.1 的「沿用既有模式」均指明了数据来源文件与判定标准，非空泛指引。
3. **类型一致性**：`dirSlotToApiIndex(parentId)` 在任务 3 定义、任务 5.2 调用一致；`hitTest(clientX, clientY, source)` 签名与两处调用一致；`collectEmptyDirs(tree, rootId)` 与 `searchBookmarks(tree, rootId, query)` 的调用形参一致；i18n 键 `search.*`/`cleanup.*` 与任务 7/8 模板引用一致（`cleanup.failed` 模板含 `{count}`，与 zh-CN 定义一致）。
