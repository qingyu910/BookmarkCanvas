# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

BookmarkCanvas 是一个 MV3 Chrome 扩展（书签画布）：所有书签目录平铺为画布上的表格，支持拖拽整理、连通性检测、删除。技术栈为 Vue 3 + Pinia + TypeScript，构建工具是 extension.js 4.x（rspack，`extension dev/build` 命令）。

需求可追溯性是本项目约定：`requirements.md` 按功能域编号（A1~G4），源码注释中大量引用这些编号（如 `// C3`、`// F2`）。改动时保持注释中的编号引用，新功能对照需求域编号标注。

## 常用命令

```bash
npm run dev          # extension.js 开发模式
npm run build        # 产出 dist/chromium/
npm run typecheck    # vue-tsc 类型检查（必须单独跑：extension.js 构建不做类型检查）
npm test             # vitest 单测（一次性）
npm run test:watch   # vitest watch
npm run e2e          # Playwright 烟囱测试
```

- 单测跑单个文件：`npx vitest run tests/unit/layout.test.ts`；按用例名：`npx vitest run -t "用例名片段"`
- e2e 前置：先 `npm run build`（smoke 用例加载 `dist/chromium`，dist 不存在会 skip）；需系统安装 Chromium，且必须 headed 模式（MV3 service worker 限制），必须用持久化上下文加载扩展
- Chrome 手动加载：`chrome://extensions` → 开发者模式 → 加载已解压 → 选 `dist/chromium`

## 架构

### 三个入口

1. **popup**（`src/popup/`）：仅入口，显示书签总数，`chrome.tabs.create` 打开画布页后关闭自身。
2. **画布页**（`pages/canvas/`）：全屏单页，是绝大部分逻辑所在。构建产物路径为 `pages/canvas.html`，打开必须用 `chrome.runtime.getURL('pages/canvas.html')`。extension.js 约定：`pages/` 下的 html 自动成为构建入口。

> 注：项目无 background service worker。连通性检测在画布页直接 fetch（见下「易踩的坑」），曾有的 `fb:check-url` 消息通道已删除。

### 画布页布局

`CanvasStage.vue` 根为 `.stage-wrap`（flex 行容器），左 `Sidebar`、右 `.stage`（pan/zoom 面，`flex:1`）。`.stage` 是 pan/zoom 事件绑定目标（`useCanvasTransform` 的 `rootEl`），侧边栏在其外，故侧边栏内交互不会触发画布平移。定位（侧边栏单击/搜索命中）复用 `transform.centerOn`，书签定位还会经 `expandAncestors` 展开树并经 `highlightBookmarkId` 通道（`CanvasStage → DirectoryTable → BookmarkRow`）闪烁目标行。搜索框 `SearchBox` 挂在 `.stage-wrap` 内（Ctrl+F 唤起），清除空目录按钮在 `CanvasControls`、确认清单复用 `.modal` 样式。

### 侧边栏（书签树）

`Sidebar.vue`（外壳，调宽/折叠/拖拽窗口监听）+ `SidebarTreeNode.vue`（递归目录节点，含书签叶子行）+ `useSidebarDrag` composable。状态在 `useSidebarStore`（`fb_sidebar`：width/collapsed/expandedDirIds；展开语义为**显式展开集合**，未列出默认收起，首次/旧版迁移默认展开第一级，`initExpansion` 须在 `bookmarks.load()` 之后调用）。树内拖拽是独立于画布拖拽的第二套 pointer DnD：落点两种——插入槽（`.tree-slot`，携带 `data-slot-index` 统一 childIds 位置）和拖入目录（`data-dir-drop`）。目录拖拽做环检测（`bookmarks.descendantDirIds`，不可拖入自身/后代）。树节点操作（改名/删除/移动）全部委托 store 高层 action（`renameDirectory`/`deleteDirectory`/`moveBookmark`/`moveDirectory` 等），不直接调 `chrome.bookmarks.*`。

### 分层

