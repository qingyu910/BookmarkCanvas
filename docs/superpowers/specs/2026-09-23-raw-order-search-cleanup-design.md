# 表格原始顺序 + 搜索书签 + 清除空目录 设计

> 2026-09-23 头脑风暴产出。三个功能同批设计、可独立实施：
> 1. B2 改原始顺序（表格/侧边栏展示顺序与 chrome 书签管理器一致）
> 2. 搜索书签（实时定位）
> 3. 清除空目录（级联）

## 已拍板的决策

| 决策点 | 结论 |
|---|---|
| 侧边栏是否同改 | **同改**，画布与侧边栏同序 |
| +书签落点 | 最后一个书签之后（现状保持） |
| +目录落点 | 最后一个目录之后（新语义） |
| 实现路径 | **方案 A：单一索引空间**（渲染与拖拽统一用原始 childIds 顺序） |
| 搜索多匹配 | ↑/↓ 循环切换，画布实时跟随；Enter 确认，Esc/取消恢复视口 |
| 空目录口径 | **级联空目录**：内容全为可清空子目录的目录也算空；根与其直接子级永不参与 |

---

## 一、B2 改原始顺序（方案 A：单一索引空间）

### 现状与本质

B2「书签在前、子目录在后」是渲染层的派生规则（`childBookmarks`/`childSubdirs` 两个 getter）。
本次改动的本质是**消灭书签子序列这个显示层概念**：渲染顺序 = `childIds` 原始混合顺序（即 chrome.bookmarks API 的统一 index）。

拖拽已有一半在原始 index 空间：`dirHitTest` 走 `[data-child-id]` → `rawChildren().indexOf()`；
只有书签行拖拽的 `hitTest` 走 `[data-row-index]`（书签子序列下标）+ `bookmarkSlotToApiIndex` 换算。
归一后换算变为恒等映射，`bookmarkSlotToApiIndex` 在拖拽路径上的调用删除（+书签创建仍用它，见下）。

### 渲染层

- `pages/canvas/components/DirectoryTable.vue`：表体对 `rawChildren(dirId)` 单列表渲染，
  `<template v-for>` 内按 `node.url == null` 分支渲染 `SubdirRow` / `BookmarkRow`（key = id）。
- 表头功能不变：批量连通性检测、空目录判断、删除计数、isRoot 继续用 `childBookmarks`/`childSubdirs`（getter 保留）。
- `BookmarkRow.vue`：删除 `rowIndex` prop 与 `data-row-index` 属性（`data-child-id` 已存在，保留）。
- 内联新建编辑行仍在表体末尾，无 `data-child-id`，不参与落点计算（现状不变）。
- `pages/canvas/components/SidebarTreeNode.vue`：同样改为 `rawChildren` 单列表逐项分支渲染，与画布同序。

### 拖拽层（useDragAndDrop.ts）

- `hitTest`（书签）与 `dirHitTest`（目录）**合并为一个**，签名带来源 `{ kind: 'row' | 'dir', id }`：
  - 行收集统一 `[data-child-id]`；DOM 行 → childId → `rawChildren(tableId).indexOf()` = 原始 index；
    插入线以该 DOM 行为基准（显示顺序与 childIds 同序，恒等成立）。
  - 差异只剩落点限制：目录拖拽禁入自身表体（`tableId === sourceDirId`）与后代表体（`descendantDirIds` 环检测）；
    书签拖拽无限制（C2 含本表重排）。
- `commitRowMove` 直接用 `target.insertIndex`（已是原始 index）；`onPointerMove` 两种拖拽走同一 hitTest。
- 净效果：删除约 30 行换算逻辑，两套索引空间归一。
- 不变语义：同目录后移 index 减一的修正仍在 store action 内；乐观更新 + 失败回滚 + toast（G1）不变。

### Store（bookmarks.ts）

- `childBookmarks` / `childSubdirs` / `rawChildren` 保留（批量检测、自动布局、侧边栏首次展开、统计等用途），
  注释去掉「B2 派生排序」表述。
- `bookmarkSlotToApiIndex` 保留（+书签创建用），补一个边界修正：目录里没有书签时落到**表尾**
  （现状 `lastBmPos + 1` 在无书签时得 0 = 表头，混合顺序下「新建=追加」直觉应是表尾）。
- 新增对称的 `dirSlotToApiIndex(parentId)`：最后一个目录之后；无目录时同样落表尾。+目录创建改用它。
- 数据模型零改动：`flattenTree` / `childIds` / 双通道更新（乐观 + reconcile）全部不动。

