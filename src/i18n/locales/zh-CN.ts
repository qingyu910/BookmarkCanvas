/**
 * 简体中文（基准语言）。
 * 其余 locale 文件按此 schema（MessageSchema）翻译，键结构保持一致。
 */

const zhCN = {
  common: {
    delete: '删除',
    cancel: '取消',
    save: '保存',
    rename: '重命名',
    untitled: '（未命名）',
    loading: '加载中…',
  },
  popup: {
    loadingBookmarks: '书签读取中…',
    apiUnavailable: '书签 API 不可用（请检查扩展权限）',
    bookmarkCount: '共 {count} 条书签',
    openCanvas: '打开书签画布',
  },
  canvas: {
    loading: '加载中…',
    apiUnavailable: '书签 API 不可用，请检查扩展是否已授予「bookmarks」权限。',
  },
  controls: {
    zoomIn: '放大',
    zoomOut: '缩小',
    reset: '复位',
    fitContent: '适应内容',
    relayout: '重新布局（竖向铺满）',
    shuffle: '随机打乱',
    deleteConfirmOn: '删除确认：已关闭（点击开启）',
    deleteConfirmOff: '删除确认：已开启（点击关闭）',
    themeDay: '切换日间模式',
    themeNight: '切换夜间模式',
    language: '语言',
  },
  conn: {
    checking: '检测中…',
    check: '检测连通性',
    reachable: '可达',
    unreachable: '不可达',
    /** 行 hover 提示：可达且发生跳转 */
    reachableJumped: '可达 · 已跳转到 {url}',
    /** 连通性按钮 title：可达且发生跳转 */
    reachableRedirect: '可达 · 跳转到 {url}',
    batchChecking: '正在检测…',
    batchCheck: '批量检测连通性',
    checkNoBookmarks: '该目录没有可直接检测的书签',
    checkResult: '检测完成：{total} 项，可达 {reachable}，不可达 {unreachable}',
  },
  sidebar: {
    title: '书签树',
    collapseAll: '全部折叠',
    expandAll: '全部展开',
    collapseSidebar: '折叠侧边栏',
    expandSidebar: '展开侧边栏',
    noData: '无书签数据',
  },
  bookmark: {
    editTitle: '编辑标题/URL',
    titlePh: '标题',
    urlPh: 'URL',
    urlEmpty: 'URL 不能为空',
    deleteConfirm: '删除书签「{name}」？',
    skipConfirmLabel: '下次不再提醒，直接删除',
  },
  dir: {
    empty: '（空目录）',
    deleteConfirm: '删除目录「{name}」？目录内 {count} 项内容将一并删除。',
  },
  toast: {
    moveFailed: '移动「{title}」失败，已还原',
    moveDirFailed: '移动目录「{title}」失败，已还原',
    saveFailed: '保存书签失败',
    renameFailed: '重命名目录失败',
    deleteFailed: '删除「{title}」失败，已还原',
    deleteDirFailed: '删除目录「{title}」失败，已还原',
    createBookmarkFailed: '新建书签失败',
    createDirFailed: '新建目录失败',
  },
}

export default zhCN
/** 所有 locale 文件须遵循此结构 */
export type MessageSchema = typeof zhCN