- `src/lib/`：纯逻辑（tree / layout / connectivity / storage / trash / cleanup / search / dedupe / io / dragGuard / icons），外部依赖（fetch、rng、DOMParser）一律参数注入。
- `src/stores/`：Pinia stores，编排 lib 与 chrome API。
- `pages/canvas/components/` + `composables/`：渲染与交互。`CanvasStage.vue` 是事件汇合点（窗口级 pointer 监听在这里挂载）。

### 核心数据流（改动前务必理解）

**书签数据 = 统一树 + 双通道更新**。`useBookmarksStore` 持有 `flattenTree` 产出的统一结构（`nodes` / `childIds` 两张表；书签与目录共用 `BookmarkNode`，`url == null` 即目录；`childIds` 保留 chrome 原始混合顺序，其下标 = chrome API 统一 index）。渲染顺序 = childIds 原始混合顺序（B2 新语义，表格与侧边栏同序）；`childBookmarks`/`childSubdirs` 仅用于统计/布局/批量检测，不决定渲染顺序。所有变更走两条通道：
- 乐观更新 + 失败回滚：封装在 store 高层 action 内（`moveBookmark/moveDirectory/editBookmark/renameDirectory/deleteBookmark/deleteDirectory/createBookmark/createDirectory`），**组件只调 action，不直接碰 chrome.bookmarks.***；
- 事件对账（`reconcile*`）：画布打开期间监听 `chrome.bookmarks.onCreated/onMoved/onRemoved/onChanged`，**以事件 payload 为准、幂等**。写新的变更逻辑时必须保证两条通道幂等不冲突。

**拖拽提交**：`useDragAndDrop.commitRowMove` / `useSidebarDrag.commit` 只负责把显示落点换算为统一 childIds 位置（store 提供 `bookmarkSlotToApiIndex`/`rawChildren` 辅助），再委托 `moveBookmark/moveDirectory`。同目录后移时目标 index 减一的修正在 action 内部完成。画布内目录拖拽（C6）入口为表格内的子目录行（SubdirRow，文件夹行）——拖动它即发起 `onDirPointerDown`（与拖书签行 `onRowPointerDown` 同构），落点命中别的表体即 `moveDirectory` 追加为子目录（`rawChildren.length`），环检测复用 `bookmarks.descendantDirIds`；落侧边栏复用 `sidebarDrag.hitTest/commit`（source.kind='dir'）。顶层目录（根的直接子目录）在画布上独立成表、不在任何表内的 SubdirRow 中，无法用此方式拖动，其归属移动走侧边栏。

**坐标体系**：单一 transform 容器 `translate(tx,ty) scale(s)`，表格绝对定位，位置存的是**内容坐标**。屏幕→内容换算统一走 `useCanvasTransform.toContent`，勿手算。布局常量（`TABLE_WIDTH=320` 等）定义在 `src/lib/layout.ts`，与组件尺寸约定保持一致（B3）。表格层级为 positions 条目上的可选 `z`（`layout.bringToFront` 纯函数 + positions store 的 `raiseTable`；入口两处：DirectoryTable 根节点捕获阶段 pointerdown、侧边栏定位 onLocateDir/onLocateBookmark；`moveTable` 保留 z，重新布局/打乱会重置）。

**持久化**：`chrome.storage.local`，键 `fb_positions` / `fb_viewport` / `fb_theme` / `fb_skip_delete_confirm`（见 `src/lib/storage.ts` 的 `StorageKeys`），写入统一 400ms 去抖。读写失败降级内存态（`console.warn`，不抛错）——保持这个约定，不要在存储路径上加会抛出的代码。

### 易踩的坑

