# BookmarkCanvas 需求列表(v1)

> 整理自《2026-08-24 BookmarkCanvas 设计规格》,按功能域分组,编号可作对照实现的 checklist。
> 状态:已批准,实现完成(截至 2026-08-27,A~H 域及 i18n/主题/回收站均已落地)。后续迭代:I 搜索、J 整理、K 去重、L 导入导出、M 性能(视口虚拟化)已补充落地。

## A. 入口与画布

- **A1** popup 仅作入口:一个「打开书签画布」按钮(`chrome.tabs.create` 新标签页打开画布)+ 书签总数显示
- **A2** 画布页全屏(`100vw×100vh`,overflow hidden),不在 popup 内渲染
- **A3** 画布可缩放:Ctrl+滚轮缩放(触摸板捏合同效),以光标为锚点,范围 0.2x~3x;普通滚轮/触摸板双指滑动为平移
- **A4** 画布可平移:拖拽空白区域
- **A5** 右下角控件:放大 / 缩小 / 复位 / 适应内容 / 重新布局 / 随机打乱(洗牌按列分配,列内按真实表高堆叠,不叠加) / 主题切换 / 删除确认开关 / 语言切换
- **A6** 实现:单个 transform 容器(`translate + scale`)承载所有表格,表格绝对定位

## B. 目录表格

- **B1** 每个书签目录 = 一张表格,所有目录(含子目录)平铺在画布上
- **B2** 表体按 **chrome 原始保存顺序**展示（书签与子目录混合，= childIds 原始顺序）；侧边栏树同序
- **B3** 表头 = 目录名 + 父路径,兼作整表拖拽手柄;表宽约 320px
- **B4** 书签行:标题 + URL(限宽截断,悬浮显示完整链接)+ 连通性按钮 + 删除按钮
- **B5** 子目录行:文件夹名 + 路径;**点击平移画布到该子目录表**(视口居中);不可拖拽、不展开内容

## C. 拖拽(pointer 事件统一实现)

- **C1** 拖表头 -> 移动整张表,写入 `fb_positions` 并持久化;表头不是落点目标
- **C2** 拖行体 -> 移动书签,落点为任意表体(含本表重排);拖拽中高亮目标表 + 显示插入线
- **C3** 松手后调真实 `chrome.bookmarks.move(id, {parentId, index})`,store 同步更新
- **C4** 连通性按钮、删除按钮是点击目标,不触发拖拽
- **C5** 冲突对账:乐观更新 store,`onMoved` 事件回包后以事件 payload 为准幂等对账
- **C6** 拖表格内的子目录行(文件夹行) -> 改变该子目录父级归属,落点为别的表体(追加为子目录)或侧边栏树;自带环检测(不可拖入自身/后代),委托 `moveDirectory`。顶层目录(根下直接子目录)无对应行,走侧边栏拖拽

## D. 连通性检测

- **D1** 逐条按点击触发,不做后台批量探测
- **D2** 画布页直接执行(不走 background):`HEAD` fetch(~8s 超时)失败/非 2xx 回退 `GET`,redirect: follow。MV3 的 host_permissions 授予扩展页面跨域 fetch 权限且能读取全部响应头;background service worker 在长 fetch 期间可能被 Chrome 终止,导致消息回调永不触发,故不走消息往返
- **D3** 判定:2xx/3xx -> 可达;4xx/5xx/超时/网络错 -> 不可达;其中 403/503 且响应头 `server` 命中已知 WAF -> uncertain(见 D6)
- **D4** 状态五态图标:pending(灰)/ checking(转圈)/ reachable(绿)/ unreachable(红)/ uncertain(橙·盾牌)
- **D5** 结果按 URL 会话内缓存(`Map`),不持久化,重开画布重新检测
- **D6** 疑似 WAF 受限:HEAD/GET 均失败后,若最后一次响应为 403/503 且响应头 `server` 命中已知 WAF(cloudflare/akamai/incapsula 等),判为 uncertain 而非死链;fetch 不执行 JS challenge,浏览器访问可能正常

## E. 删除

- **E1** 每行删除按钮,`confirm` 二次确认后调 `chrome.bookmarks.remove`
- **E2** 支持删除书签节点与目录;删目录走 `chrome.bookmarks.removeTree`;`onRemoved` 回包对账,幂等
- **E3** 回收站：经画布删除的书签/目录子树先序列化快照存 `fb_trash`，再走原 remove/removeTree；capture 失败降级直删，删除回滚时撤销 capture
- **E4** 恢复：按 DFS 用 `chrome.bookmarks.create` 重建子树（拿新 id）；原父目录仍存在则恢复到原位置，否则 fallback 到根书签栏；`onCreated` 幂等对账
- **E5** 彻底删除/清空仅动 `fb_trash`（chrome 树早已真删），带二次确认；仅画布内删除可恢复
- **E6** 回收站 UI 为画布内全屏覆盖视图（不跳转）；TTL 可配置（默认 7 天，预设 7/30/60/90/自定义/永不过期），加载即清理过期 + 容量 LRU 淘汰（上限 500 条）

## F. 数据与持久化

- **F1** 打开画布时 `chrome.bookmarks.getTree()` 拉全树,扁平成目录数组
- **F2** 位置持久化 `fb_positions`(local storage):有存则用;无存首次自动布局(DFS 网格,父上子下);新目录就近/取下一空槽;已删除目录清理条目
- **F3** 视口持久化 `fb_viewport`(scale/tx/ty)
- **F4** 画布打开期间监听 `onCreated / onMoved / onRemoved` 实时同步
- **F5** 表内新建:每张表表头入口新建子书签/子目录,内联编辑行保存后 `chrome.bookmarks.create`(临时 id 乐观创建 + 失败回滚)。落点:+书签插到最后一个书签之后、+目录插到最后一个目录之后(均无对应项时落表尾)

