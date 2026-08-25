/**
 * 书签数据 store（F1/F4/C5/E2）。
 * 状态 = 扁平树；所有变更走「乐观更新 -> 事件对账」双通道，以事件 payload 为准。
 */

import { defineStore } from 'pinia'
import { flattenTree, rootIdOf, type FlatTree } from '../lib/tree'

const emptyTree = (): FlatTree => ({
  directories: {},
  bookmarks: {},
  childBookmarkIds: {},
  childSubdirIds: {},
})

export type MoveTarget = { parentId: string; index: number }

export const useBookmarksStore = defineStore('bookmarks', {
  state: () => ({
    tree: emptyTree(),
    rootId: null as string | null,
    loaded: false,
    /** bookmarks API 不可用（权限未授予等，G4） */
    apiUnavailable: false,
    /** move/remove 的乐观操作序号，用于失败回滚 */
  }),

  getters: {
    directoryIds(state): string[] {
      return Object.keys(state.tree.directories)
    },
    directoryCount(): number {
      return this.directoryIds.length
    },
    bookmarkCount(state): number {
      return Object.keys(state.tree.bookmarks).length
    },
    childBookmarks(state) {
      return (dirId: string): string[] => state.tree.childBookmarkIds[dirId] ?? []
    },
    childSubdirs(state) {
      return (dirId: string): string[] => state.tree.childSubdirIds[dirId] ?? []
    },
    bookmark(state) {
      return (id: string) => state.tree.bookmarks[id] ?? null
    },
    directory(state) {
      return (id: string) => state.tree.directories[id] ?? null
    },
    /** 目录自身 + 所有后代目录 id（用于拖拽目录时的环检测） */
    descendantDirIds(state) {
      return (dirId: string): string[] => {
        const out: string[] = []
        const stack = [dirId]
        while (stack.length) {
          const cur = stack.pop()!
          out.push(cur)
          for (const c of state.tree.childSubdirIds[cur] ?? []) stack.push(c)
        }
        return out
      }
    },
  },

  actions: {
    async load() {
      try {
        const nodes = await chrome.bookmarks.getTree()
        const raw = nodes[0]
        if (!raw) {
          this.apiUnavailable = true
          return
        }
        this.tree = flattenTree(raw)
        this.rootId = rootIdOf(this.tree)
        this.loaded = true
        this.apiUnavailable = false
      } catch (e) {
        console.warn('[FastBookmark] bookmarks API 不可用:', e)
        this.apiUnavailable = true
        this.loaded = true
      }
    },

    // ---- 内部结构操作（不持久化，供乐观更新与事件对账复用）----

    /** 从父目录列表中摘除书签 id（若存在），返回原 parentId */
    detachBookmark(id: string): string | null {
      const item = this.tree.bookmarks[id]
      if (!item) return null
      const list = this.tree.childBookmarkIds[item.parentId]
      if (list) {
        const i = list.indexOf(id)
        if (i >= 0) list.splice(i, 1)
      }
      return item.parentId
    },

    insertBookmark(id: string, parentId: string, index: number) {
      const item = this.tree.bookmarks[id]
      if (!item) return
      item.parentId = parentId
      const list = this.tree.childBookmarkIds[parentId] ?? (this.tree.childBookmarkIds[parentId] = [])
      const clamped = Math.max(0, Math.min(index, list.length))
      list.splice(clamped, 0, id)
    },

    // ---- 目录结构操作（供目录拖拽的乐观更新与事件对账复用）----

    /** 从父目录的子目录列表中摘除目录 id（若存在），返回原 parentId */
    detachDir(id: string): string | null {
      const dir = this.tree.directories[id]
      if (!dir) return null
      if (dir.parentId) {
        const list = this.tree.childSubdirIds[dir.parentId]
        if (list) {
          const i = list.indexOf(id)
          if (i >= 0) list.splice(i, 1)
        }
      }
      return dir.parentId
    },

    insertDir(id: string, parentId: string, index: number) {
      const dir = this.tree.directories[id]
      if (!dir) return
      dir.parentId = parentId
      const list = this.tree.childSubdirIds[parentId] ?? (this.tree.childSubdirIds[parentId] = [])
      const clamped = Math.max(0, Math.min(index, list.length))
      list.splice(clamped, 0, id)
    },

    // ---- 乐观更新（C3/E1）：立即反映到 UI，不等事件 ----

    /** 幂等：目标位置即当前位置时不动 */
    applyOptimisticMove(id: string, target: MoveTarget) {
      const item = this.tree.bookmarks[id]
      if (!item) return
      const curList = this.tree.childBookmarkIds[item.parentId] ?? []
      const sameParent = item.parentId === target.parentId
      if (sameParent && curList[target.index] === id) return

      // 同目录后移时，摘除后的目标 index 需要向前修正一位
      let insertIndex = target.index
      if (sameParent) {
        const curIndex = curList.indexOf(id)
        if (curIndex >= 0 && target.index > curIndex) insertIndex = target.index - 1
      }
      this.detachBookmark(id)
      this.insertBookmark(id, target.parentId, insertIndex)
    },

    applyOptimisticRemove(id: string) {
      const item = this.tree.bookmarks[id]
      if (!item) return
      this.detachBookmark(id)
      delete this.tree.bookmarks[id]
    },

    /** move 失败回滚（G1）：快照由调用方在乐观更新前保存 */
    applyRollbackMove(id: string, from: MoveTarget) {
      this.applyOptimisticMove(id, from)
    },

    // ---- 目录乐观移动（侧边栏拖拽目录节点）----

    /** 幂等：目标位置即当前位置时不动；同目录后移时 index 向前修正一位 */
    applyOptimisticDirMove(id: string, target: MoveTarget) {
      const dir = this.tree.directories[id]
      if (!dir) return
      const sameParent = dir.parentId === target.parentId
      const curList = dir.parentId ? this.tree.childSubdirIds[dir.parentId] ?? [] : []
      const curIndex = curList.indexOf(id)
      if (sameParent && curIndex === target.index) return
      let insertIndex = target.index
      if (sameParent && curIndex >= 0 && target.index > curIndex) insertIndex = target.index - 1
      this.detachDir(id)
      this.insertDir(id, target.parentId, insertIndex)
      this.recomputePaths(id)
    },

    applyRollbackDirMove(id: string, from: MoveTarget) {
      this.applyOptimisticDirMove(id, from)
    },

    // ---- 事件对账（F4）：以 payload 为准，幂等 ----

    /** chrome.bookmarks.onMoved：书签或目录移动，幂等。
     * 注意：info.index 是 chrome 的统一子项下标（书签与子目录混合），
     * 与本 store 分离的 childBookmarkIds/childSubdirIds 不完全对应；
     * 此处 clamp 到各自列表长度作近似（与现有书签拖拽一致），渲染层
     * 固定「书签在前、子目录在后」已容忍这一近似。 */
    reconcileMoved(id: string, info: { parentId: string; index: number }) {
      if (this.tree.bookmarks[id]) {
        this.detachBookmark(id)
        this.insertBookmark(id, info.parentId, info.index)
        return
      }
      if (!this.tree.directories[id]) return
      this.detachDir(id)
      const list =
        this.tree.childSubdirIds[info.parentId] ?? (this.tree.childSubdirIds[info.parentId] = [])
      const clamped = Math.max(0, Math.min(info.index, list.length))
      this.insertDir(id, info.parentId, clamped)
      this.recomputePaths(id)
    },

    /** chrome.bookmarks.onRemoved：书签或目录（含子孙）整棵移除 */
    reconcileRemoved(id: string) {
      if (this.tree.bookmarks[id]) {
        this.applyOptimisticRemove(id)
        return
      }
      if (!this.tree.directories[id]) return
      // 收集该目录的所有子孙 id
      const doomed = new Set<string>()
      const stack = [id]
      while (stack.length) {
        const cur = stack.pop()!
        if (doomed.has(cur)) continue
        doomed.add(cur)
        for (const child of this.tree.childSubdirIds[cur] ?? []) stack.push(child)
      }
      for (const dirId of doomed) {
        // 摘除目录自身在父列表中的引用
        const dir = this.tree.directories[dirId]
        if (dir?.parentId) {
          const list = this.tree.childSubdirIds[dir.parentId]
          const i = list ? list.indexOf(dirId) : -1
          if (i >= 0) list!.splice(i, 1)
        }
        for (const bId of this.tree.childBookmarkIds[dirId] ?? []) {
          delete this.tree.bookmarks[bId]
        }
        delete this.tree.childBookmarkIds[dirId]
        delete this.tree.childSubdirIds[dirId]
        delete this.tree.directories[dirId]
      }
    },

    /** chrome.bookmarks.onChanged：书签标题/URL 或目录名被编辑 */
    reconcileChanged(id: string, info: { title?: string; url?: string }) {
      const bookmark = this.tree.bookmarks[id]
      if (bookmark) {
        if (typeof info.title === 'string') bookmark.title = info.title
        if (typeof info.url === 'string') bookmark.url = info.url
        return
      }
      const dir = this.tree.directories[id]
      if (!dir) return
      if (typeof info.title === 'string') dir.title = info.title
      this.recomputePaths(id)
    },

    /** 目录改名后重算该目录及其所有子孙的 path */
    recomputePaths(startId: string) {
      const start = this.tree.directories[startId]
      if (!start) return
      const parent = start.parentId ? this.tree.directories[start.parentId] : null
      start.path = parent ? (parent.path ? `${parent.path}/${start.title}` : start.title) : start.title
      const stack = [startId]
      while (stack.length) {
        const cur = stack.pop()!
        const curDir = this.tree.directories[cur]
        if (!curDir) continue
        const childPath = curDir.path ? `${curDir.path}/${curDir.title}` : curDir.title
        for (const childId of this.tree.childSubdirIds[cur] ?? []) {
          const c = this.tree.directories[childId]
          if (c) {
            c.path = childPath
            stack.push(childId)
          }
        }
      }
    },

    /** chrome.bookmarks.onCreated */
    reconcileCreated(node: { id: string; parentId?: string; title: string; url?: string; index?: number }) {
      if (typeof node.url === 'string') {
        this.tree.bookmarks[node.id] = {
          id: node.id,
          parentId: node.parentId ?? '',
          title: node.title,
          url: node.url,
          index: node.index ?? 0,
        }
        const parentId = node.parentId ?? ''
        const list = this.tree.childBookmarkIds[parentId] ?? (this.tree.childBookmarkIds[parentId] = [])
        const clamped = Math.max(0, Math.min(node.index ?? list.length, list.length))
        list.splice(clamped, 0, node.id)
      } else {
        const parentId = node.parentId ?? ''
        const parent = this.tree.directories[parentId]
        const title = node.title || '未命名目录'
        this.tree.directories[node.id] = {
          id: node.id,
          parentId: parentId || null,
          title,
          path: parent ? (parent.path ? `${parent.path}/${title}` : title) : title,
        }
        this.tree.childSubdirIds[node.id] = []
        this.tree.childBookmarkIds[node.id] = []
        const list = this.tree.childSubdirIds[parentId] ?? (this.tree.childSubdirIds[parentId] = [])
        list.push(node.id)
      }
    },

    /** 挂载所有事件监听（画布打开期间，F4）。返回解绑函数 */
    attachListeners(): () => void {
      const onCreated = (id: string, node: chrome.bookmarks.BookmarkTreeNode) => {
        this.reconcileCreated({ id, parentId: node.parentId, title: node.title, url: node.url, index: node.index })
      }
      const onMoved = (id: string, info: chrome.bookmarks.BookmarkMoveInfo) => {
        this.reconcileMoved(id, { parentId: info.parentId, index: info.index })
      }
      const onRemoved = (id: string) => {
        this.reconcileRemoved(id)
      }
      const onChanged = (id: string, info: chrome.bookmarks.BookmarkChangeInfo) => {
        this.reconcileChanged(id, { title: info.title, url: info.url })
      }
      chrome.bookmarks.onCreated.addListener(onCreated)
      chrome.bookmarks.onMoved.addListener(onMoved)
      chrome.bookmarks.onRemoved.addListener(onRemoved)
      chrome.bookmarks.onChanged.addListener(onChanged)
      return () => {
        chrome.bookmarks.onCreated.removeListener(onCreated)
        chrome.bookmarks.onMoved.removeListener(onMoved)
        chrome.bookmarks.onRemoved.removeListener(onRemoved)
        chrome.bookmarks.onChanged.removeListener(onChanged)
      }
    },
  },
})