- **连通性检测在画布页直接 fetch，不走 background**：MV3 给扩展页面授予 `host_permissions` 跨域 fetch 权限，能读取所有响应头；background SW 在长 fetch 期间可能被 Chrome 终止导致 `sendMessage` 回调永不触发。项目已不保留 background service worker（旧的 `fb:check-url` 消息通道已删除）；不要"顺手"加回消息往返。
- **行内按钮（连通性/删除）可点击而不触发拖拽**：靠组件在 `pointerdown` 时 `stopPropagation`（C4）+ 4px 拖拽阈值 + `dragGuard` 吞掉拖拽结束后的补发 click。三者缺一会导致按钮误触发拖拽或拖拽后误触发点击。
- **图标是 FontAwesome SVG 内联图标**（`src/lib/icons.ts` 集中定义 `ICONS` 常量表，值为 `IconDefinition`，界面统一引用）：`pages/canvas/main.ts` 全局注册 `<FontAwesomeIcon>` 组件，模板里 `<FontAwesomeIcon :icon="ICONS.X" />`。SVG 为 `1em` + `fill: currentColor`，尺寸随容器 `font-size`、颜色随主题自动适配；`.spin`/`.chevron` 等旋转动画作用在包裹元素上，勿移到图标本身。纯图标按钮必须同时给 `:title` 与 `:aria-label`（SVG 自带 `aria-hidden="true"`，可访问名不能只靠 title 回退），表达式保持一致。新增图标从 `@fortawesome/free-solid-svg-icons` 具名导入（v6+ 命名，如 `faMagnifyingGlassPlus`），并在 `tests/unit/icons.test.ts` 的键清单中登记（含槽位图标唯一性检查，同一图标不得被两个槽位复用）。
- **`scripts/` 是 extension.js 保留目录**：与 `pages/` 一样，其中的脚本文件会被自动当作扩展入口编译（`public/` 则是原样拷贝进产物）。Node 工具脚本（如打包脚本 `tools/pack.mjs`）不要放进 `scripts/`/`pages/`/`public/`，否则构建会报 swc 语法错。
- **样式写在页面目录的 `styles.css`**（如 `pages/canvas/styles.css`），不用 SFC `<style>` 块（与构建链不兼容，沿用现状）。主题切换靠 `<html data-theme="...">` + CSS 变量。
- 需求中明确不做（v1 非目标）：后台批量探测、跨设备同步、子目录整夹拖拽、触屏优化。（注：画布内新建目录/书签 F5、画布内目录拖拽 C6、搜索书签 I 域、清除空目录 J 域、去重 K 域、导入导出 L 域已纳入实现；视口虚拟化原列非目标，后因 103 表规模性能问题已在 CanvasStage 实现，见 requirements.md M 域）

### 去重与导入导出（K/L 域）

- `src/lib/dedupe.ts`：URL 归一（NFKC/trim/http-https 统一/host 小写/去尾斜杠）+ 全树重复分组，纯函数；`src/lib/io/`：Netscape HTML 与 JSON 快照的导出/导入解析（DOMParser 注入式）。**K1 归一规则是去重与导入重复预检的唯一标准**（`normalizeUrl`），两处共用同一函数，不得各写一套。
- 去重视图（`DedupeView.vue`，复用 trash-overlay 骨架）删除走 `bookmarks.deleteBookmark`，天然进回收站可恢复；导入执行（`io` store `runImport`）逐棵 `chrome.bookmarks.create`，不做逐条乐观更新，以 onCreated 事件对账为准，新目录画布位置由 App 的 directoryIds watcher 自动补槽（F2）。
- tree.ts 的 `BookmarkNode.dateAdded`（chrome API 自带，缺失容错为 0）供「保留最新」策略与导出使用；测试手写构造 BookmarkNode 时需补该字段。

## 测试约定

- 单测覆盖 `src/lib/` 纯逻辑（layout / storage / connectivity / tree / trash / cleanup / search / dedupe / io / icons / dragGuard）+ store 层（bookmarks actions/reconcile、io、dedupe，`chrome.*` 以 mock 注入，见 `tests/unit/setup.ts`），node 环境，无 DOM。新增纯逻辑函数应可通过依赖注入测试。
- e2e 仅一条烟囱（打开画布见到表格）；`tests/e2e/debug-drag.ts` 是调试脚本不是用例（Playwright 只收 `*.spec.ts`）。
