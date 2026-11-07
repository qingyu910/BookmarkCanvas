# BookmarkCanvas

书签画布 Chrome 扩展（MV3）：把所有书签目录平铺为画布上的表格，像画板一样自由缩放、平移、拖拽整理，并支持连通性检测、回收站、去重、导入导出。

技术栈：Vue 3 + TypeScript + Pinia + vue-i18n，构建工具为 extension.js 4.x。

## 预览

![画布预览](docs/assets/preview.png)

> 暗色主题下的主画布：目录表格平铺 + 侧边栏目录树 + 行级连通性状态 + 行悬停信息卡。

## 功能说明

**画布浏览**
- 每个书签目录 = 一张表格，全部目录（含子目录）平铺在画布上，表体按 Chrome 原始保存顺序展示
- Ctrl+滚轮以光标为锚点缩放（触摸板捏合同效），滚轮/双指滑动平移，拖拽空白区域平移
- 目录位置与视口状态持久化，重开画布恢复原样；支持重新布局、随机打乱、适应内容
- 视口虚拟化：只渲染可视区域附近的表格，大规模书签（百表级）下依然流畅

**整理与编辑**
- 拖表头移动整表；拖行移动书签到任意表格（显示插入线与目标高亮）；拖侧边栏树节点调整目录层级（自带环检测，不可拖入自身/后代）
- 表内直接新建书签/子目录，支持改名、编辑、删除（二次确认可关闭）
- 一键级联清除空目录（带确认清单）
- 自定义右键菜单（分区富信息风格，替代浏览器原生菜单）：书签行（打开/编辑/检测/移动到目录/复制/删除，头部带对象预览与连通状态点）、目录表格（新建/批量检测/重命名/定位/删除）、画布空白（重新布局/打乱/适应/复位）、侧边栏树节点（定位/展开折叠/新建/重命名/删除）；右键拖拽平移画布不弹菜单

**连通性检测**
- 逐条点击检测，不走后台批量探测；2xx/3xx 可达、4xx/5xx 不可达、疑似 WAF 拦截标记为 uncertain
- 结果按 URL 会话内缓存，重开画布重新检测

**搜索**
- Ctrl+F 唤起顶部搜索框，标题/URL 实时匹配，自动展开祖先目录并居中定位，↑/↓ 循环切换，Esc 恢复搜索前视口

**回收站**
- 经画布删除的书签/目录先进入回收站，可一键恢复（原位置优先，否则回到书签栏根）
- TTL 可配置（默认 7 天）+ 容量 LRU 上限，过期自动清理

**去重**
- URL 归一化（协议统一、host 小写、去尾斜杠等）后精确匹配重复项
- 支持按「保留首个 / 保留最新」策略批量勾选删除，删除项可从回收站恢复

**导入导出**
- 导出 Chrome 兼容的 Netscape HTML 或 JSON 全量快照
- 导入前预览统计并对现有书签做重复预检，可跳过已存在项

**其他**
- 明暗主题切换；界面多语言（简体中文 / 繁体中文 / English / 日本語 / 한국어）
- 存储读写失败自动降级内存态，不阻塞使用

**Popup 快速取用面板**
- 随机 / 最近添加双 tab：默认随机，从全部书签中抽取 20 条，可「换一批」；「随机跳转」从当前 20 条里随机打开一条
- 搜索直达：打开即聚焦，标题/URL 实时匹配（复用画布搜索逻辑），↑↓ 循环选择，Enter 新标签 / Shift+Enter 新窗口 / Ctrl+Enter 后台标签，Esc 清空
- 固定书签区：popup 行尾或画布行右键「固定 / 取消固定」，固定顺序即展示顺序，popup 与画布实时同步（storage 对账）
- 最近添加：dateAdded 最新的 3 条（排除已固定）
- 行尾悬停操作：固定 / 复制 URL / 复制 Markdown 链接
- 快捷入口：打开画布 / 回收站 / 去重（带待处理数角标，直达对应视图）
- 全局快捷键 Alt+Shift+B（macOS ⌥⇧B）直达画布（可在 chrome://extensions/shortcuts 改绑；未使用 Chrome 保留的 Ctrl+Shift+B）

## 目录结构