### 文档

- `requirements.md` B2 改写：「表体按 chrome 原始保存顺序（书签与子目录混合）展示」；F5 补两个新建落点语义。
- `CLAUDE.md` 核心数据流段：去掉「B2 只是派生规则」表述，改为「渲染顺序 = childIds 原始顺序；子项 getter 仅用于统计/布局」。

---

## 二、搜索书签（I 域）

### 定位（I1~I4）

- **I1 入口**：画布顶部中央悬浮搜索框（不依赖侧边栏展开态）；Ctrl+F 唤起并聚焦。
- **I2 匹配**：`searchBookmarks(tree, query)` 纯函数放 `src/lib/`（依赖注入可单测），
  按标题 + URL 大小写不敏感子串匹配，只搜书签，结果按树 DFS 序排列。
- **I3 交互**：无下拉列表。输入即实时定位到首个匹配（`expandAncestors` + `transform.centerOn` + 行高亮闪烁，
  全复用现有定位通道）；面板显示「当前/总数」计数（如 3/17）；
  ↑/↓ 在匹配间循环切换、画布逐步跟随；Enter 确认留在当前视口并关闭；Esc / 点取消**恢复搜索前的视口快照**；
  搜索期间的平移视为临时状态，不写入 `fb_viewport`。
- **I4 无结果**：面板显示无匹配提示，不移动视口。

### 实现要点

- 新组件 `SearchBox.vue`（或并入 CanvasControls 浮层，实现计划阶段定）：状态为
  `query / matches / activeIndex / snapshotBefore`。视口快照在「首次出现匹配、即将移动视口前」抓取（`fb_viewport` 当前值）。
- 定位复用 `CanvasStage` 现有 `onLocateBookmark` 路径：展开祖先 + centerOn + `highlightBookmarkId` 闪烁（1800ms 通道已有）。
- 只读功能：无新失败路径。

---

## 三、清除空目录（J 域）

### 定位（J1~J3）

- **J1 判定（级联）**：`collectEmptyDirs(tree, rootId)` 纯函数放 `src/lib/`（依赖注入可单测）。
  自底向上：`childIds` 为空的目录为空；子项全为「可清空目录」的目录也为空。
  **根目录与根的直接子级（书签栏/其他书签等浏览器固定容器）永不参与判定。**
- **J2 提交集合**：判定结果中「父级不在空目录集合内」的最外层目录——级联删除时 `removeTree` 连带子孙，
  不重复删内层。
- **J3 删除通道**：逐棵复用 `bookmarks.deleteDirectory` action（乐观更新 + 回收站 capture + 失败回滚 + toast），
  不新写删除逻辑；positions 由 App 现有 watcher 自动清理。

### 入口与确认

- 右下角 CanvasControls 加「清除空目录」按钮。
- 点击弹确认框：**列出将删目录清单**（名称 + 路径，超过 8 条折叠为计数）；确认后执行。
- 结果 toast：成功「已清除 N 个空目录」；无可清目录时提示并不弹确认框。
- 只含书签或非空混合内容的目录永远不会出现在清单里。

---

## 四、错误处理

- B2 改造：无新增失败路径，全部复用现有乐观更新 + 回滚 + toast。
- 搜索：只读 + 视口快照恢复，无失败路径。
- 清除空目录：单棵失败即停止本轮并 toast（已删的不回滚），复用 deleteDirectory 的回滚语义。

## 五、测试

### 单测（vitest，纯逻辑层）

- `collectEmptyDirs`：叶子空 / 全空子目录级联 / 混合内容不清 / 根与直接子级豁免 / 最外层集合正确。
- `dirSlotToApiIndex`：有目录 / 无目录 / 书签夹目录各形态。
- `searchBookmarks`：标题命中 / URL 命中 / 大小写不敏感 / 空查询 / DFS 序。
- `bookmarkSlotToApiIndex` 无书签落表尾的边界修正。
- 现有 109 测不回归（getter 未删，签名未变）。

### 手动验证（dev 加载扩展）

- 拖书签跨文件夹行：插入线位置与松手结果一致（原始 index 恒等）。
- 拖文件夹行：同表重排、跨表移动、禁入自身/后代表体。
- 侧边栏与画布同序；+书签/+目录落点符合新语义。
- 搜索：Ctrl+F、实时定位、↑/↓、Enter/Esc、视口恢复、无结果。
- 清除空目录：清单确认、级联收空壳、书签目录不受影响、toast 计数。
