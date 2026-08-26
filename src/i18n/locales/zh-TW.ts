/** 繁體中文 */
import type { MessageSchema } from './zh-CN'

const zhTW: MessageSchema = {
  common: {
    delete: '刪除',
    cancel: '取消',
    save: '儲存',
    rename: '重新命名',
    untitled: '（未命名）',
    loading: '載入中…',
  },
  popup: {
    loadingBookmarks: '書籤讀取中…',
    apiUnavailable: '書籤 API 不可用（請檢查擴充功能權限）',
    bookmarkCount: '共 {count} 條書籤',
    openCanvas: '開啟書籤畫布',
  },
  canvas: {
    loading: '載入中…',
    apiUnavailable: '書籤 API 不可用，請檢查擴充功能是否已授予「bookmarks」權限。',
  },
  controls: {
    zoomIn: '放大',
    zoomOut: '縮小',
    reset: '復位',
    fitContent: '適應內容',
    relayout: '重新佈局（直向填滿）',
    shuffle: '隨機打亂',
    deleteConfirmOn: '刪除確認：已關閉（點擊開啟）',
    deleteConfirmOff: '刪除確認：已開啟（點擊關閉）',
    themeDay: '切換日間模式',
    themeNight: '切換夜間模式',
    language: '語言',
  },
  conn: {
    checking: '檢測中…',
    check: '檢測連通性',
    reachable: '可達',
    unreachable: '不可達',
    reachableJumped: '可達 · 已跳轉到 {url}',
    reachableRedirect: '可達 · 跳轉到 {url}',
    batchChecking: '正在檢測…',
    batchCheck: '批次檢測連通性',
    checkNoBookmarks: '此目錄沒有可直接檢測的書籤',
    checkResult: '檢測完成：{total} 項，可達 {reachable}，不可達 {unreachable}',
  },
  sidebar: {
    title: '書籤樹',
    collapseAll: '全部摺疊',
    expandAll: '全部展開',
    collapseSidebar: '摺疊側邊欄',
    expandSidebar: '展開側邊欄',
    noData: '無書籤資料',
  },
  bookmark: {
    editTitle: '編輯標題/URL',
    titlePh: '標題',
    urlPh: 'URL',
    urlEmpty: 'URL 不能為空',
    deleteConfirm: '刪除書籤「{name}」？',
    skipConfirmLabel: '下次不再提醒，直接刪除',
  },
  dir: {
    empty: '（空目錄）',
    deleteConfirm: '刪除目錄「{name}」？目錄內 {count} 項內容將一併刪除。',
  },
  toast: {
    moveFailed: '移動「{title}」失敗，已還原',
    moveDirFailed: '移動目錄「{title}」失敗，已還原',
    saveFailed: '儲存書籤失敗',
    renameFailed: '重新命名目錄失敗',
    deleteFailed: '刪除「{title}」失敗，已還原',
    deleteDirFailed: '刪除目錄「{title}」失敗，已還原',
    createBookmarkFailed: '新建書籤失敗',
    createDirFailed: '新建目錄失敗',
  },
}

export default zhTW
