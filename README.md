# BookmarkCanvas

书签画布 Chrome 扩展：所有书签目录平铺为画布上的表格，支持拖拽整理、连通性检测、删除。
需求对照见 `requirements.md`（A~H 各域编号在源码注释中标注）。

## 预览

![画布预览](docs/preview.png)

> 暗色主题下的主画布：目录表格平铺 + 侧边栏目录树 + 行级连通性状态（绿=可达 / 橙=重定向 / 红=失效）+ 行悬停信息卡。

## 开发

```bash
npm install
npm run dev        # extension.js 开发模式，自动加载到 Chrome
npm run build      # 产出 dist/chromium/（extension build）
npm run typecheck  # vue-tsc 类型检查（extension.js 4.x 用 rspack 编译，不查类型，需单独跑）
```

Chrome 中加载：`chrome://extensions` -> 开发者模式 -> 加载已解压的扩展程序 -> 选择 `dist/chromium`。

## 结构

```
manifest.json               MV3：popup 入口 / 权限（无 background）
src/
  popup/                    A1：入口按钮 + 书签总数
  lib/                      纯逻辑：tree / layout / storage / connectivity / trash / cleanup / search / dedupe / io / dragGuard / icons
  stores/                   Pinia：bookmarks / positions / viewport / connectivity / trash / sidebar / theme / locale / settings / toast / dedupe / io
  i18n/                     vue-i18n（zh-CN / zh-TW / en / ja / ko）
pages/
  canvas/                   A2：全屏画布页（extension.js 约定：pages/ 下的 html 自动构建）
    composables/
      useCanvasTransform.ts A3/A4/A6：Ctrl+滚轮光标锚点缩放、滚轮/双指平移、空白拖拽平移
      useDragAndDrop.ts     C 域：拖表头移表 / 拖行移书签（插入线 + 高亮）
      useSidebarDrag.ts     侧边栏树内拖拽（落点槽 + 拖入目录 + 环检测）
    components/
      CanvasStage.vue       transform 容器 + 事件汇合
      Sidebar.vue           侧边栏外壳（调宽 / 折叠）
      SidebarTreeNode.vue   递归目录节点 + 书签叶行
      DirectoryTable.vue    B 域：目录表
      BookmarkRow.vue       B4/D/E1：书签行
      SubdirRow.vue         B5：子目录行（点击定位）
      CanvasControls.vue    A5：右下角控件（主题/语言/去重/导入导出入口）
      ViewControls.vue      A5 拆分：视图控件（缩放/复位/适应/布局/打乱）
      SearchBox.vue         I 域：搜索框（Ctrl+F 唤起，实时定位/循环匹配）
      DedupeView.vue        K 域：去重全屏覆盖视图
      ImportPreviewModal.vue L 域：导入预览
      TrashView.vue         E 域：回收站全屏覆盖
      ToastHost.vue         G1/G2
tests/
  unit/                     vitest：layout / storage / connectivity / tree / trash / cleanup / search / dedupe / io / icons / dragGuard + store 层（bookmarks actions/reconcile、io、dedupe）
  e2e/                      Playwright 烟囱：打开画布见到表格
```

注意：画布页在构建产物中的路径为 `pages/canvas.html`，打开用
`chrome.runtime.getURL('pages/canvas.html')`。样式统一放在各页面目录的 `styles.css`（v1 构建链与
vue SFC `<style>` 块不兼容；4.x 未复测，沿用现状）。

## 测试

```bash
npm test        # vitest 单测
npm run build   # e2e 前置：需要 dist/
npm run e2e     # Playwright（需系统 Chromium，headed 模式）
```

## 行为要点

- 打开画布时拉全树（`getTree`）扁平化；期间监听 `onCreated/onMoved/onRemoved` 实时对账（以事件 payload 为准，幂等）
- 拖拽全部基于 pointer 事件；拖表头移动整表（持久化到 `fb_positions`），拖书签行走 `chrome.bookmarks.move`，失败 toast + 回滚
- 位置/视口读写失败自动降级内存态（`console.warn`），不阻塞使用
- 连通性逐条按点击触发，结果按 URL 会话内缓存，重开画布重新检测
