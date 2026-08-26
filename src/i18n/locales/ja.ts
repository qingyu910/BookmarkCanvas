/** 日本語 */
import type { MessageSchema } from './zh-CN'

const ja: MessageSchema = {
  common: {
    delete: '削除',
    cancel: 'キャンセル',
    save: '保存',
    rename: '名前変更',
    untitled: '（無題）',
    loading: '読み込み中…',
  },
  popup: {
    loadingBookmarks: 'ブックマークを読み込み中…',
    apiUnavailable: 'ブックマーク API が利用できません（拡張機能の権限を確認してください）',
    bookmarkCount: '{count} 件のブックマーク',
    openCanvas: 'ブックマークキャンバスを開く',
  },
  canvas: {
    loading: '読み込み中…',
    apiUnavailable: 'ブックマーク API が利用できません。拡張機能に「bookmarks」権限が付与されているか確認してください。',
  },
  controls: {
    zoomIn: '拡大',
    zoomOut: '縮小',
    reset: 'リセット',
    fitContent: 'コンテンツに合わせる',
    relayout: '再レイアウト（縦方向に配置）',
    shuffle: 'シャッフル',
    deleteConfirmOn: '削除確認：オフ（クリックでオン）',
    deleteConfirmOff: '削除確認：オン（クリックでオフ）',
    themeDay: 'ライトモードに切り替え',
    themeNight: 'ダークモードに切り替え',
    language: '言語',
  },
  conn: {
    checking: '確認中…',
    check: '接続確認',
    reachable: '到達可能',
    unreachable: '到達不可',
    reachableJumped: '到達可能 · {url} にリダイレクト',
    reachableRedirect: '到達可能 · {url} へリダイレクト',
    batchChecking: '確認中…',
    batchCheck: '全件の接続を確認',
    checkNoBookmarks: 'このフォルダに確認可能なブックマークはありません',
    checkResult: '確認完了：{total} 件、到達可能 {reachable}、到達不可 {unreachable}',
  },
  sidebar: {
    title: 'ブックマークツリー',
    collapseAll: 'すべて折りたたむ',
    expandAll: 'すべて展開',
    collapseSidebar: 'サイドバーを折りたたむ',
    expandSidebar: 'サイドバーを展開',
    noData: 'ブックマークデータがありません',
  },
  bookmark: {
    editTitle: 'タイトル/URL を編集',
    titlePh: 'タイトル',
    urlPh: 'URL',
    urlEmpty: 'URL は必須です',
    deleteConfirm: 'ブックマーク「{name}」を削除しますか？',
    skipConfirmLabel: '次回から確認せず直接削除',
  },
  dir: {
    empty: '（空のフォルダ）',
    deleteConfirm: 'フォルダ「{name}」を削除しますか？フォルダ内 {count} 件のアイテムも一緒に削除されます。',
  },
  toast: {
    moveFailed: '「{title}」の移動に失敗しました。元に戻しました',
    moveDirFailed: 'フォルダ「{title}」の移動に失敗しました。元に戻しました',
    saveFailed: 'ブックマークの保存に失敗しました',
    renameFailed: 'フォルダ名の変更に失敗しました',
    deleteFailed: '「{title}」の削除に失敗しました。元に戻しました',
    deleteDirFailed: 'フォルダ「{title}」の削除に失敗しました。元に戻しました',
    createBookmarkFailed: 'ブックマークの作成に失敗しました',
    createDirFailed: 'フォルダの作成に失敗しました',
  },
}

export default ja