## G. 错误处理

- **G1** move/remove 失败:toast 提示 + 回滚乐观更新
- **G2** 连通性失败/超时:标红,不阻塞其他操作
- **G3** 位置存储读写失败:降级内存位置,console.warn
- **G4** 书签 API 不可用(权限未授予):空状态 + 提示

## H. 技术约束

- extension.js 脚手架(devDep)+ Vue 3 + TypeScript + Pinia
- 权限:`bookmarks`、`storage`、`host_permissions: <all_urls>`;打开画布用 `tabs.create`,不需要 `tabs` 权限

## 测试(最低要求)

- 单测(vitest):`layout.ts` / `storage.ts` / `connectivity.ts` 纯逻辑
- e2e:至少 1 条烟囱(打开画布见到表格)

## I. 搜索

- **I1** 入口：画布顶部中央悬浮搜索框；Ctrl+F 唤起并聚焦
- **I2** 匹配：`src/lib/search.ts` 纯函数，标题+URL 大小写不敏感（NFKC 归一）子串匹配，只搜书签，结果按 DFS 先序
- **I3** 交互：输入即实时定位首个匹配（展开祖先 + 视口居中 + 行高亮闪烁）；↑/↓ 循环切换匹配、画布逐步跟随；面板显示「当前/总数」；Enter 确认关闭；Esc/取消恢复搜索前视口快照（搜索期间视口变动不持久化）
- **I4** 无结果：显示无匹配提示，不移动视口

## J. 整理

- **J1** 级联空目录判定：`src/lib/cleanup.ts` 纯函数；空目录 = 无子项，或子项全为可清空目录；根与根的直接子级永不参与（固定容器自身不可删）
- **J2** 提交集合：最外层空目录（removeTree 级联带走内层空壳）；确认弹窗列出清单（超 8 条折叠计数）
- **J3** 删除通道：逐棵复用 `deleteDirectory` action（乐观更新 + 回收站 capture + 失败回滚）；单棵失败停止本轮，已删不回滚；toast 报告计数

## K. 去重检测

- **K1** 匹配规则：URL 归一化后精确匹配（NFKC + trim + http/https 统一 + host 小写 + 去尾部斜杠）；不做 hash/参数剥离与标题/模糊匹配
- **K2** 纯函数 `src/lib/dedupe.ts`：`normalizeUrl` + `findDuplicates(tree)`，按归一 URL 分组，组内按 DFS 先序，组间按首成员 DFS 序
- **K3** 保留策略：保留首个（DFS 序）/ 保留最新（dateAdded）；切换即按新策略重置各组默认勾选
- **K4** 入口与流程（对齐回收站）：画布控件入口按钮 -> 全屏去重覆盖视图 -> 页内「开始检测」触发全树扫描；进入不自动扫描
- **K5** 删除通道：逐条复用 `deleteBookmark` action（乐观更新 + 回收站 capture + 失败回滚），去重删除可从回收站恢复（E3）
- **K6** 结果与勾选：重复组卡片化（标题/URL/所在路径）；每组保留项不可勾选、其余成员默认勾选；快捷操作 = 全局工具条（重置勾选/清空勾选/删除选中 N 项）+ 组内「保留此项」（keepId 切换、原保留项转入待删）；删除后实时移出结果，组内 <2 项整组收起，累计显示已删计数

## L. 导入导出

- **L1** 导出 Netscape HTML：`src/lib/io/export.ts` 生成 Chrome 兼容书签 HTML（ADD_DATE 秒级、标题/URL 转义）；导出用 Blob + `<a download>`（画布页内，无需 downloads 权限）
- **L2** 导出 JSON 快照：`{app, version, exportedAt, tree}`；version=1，树为根直接子项列表（含 dateAdded）
- **L3** 导入解析：`src/lib/io/import.ts`；Netscape HTML 用 DOMParser（注入式解析，可测），顶级 PERSONAL_TOOLBAR_FOLDER 目录子项上提合并；JSON 按 version 校验，非法/版本不符抛错
- **L4** 导入预览：目录/书签计数 + 对现有树的重复预检（复用 K1 归一）；「跳过已存在的书签」开关默认开；被剔重复项所在空目录不导入
- **L5** 导入落点：书签栏根（root 的第一个目录子级），保持文件内目录结构与顺序，不新建包裹文件夹
- **L6** 执行通道：DFS 逐棵 `chrome.bookmarks.create`（同 E4 重建模式）；每 20 节点让出主线程 + 进度条；不做逐条乐观更新，以 `onCreated` 事件对账为准（F4）
- **L7** 新目录布局：由 App 的 directoryIds watcher -> `positions.syncToLiveDirs()` 自动补槽（F2）
- **L8** 失败处理：单棵 create 失败记数并继续（其子树跳过），结束 toast 汇总（成功/跳过/失败）

## M. 性能（视口虚拟化）

- **M1** 只渲染可视区 ±1 视口缓冲内的目录表（CanvasStage 内实现；103 表规模下全量 DOM 使每帧 style/layout/paint 达 100~200ms）。表高用挂载缓存，未挂载表以估算值兜底参与裁剪判定
- **M2** 平移/缩放 transform 更新 rAF 合帧，一帧至多一次样式应用

## 非目标(v1 明确不做)

后台批量探测、跨设备同步、子目录整夹拖拽、触屏优化（视口虚拟化原列于此，因大规模书签性能问题移入 M 域实现）
