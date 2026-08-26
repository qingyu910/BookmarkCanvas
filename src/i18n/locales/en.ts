/** English */
import type { MessageSchema } from './zh-CN'

const en: MessageSchema = {
  common: {
    delete: 'Delete',
    cancel: 'Cancel',
    save: 'Save',
    rename: 'Rename',
    untitled: '(Untitled)',
    loading: 'Loading…',
  },
  popup: {
    loadingBookmarks: 'Loading bookmarks…',
    apiUnavailable: 'Bookmark API unavailable (check extension permissions)',
    bookmarkCount: '{count} bookmarks',
    openCanvas: 'Open Bookmark Canvas',
  },
  canvas: {
    loading: 'Loading…',
    apiUnavailable: 'Bookmark API unavailable. Please verify the extension has the "bookmarks" permission.',
  },
  controls: {
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    reset: 'Reset',
    fitContent: 'Fit content',
    relayout: 'Relayout (vertical fill)',
    shuffle: 'Shuffle',
    deleteConfirmOn: 'Delete confirmation: off (click to enable)',
    deleteConfirmOff: 'Delete confirmation: on (click to disable)',
    themeDay: 'Switch to light mode',
    themeNight: 'Switch to dark mode',
    language: 'Language',
  },
  conn: {
    checking: 'Checking…',
    check: 'Check connectivity',
    reachable: 'Reachable',
    unreachable: 'Unreachable',
    reachableJumped: 'Reachable · redirected to {url}',
    reachableRedirect: 'Reachable · redirect to {url}',
    batchChecking: 'Checking…',
    batchCheck: 'Check all connectivity',
    checkNoBookmarks: 'No bookmarks to check in this folder',
    checkResult: 'Done: {total} items, {reachable} reachable, {unreachable} unreachable',
  },
  sidebar: {
    title: 'Bookmark tree',
    collapseAll: 'Collapse all',
    expandAll: 'Expand all',
    collapseSidebar: 'Collapse sidebar',
    expandSidebar: 'Expand sidebar',
    noData: 'No bookmark data',
  },
  bookmark: {
    editTitle: 'Edit title/URL',
    titlePh: 'Title',
    urlPh: 'URL',
    urlEmpty: 'URL cannot be empty',
    deleteConfirm: 'Delete bookmark "{name}"?',
    skipConfirmLabel: "Don't ask again, delete directly",
  },
  dir: {
    empty: '(Empty folder)',
    deleteConfirm: 'Delete folder "{name}"? {count} items inside will also be deleted.',
  },
  toast: {
    moveFailed: 'Failed to move "{title}", reverted',
    moveDirFailed: 'Failed to move folder "{title}", reverted',
    saveFailed: 'Failed to save bookmark',
    renameFailed: 'Failed to rename folder',
    deleteFailed: 'Failed to delete "{title}", reverted',
    deleteDirFailed: 'Failed to delete folder "{title}", reverted',
    createBookmarkFailed: 'Failed to create bookmark',
    createDirFailed: 'Failed to create folder',
  },
}

export default en
