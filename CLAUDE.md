# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

FastBookmark 是一个 MV3 Chrome 扩展（书签画布）：所有书签目录平铺为画布上的表格，支持拖拽整理、连通性检测、删除。技术栈为 Vue 3 + Pinia + TypeScript，构建工具是 extension.js 4.x（rspack，`extension dev/build` 命令）。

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
2. **background service worker**（`src/background/index.ts`）：只处理 `fb:check-url` 消息（协议在 `src/lib/messaging.ts`）。
3. **画布页**（`pages/canvas/`）：全屏单页，是绝大部分逻辑所在。构建产物路径为 `pages/canvas.html`，打开必须用 `chrome.runtime.getURL('pages/canvas.html')`。extension.js 约定：`pages/` 下的 html 自动成为构建入口。

### 画布页布局

`CanvasStage.vue` 根为 `.stage-wrap`（flex 行容器），左 `Sidebar`、右 `.stage`（pan/zoom 面，`flex:1`）。`.stage` 是 pan/zoom 事件绑定目标（`useCanvasTransform` 的 `rootEl`），侧边栏在其外，故侧边栏内交互不会触发画布平移。定位（侧边栏单击）复用 `transform.centerOn`，书签定位还会经 `expandAncestors` 展开树并经 `highlightBookmarkId` 通道（`CanvasStage → DirectoryTable → BookmarkRow`）闪烁目标行。

### 侧边栏（书签树）

`Sidebar.vue`（外壳，调宽/折叠/拖拽窗口监听）+ `SidebarTreeNode.vue`（递归目录节点，含书签叶子行）+ `useSidebarDrag` composable。状态在 `useSidebarStore`（`fb_sidebar`：width/collapsed/collapsedDirIds）。树内拖拽是独立于画布拖拽的第二套 pointer DnD：落点两种——插入槽（`.tree-slot`，携带 `data-slot-index` 统一 childIds 位置）和拖入目录（`data-dir-drop`）。目录拖拽做环检测（`bookmarks.descendantDirIds`，不可拖入自身/后代）。树节点操作（改名/删除/移动）全部委托 store 高层 action（`renameDirectory`/`deleteDirectory`/`moveBookmark`/`moveDirectory` 等），不直接调 `chrome.bookmarks.*`。

### 分层

- `src/lib/`：纯逻辑（tree / layout / connectivity / storage / messaging / dragGuard），外部依赖（fetch、rng）一律参数注入，单测全部基于此层。
- `src/stores/`：Pinia stores，编排 lib 与 chrome API。
- `pages/canvas/components/` + `composables/`：渲染与交互。`CanvasStage.vue` 是事件汇合点（窗口级 pointer 监听在这里挂载）。

### 核心数据流（改动前务必理解）

**书签数据 = 统一树 + 双通道更新**。`useBookmarksStore` 持有 `flattenTree` 产出的统一结构（`nodes` / `childIds` 两张表；书签与目录共用 `BookmarkNode`，`url == null` 即目录；`childIds` 保留 chrome 原始混合顺序，其下标 = chrome API 统一 index）。组件依赖的 `childBookmarks`/`childSubdirs` 等 getter 由统一模型派生（B2「书签在前、子目录在后」只是派生规则）。所有变更走两条通道：
- 乐观更新 + 失败回滚：封装在 store 高层 action 内（`moveBookmark/moveDirectory/editBookmark/renameDirectory/deleteBookmark/deleteDirectory/createBookmark/createDirectory`），**组件只调 action，不直接碰 chrome.bookmarks.***；
- 事件对账（`reconcile*`）：画布打开期间监听 `chrome.bookmarks.onCreated/onMoved/onRemoved/onChanged`，**以事件 payload 为准、幂等**。写新的变更逻辑时必须保证两条通道幂等不冲突。

**拖拽提交**：`useDragAndDrop.commitRowMove` / `useSidebarDrag.commit` 只负责把显示落点换算为统一 childIds 位置（store 提供 `bookmarkSlotToApiIndex`/`rawChildren` 辅助），再委托 `moveBookmark/moveDirectory`。同目录后移时目标 index 减一的修正在 action 内部完成。

**坐标体系**：单一 transform 容器 `translate(tx,ty) scale(s)`，表格绝对定位，位置存的是**内容坐标**。屏幕→内容换算统一走 `useCanvasTransform.toContent`，勿手算。布局常量（`TABLE_WIDTH=320` 等）定义在 `src/lib/layout.ts`，与组件尺寸约定保持一致（B3）。

**持久化**：`chrome.storage.local`，键 `fb_positions` / `fb_viewport` / `fb_theme` / `fb_skip_delete_confirm`（见 `src/lib/storage.ts` 的 `StorageKeys`），写入统一 400ms 去抖。读写失败降级内存态（`console.warn`，不抛错）——保持这个约定，不要在存储路径上加会抛出的代码。

### 易踩的坑

- **连通性检测在画布页直接 fetch，不走 background**：MV3 给扩展页面授予 `host_permissions` 跨域 fetch 权限，而 background SW 在长 fetch 期间可能被 Chrome 终止导致 `sendMessage` 回调永不触发。background 的消息处理器保留但画布不使用它；不要"顺手"改回走消息往返。
- **行内按钮（连通性/删除）可点击而不触发拖拽**：靠组件在 `pointerdown` 时 `stopPropagation`（C4）+ 4px 拖拽阈值 + `dragGuard` 吞掉拖拽结束后的补发 click。三者缺一会导致按钮误触发拖拽或拖拽后误触发点击。
- **样式写在页面目录的 `styles.css`**（如 `pages/canvas/styles.css`），不用 SFC `<style>` 块（与构建链不兼容，沿用现状）。主题切换靠 `<html data-theme="...">` + CSS 变量。
- 需求中明确不做（v1 非目标）：视口虚拟化、后台批量探测、画布内新建目录、跨设备同步、子目录整夹拖拽、触屏优化。

## 测试约定

- 单测只覆盖 `src/lib/` 纯逻辑（layout / storage / connectivity / tree / cache-reactivity），node 环境，无 DOM。新增纯逻辑函数应可通过依赖注入测试。
- e2e 仅一条烟囱（打开画布见到表格）；`tests/e2e/debug-drag.ts` 是调试脚本不是用例（Playwright 只收 `*.spec.ts`）。