```
manifest.json                 MV3 清单：popup 入口 / background SW（快捷键）/ commands / 权限（bookmarks、storage）+ 可选站点权限（连通性检测）
src/
  popup/                      扩展弹窗：随机 / 最近添加双 tab + 搜索直达 + 快捷入口 + 状态摘要
  background.ts               最小 background service worker：onCommand 打开画布
  lib/                        纯逻辑层（外部依赖一律参数注入，可独立单测）
    tree.ts                   全树扁平化（nodes / childIds 双表结构）+ 固定文件夹保护判定
    probe.ts                  探测策略（可选站点权限、内网地址拦截）
    rowWindow.ts              行级虚拟化窗口计算（纯函数，供超长目录裁剪）
    layout.ts                 画布布局常量与布局算法
    storage.ts                chrome.storage.local 读写（400ms 去抖）
    connectivity.ts           连通性检测（HEAD→GET 回退、WAF 判定）
    trash.ts                  回收站快照 / 恢复
    cleanup.ts                级联空目录判定
    search.ts                 搜索匹配
    dedupe.ts                 URL 归一化 + 重复分组
    pins.ts                   固定书签列表（归一 / 切换 / 树对账）
    sampling.ts               Fisher–Yates 部分洗牌（随机 tab 抽 20 条）
    io/                       Netscape HTML / JSON 导入导出解析
    dragGuard.ts              拖拽后误触点击防护
    icons.ts / iconThemes.ts  FontAwesome 图标常量与主题
  stores/                     Pinia 状态层（乐观更新 + chrome 事件对账）
    bookmarks / positions / viewport / connectivity / trash
    sidebar / theme / locale / settings / toast / dedupe / io / ctxMenu / pins
  i18n/                       vue-i18n 文案（zh-CN / zh-TW / en / ja / ko）
  components/                 FbIcon 图标组件
pages/
  canvas/                     全屏画布页（extension.js 约定：pages/ 下 html 自动成为构建入口）
    components/               CanvasStage（transform 容器 + 事件汇合）、DirectoryTable、
                              BookmarkRow、Sidebar、SidebarTreeNode、SearchBox、
                              TrashView、DedupeView、ImportPreviewModal、
                              CanvasControls、ViewControls、ToastHost、CtxMenu 等
    composables/              useCanvasTransform（缩放平移）、useDragAndDrop（画布拖拽）、
                              useSidebarDrag（树内拖拽）
tests/
  unit/                       vitest 单测：lib 纯逻辑 + store 层（chrome API mock 注入）
  integration/                集成测试
  e2e/                        Playwright 烟囱测试
tools/                        Node 工具脚本：gen-icons.mjs（扩展图标）、gen-icon-themes.mjs（图标主题数据，需联网）、pack.mjs（打包）
_locales/                     扩展名称/描述的多语言清单
icons/                        扩展图标
```

注意：画布页在构建产物中的路径为 `pages/canvas.html`，代码中打开须用
`chrome.runtime.getURL('pages/canvas.html')`。样式统一放在各页面目录的
`styles.css`（当前构建链与 vue SFC `<style>` 块不兼容）。

## 安装与运行

```bash
pnpm install
npm run dev        # 开发模式：监听源码变化并产出 dist/chromium/，自动重载
npm run build      # 生产构建：产出 dist/chromium/
npm run typecheck  # vue-tsc 类型检查（extension.js 编译不查类型，需单独跑）
```

**加载到 Chrome**：打开 `chrome://extensions` → 开启「开发者模式」→「加载已解压的扩展程序」→ 选择 `dist/chromium` 目录。点击工具栏弹窗中的按钮即可打开画布页。

## 开发约定

- 包管理器统一 pnpm（`package.json.packageManager`），不要提交 npm 锁文件。
- 提交前跑：`pnpm run lint && pnpm run typecheck && pnpm test`。
- 改动图标主题数据后运行 `node tools/gen-icon-themes.mjs` 并提交生成结果。
- 新增文案必须同时更新 5 个 locale（`tests/unit/i18n-parity.test.ts` 会校验键与占位符）。

## 测试

```bash
pnpm test               # vitest 单测（一次性）
pnpm run test:coverage  # 单测 + 覆盖率（门槛 lines 50 / functions 60）
pnpm run lint           # ESLint（TypeScript + Vue）
pnpm run format:check   # Prettier 格式校验
pnpm run build        # e2e 前置：需要 dist/chromium/
pnpm run e2e          # Playwright 烟囱测试（需系统安装 Chromium，headed 模式）
```

## 打包发布

```bash
npm run pack         # tools/pack.mjs：将 dist 打包为可分发的 zip
```

## 隐私与第三方许可

- 隐私说明见 [PRIVACY.md](PRIVACY.md)：完全本地运行，书签数据不上传。
- 连通性检测按域名申请可选权限，且默认跳过内网/本机地址。
- 第三方图标与依赖许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

## 许可证

[MIT](LICENSE)
