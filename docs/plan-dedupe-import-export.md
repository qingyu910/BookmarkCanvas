# 计划：去重检测（K 域）+ 导入导出（L 域）

> 状态：已实施完成（2026-09-25）。typecheck 全绿，vitest 101 用例全过，dist/chromium 构建成功。
> 决策：去重用「URL 归一精确匹配」；导出 HTML + JSON 双格式；导入落书签栏根、先预览、重复项可选择跳过。

## K. 去重检测

- **K1** 匹配规则：URL 归一化后精确匹配。归一化 = NFKC + trim + 协议统一（http/https 不区分）+ 去尾部斜杠。不做 hash/参数剥离，不做标题/模糊匹配（v1 从简，误判最少）
- **K2** 纯函数 `src/lib/dedupe.ts`：`normalizeUrl(url)` + `findDuplicates(tree)` → 按归一 URL 分组，组内按 DFS 先序，每组给出全部成员与所在路径
- **K3** 保留策略：视图内可切换「保留首个（DFS 序）/ 保留最新（dateAdded）」；切换即按新策略重置各组默认勾选
- **K4** 入口与流程（对齐回收站交互）：画布控件新增「去重」入口按钮 → 进入全屏去重覆盖视图（同 TrashView 模式）→ 视图内点击「开始检测」按钮触发全树扫描 → 列出重复项；进入时不自动扫描，v1 仅全树扫描
- **K5** 删除通道：复用 `deleteBookmark` action（乐观更新 + 回收站 capture + 失败回滚）——去重删除天然可从回收站恢复（E3 语义）
- **K6** 结果列表与勾选：
  - 重复组卡片化展示：每组列出全部成员（标题 / URL / 所在目录路径），标记本组的「保留项」
  - 勾选模型：每组保留项固定不可勾选，**其余成员默认勾选**（即"批量选中非第一项"），可手动增减
  - 快捷操作（全局工具条）：按策略重置选择 / 全选待删 / 清空选择 / 保留策略切换 / 「删除选中（N 项）」
  - 快捷操作（组内）：「保留此项」——把保留项切换到该行，原保留项自动加入待删勾选
  - 删除后实时从结果中移除该行，组内只剩一项时整组收起；底部显示本轮已删计数与 toast 汇总

## L. 导入导出

- **L1** 导出 Netscape HTML：`src/lib/io/export.ts` 生成 Chrome 兼容的书签 HTML（可直接导入 Chrome/Edge/Firefox 书签管理器）；导出用 Blob + `<a download>`，画布页内即可，无需 downloads 权限
- **L2** 导出 JSON：带 `version` 字段的树快照（目录 + 书签 + 顺序 + dateAdded），留作高保真备份格式
- **L3** 导入解析：`src/lib/io/import.ts`，Netscape HTML 用 DOMParser 解析（DOMParser 参数注入，保持纯逻辑可测）；JSON 按 version 校验
- **L4** 导入预览弹窗：解析后先展示统计（目录数 / 书签数），并**对现有书签树做重复检测**（复用 K2 的 `normalizeUrl`），列出与现有书签重复的条目计数；提供「跳过已存在的书签」开关（默认开启，可关闭选择全部导入）
- **L5** 导入落点：书签栏根（`rootId` 的书签栏子节点），保持文件内原有目录结构与顺序，不新建包裹文件夹
- **L6** 执行通道：DFS 逐棵 `chrome.bookmarks.create`（复用 E4 回收站恢复的重建模式）；分批执行（每批让出主线程）+ 进度显示；不做逐条乐观更新，以 `onCreated` 事件对账为准（F4 双通道约定）
- **L7** 新目录布局：导入产生的新目录按 F2 的「就近 / 下一空槽」自动分配画布位置
- **L8** 失败处理：单棵 create 失败记录并继续，结束后 toast 汇总（成功数 / 跳过重复数 / 失败数）

## 实施步骤

| # | 任务 | 产出 |
|---|------|------|
| 1 | `tree.ts` 扩展：`flattenTree` 携带 `dateAdded`，同步更新受影响单测 | tree.ts + tests |
| 2 | `src/lib/dedupe.ts` 纯函数 + 单测 | dedupe.test.ts |
| 3 | `src/lib/io/export.ts`（HTML + JSON）+ 单测 | io/export.test.ts |
| 4 | `src/lib/io/import.ts`（解析 + 校验 + 重复预检）+ 单测 | io/import.test.ts |
| 5 | store 编排：去重扫描/删除、导入执行（分批 + 进度 + 对账确认）、导出触发 | bookmarks store 扩展或新 io store |
| 6 | UI：去重覆盖视图（检测按钮 + 组卡片 + 批量勾选 + 快捷操作条）、导入导出控件菜单入口、导入预览弹窗 | DedupeView / ImportPreview 组件 |
| 7 | i18n 五语言（zh-CN/zh-TW/en/ja/ko）+ 新图标登记 `icons.test.ts` 键清单 | locales × 5 |
| 8 | 文档：requirements.md 追加 K/L 域；CLAUDE.md 补充说明 | 文档 |
| 9 | 验证：`npm run typecheck` + `npm test` + e2e 烟囱 | 全绿 |

## 风险与对策

- **大量导入逐条 create 慢**：分批（如每 20 棵让出一帧）+ 进度条；chrome.bookmarks.create 本身是串行 API，无法真正并行
- **导入期间 onCreated 事件风暴**：对账逻辑已幂等，重点确认性能（store 更新为 O(事件数)，预期可接受）
- **dateAdded 扩展波及面**：仅 flattenTree 与其测试，无渲染层依赖
- **JSON 导入防呆**：version 不符 / 结构非法时明确报错，不落库
