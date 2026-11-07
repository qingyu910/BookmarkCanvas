# Changelog

## [Unreleased]

### Fixed

- **画布页空白/白屏**：pnpm 符号链接布局导致 extension.js 的 vue-loader 模块归一化失败，
  产物出现自引用导出（`A: () => i.A`），运行时栈溢出。改为 `nodeLinker: hoisted` 后修复。
- 书签 URL 写入白名单：拒绝 `javascript:` / `data:` 等危险协议。
- 回收站「原父目录已删除」时恢复到**书签栏**（此前错误回落到根节点 `'0'`，Chrome 禁止向根添加条目，恢复必然失败）。
- 保护浏览器固定文件夹：书签栏 / 其他书签 / 受管目录不再允许改名、移动、删除，也不能作为拖拽落点。
- 删除失败不再重置整张画布布局（删除进行中跳过位置剪枝）。
- 回收站重建中途失败会逆序删除已创建节点，重试不再产生重复子树。
- 编辑态右键恢复原生粘贴菜单（此前会冒泡触发自定义菜单）。
- 修复右键菜单首次打开时引用未初始化状态的问题。

### Added

- 固定书签跨页面双向同步（画布页也监听 `storage.onChanged`）。
- 右键菜单键盘导航：↑↓ 循环、Enter 执行、→ 展开子菜单、Esc 逐层关闭。
- 超长目录折叠：千级书签目录默认渲染前 60 项，底部「展开全部」按需挂载。
- 侧边栏单条删除改为自定义确认弹窗（替换 `window.confirm`）。
- i18n 键与占位符一致性测试；行级窗口计算模块 `rowWindow.ts`。
- ESLint + Prettier 配置、覆盖率脚本、GitHub Actions CI。
- `PRIVACY.md`、`THIRD-PARTY-NOTICES.md`。

### Changed

- 依赖升级：Vue 3.5.45、vue-i18n 11.4.18、extension.js 4.1.39、Vitest 4.1.12；生产依赖审计漏洞清零。
- 包管理器统一为 pnpm，移除 `package-lock.json`。
- 站点权限改为按需申请（`optional_host_permissions`），内网/本机地址默认不探测。
- 批量连通性检测并发上限 6，结果提示跳过数。
- 全局快捷键由 `Ctrl+Shift+B`（与 Chrome 内置冲突）改为 `Alt+Shift+B`。

## [1.2.0]

- popup 快速取用面板、自定义右键菜单、去重与导入导出、多图标主题、专注模式。
