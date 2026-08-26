# BookmarkCanvas 图标统一单色化设计

日期：2026-08-25
状态：已批准（用户确认逐槽位选字 + 集中常量表方案）

## 1. 背景与目标

项目 UI 图标目前是文字符号与彩色 emoji 混杂（✏️ 🗑 📁 🎲 🔔 ⚡ 等在
Windows 上渲染为彩色图形），风格花哨且与单色界面不协调。

目标：全部约 16 处图标统一为**单色 Unicode 文本符号**——

- 颜色继承 `currentColor`，自动适配现有浅色/深色主题，无需任何样式改动
- 零新增资源（无字体文件、无 SVG、无网络依赖），符合 MV3 扩展的离线约束
- 风格统一、不花哨

原方案「从 iconfont.cn 获取图标」已放弃：该站搜索/下载接口需登录态，
且引入字体文件徒增复杂度。

## 2. 非目标

- 不改任何按钮的交互逻辑、事件处理、提示文案（`title` 属性）
- 不改样式文件（单色符号的颜色/尺寸/旋转动画沿用现状）
- 不做自绘 SVG / 图标组件封装（当前无此需要，YAGNI）

## 3. 最终图标决策

用户通过视觉伴侣逐槽位选定（推荐项被点击确认，或无点击视为采纳推荐；
备选被点击则以备选为准）。

| 槽位 | 现状 | 定为 | 说明 |
|---|---|---|---|
| 放大 | ＋ | ＋ | 保持 |
| 缩小 | － | － | 保持 |
| 复位 | ⌂ | ⌂ | 保持 |
| 适应内容 | ⛶ | **◱** | 用户改选 ◱ |
| 重新布局 | ▦ | **⊞** | 用户改选九宫格 |
| 随机打乱 | 🎲 | **⤨** | 彩色骰子换为乱序箭头 |
| 删除确认开关 | 🔔 / 🔕 | **⊙ / ⊘** | 开=⊙（需确认），关=⊘（直接删） |
| 主题切换 | ☀ / ☾ | **☀︎ / ☾** | ☀ 附加 VS15（U+FE0E）强制单色 |
| 批量检测 | ⚡ | **⚡︎** | 附加 VS15 强制单色 |
| 重命名目录 | ✏️ | **✎** | 单色铅笔 |
| 编辑书签 | ✏️ | **✎** | 与重命名同符 |
| 删除目录 | 🗑 | **✕** | 与「不可达」「取消」同符，用户已知晓并接受 |
| 删除书签 | 🗑 | **✕** | 同上 |
| 连通性-未检测 | ? | **◌** | 虚线圆=待办 |
| 连通性-检测中 | ⟳ | ⟳ | 保持，CSS spin 动画不变 |
| 连通性-可达 | ● | ● | 保持（绿色由现有 CSS） |
| 连通性-不可达 | ✕ | ✕ | 保持 |
| 重定向 / 域名迁移 | ↪ / ⇄ | ↪ / ⇄ | 保持 |
| 保存 / 取消编辑 | ✓ / ✕ | ✓ / ✕ | 保持 |
| 子目录 | 📁 | **🗀** | U+1F5C0 单色文件夹；用户浏览器预览确认无缺字 |

## 4. 实现方案：集中常量表

新建 `src/lib/icons.ts`，所有符号收敛为具名常量。理由：

1. ⚡︎ / ☀︎ 中的 VS15（U+FE0E）是**不可见字符**，直接写在模板里极易被误删；
   集中在常量文件并加注释与守护测试可防回归
2. ⊘ ⊙ ◱ ⊞ 等符号本身无语义，常量名即文档
3. 后续再换图标只改一处

```ts
/**
 * 图标常量：统一单色 Unicode 文本符号，颜色继承 currentColor。
 * 注意：CHECK_ALL / THEME_LIGHT 含不可见的 VS15（U+FE0E）强制单色字符，勿删。
 */
export const ICONS = {
  ZOOM_IN: '＋',
  ZOOM_OUT: '－',
  RESET: '⌂',
  FIT: '◱',
  RELAYOUT: '⊞',
  SHUFFLE: '⤨',
  CONFIRM_ON: '⊙',   // 删除确认：开（需确认）
  CONFIRM_OFF: '⊘',  // 删除确认：关（直接删）
  THEME_LIGHT: '☀︎', // ☀ + U+FE0E
  THEME_DARK: '☾',
  CHECK_ALL: '⚡︎',   // ⚡ + U+FE0E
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

## 5. 文件改动清单

仅字面量替换，无逻辑变更。各组件 `<script setup>` 内 `import { ICONS } from '.../src/lib/icons'`。

| 文件 | 改动 |
|---|---|
| `src/lib/icons.ts` | 新建 |
| `pages/canvas/components/CanvasControls.vue` | ＋ － ⌂ ⛶ ▦ 🎲 → 对应常量；`🔕/🔔` → `skipDeleteConfirm ? ICONS.CONFIRM_OFF : ICONS.CONFIRM_ON`；`☀/☾` → `theme === 'dark' ? ICONS.THEME_LIGHT : ICONS.THEME_DARK` |
| `pages/canvas/components/DirectoryTable.vue` | `{{ batchChecking ? '⟳' : '⚡' }}` → `{{ batchChecking ? ICONS.STATUS_CHECKING : ICONS.CHECK_ALL }}`（`spin` class 保留）；✏️ → `ICONS.EDIT`；🗑 → `ICONS.DELETE` |
| `pages/canvas/components/BookmarkRow.vue` | `statusIcon` 四态映射与 `checkIcon` 的 ↪ ⇄ 改引用常量；✏️ → EDIT；✓ → SAVE；✕ → CANCEL；🗑 → DELETE |
| `pages/canvas/components/SubdirRow.vue` | 📁 → `ICONS.FOLDER` |
| `src/popup/App.vue` | 无图标，不改 |

## 6. 细节规则

- **删除确认开关语义**：`skipDeleteConfirm === true`（免确认）显示 ⊘；
  `false`（需确认）显示 ⊙。按钮 `title` 文案维持现状。
- **检测中转圈**：`⟳` 沿用现有 `.spin` CSS 动画，作用元素不变。
- **VS15**：仅用于 ☀ 与 ⚡ 两个默认按 emoji 彩色渲染的字符；
  其余所选符号本身即文本呈现，无需 VS15。

## 7. 测试

新增 `tests/unit/icons.test.ts`：

- `ICONS.CHECK_ALL` 与 `ICONS.THEME_LIGHT` 以 VS15（Unicode 转义写作 `'\uFE0E'`）结尾，防止不可见字符在后续编辑中被误删
- 所有常量值为非空字符串

## 8. 验证与风险

验证（按用户全局偏好：不主动编译运行，以重读代码为准）：

- 改后重读 5 个改动文件及其调用处，确认引用正确、无遗漏旧字符
- `npm run typecheck` 覆盖 `src/`（icons.ts 与守护测试在覆盖范围内），是否执行由用户决定
- 视觉效果（控件栏/表头/行按钮，深浅两主题）需在 Chrome 实际查看——
  完成时标注「未验证」并给出验证步骤

风险：

- `✕` 一符三用（删除/取消/不可达）：用户已知晓并接受，上下文不同可区分
- ⚡︎ / ☀︎ 的 VS15 在个别平台可能不被支持而仍彩色渲染：用户已在
  本机浏览器预览中确认渲染正常；若未来异常可回退为 ϟ / ◐
- 🗀（U+1F5C0）字体覆盖：同上，预览已确认；若换环境出现方框可回退 📁

## 9. 决策记录

| 决策点 | 结论 |
|---|---|
| 图标来源 | 放弃 iconfont.cn（需登录态、引字体文件得不偿失），改用 Unicode 单色符号 |
| 替换范围 | 全部约 16 处统一重选（现状已素净的经确认后保留） |
| 落码方式 | 集中常量表 `src/lib/icons.ts`，不做组件封装 |
| 具体选字 | 见第 3 节，逐槽位经视觉伴侣点选确认 |
