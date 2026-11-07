/**
 * 书签数据 store（F1/F4/C5/E2）。
 * 状态 = 统一树（nodes + childIds，childIds 保留 chrome 原始混合顺序）。
 * 所有变更走「乐观更新 -> 事件对账」双通道，以事件 payload 为准；
 * 组件只调高层 action（moveBookmark/renameDirectory 等），不直接碰 chrome.bookmarks.*。
 */

import { defineStore } from 'pinia'
import {
  bookmarkBarIdOf,
  flattenTree,
  protectedDirIdsOf,
  rootIdOf,
  unwritableContainerIdsOf,
  type BookmarkNode,
  type BookmarkTree,
} from '../lib/tree'
import { serializeSubtree } from '../lib/trash'
import { isAllowedBookmarkUrl } from '../lib/url'
import i18n from '../i18n'
import { useToastStore } from './toast'
import { useTrashStore } from './trash'

const emptyTree = (): BookmarkTree => ({
  nodes: {},
  childIds: {},
})

export type MoveTarget = { parentId: string; index: number }

/** 乐观创建的临时 id 序号（createBookmark/createDirectory 在 API 返回前使用） */
let tempSeq = 0

/** 目录的父路径（不含自身；父为根时无路径段） */
function dirPathOf(nodes: Record<string, BookmarkNode>, node: BookmarkNode): string {
  if (node.parentId == null) return ''
  const parent = nodes[node.parentId]
  if (!parent || parent.parentId == null) return ''
  return parent.path ? `${parent.path}/${parent.title}` : parent.title
}

export const useBookmarksStore = defineStore('bookmarks', {
  state: () => ({
    tree: emptyTree(),
    rootId: null as string | null,
    loaded: false,
    /** bookmarks API 不可用（权限未授予等，G4） */
    apiUnavailable: false,
    /**
     * 删除请求进行中的目录 id（含整棵子树）。
     * 乐观删除会先移除目录，位置 store 据此跳过剪枝；API 失败回滚后位置仍完好，
     * 避免「删除书签栏等不可删对象失败 → 整张画布布局被重置」。
     */
    pendingDeleteIds: [] as string[],
  }),

  getters: {
    /**
     * 目录集合（排除根容器）。
     * 根（rootId，Chrome 的 '0'）是固定容器且 API 禁止向其添加子节点：
     * 若混入本集合，画布会渲染出一张「（未命名）」空表、移动目标列表也会出现
     * 一个必然失败（chrome 拒绝）的根项 —— 表现为「目录换了、书签没动」。
     */
    directoryIds(state): string[] {
      return Object.keys(state.tree.nodes).filter(
        (id) => state.tree.nodes[id].url == null && id !== state.rootId,
      )
    },
    directoryCount(): number {
      return this.directoryIds.length
    },
    /** 浏览器固定容器 / 策略锁定目录（不可改名、移动、删除） */
    protectedDirIds(state): Set<string> {
      return protectedDirIdsOf(state.tree, state.rootId)
    },
    /** 书签栏目录 id（回收站 fallback 与导入落点共用） */
    bookmarkBarId(state): string | null {
      return bookmarkBarIdOf(state.tree, state.rootId)
    },
    /** 某目录是否受保护（根、书签栏、其他书签、受管目录） */
    isProtectedDir(state): (dirId: string) => boolean {
      const protectedIds = protectedDirIdsOf(state.tree, state.rootId)
      return (dirId: string) => dirId === state.rootId || protectedIds.has(dirId)
    },
    /**
     * 容器是否不可写入（不能作为移动/新建/恢复目标）。
     * 根节点永远不可写；受管（unmodifiable）目录不可写。
     * 书签栏 / 其他书签本身不可改名移动删除，但允许向其内部添加内容。
     */
    isUnwritableContainer(state): (dirId: string) => boolean {
      const unwritable = unwritableContainerIdsOf(state.tree, state.rootId)
      return (dirId: string) => unwritable.has(dirId)
    },
    /** 不可写入容器的原始集合（回收站 planRestore 等纯函数使用） */
    isUnwritableContainerSet(state): Set<string> {
      return unwritableContainerIdsOf(state.tree, state.rootId)
    },
    bookmarkCount(state): number {
      let n = 0
      for (const node of Object.values(state.tree.nodes)) if (node.url != null) n++
      return n
    },
    /** B2 派生：书签子项（保持 childIds 中的相对顺序） */
    childBookmarks(state) {
      return (dirId: string): string[] =>
        (state.tree.childIds[dirId] ?? []).filter((id) => state.tree.nodes[id]?.url != null)
    },
    /** B2 派生：子目录子项（保持 childIds 中的相对顺序） */
    childSubdirs(state) {
      return (dirId: string): string[] =>
        (state.tree.childIds[dirId] ?? []).filter((id) => state.tree.nodes[id]?.url == null)
    },
    /** chrome 原始混合子项（拖拽落点换算统一 index 用） */
    rawChildren(state) {
      return (dirId: string): string[] => state.tree.childIds[dirId] ?? []
    },
    bookmark(state) {
      return (id: string): (BookmarkNode & { url: string; parentId: string }) | null => {
        const n = state.tree.nodes[id] as BookmarkNode | undefined
        return n && n.url != null && n.parentId != null
          ? (n as BookmarkNode & { url: string; parentId: string })
          : null
      }
    },
    directory(state) {
      return (id: string): BookmarkNode | null => {
        const n = state.tree.nodes[id] as BookmarkNode | undefined
        return n && n.url == null ? n : null
      }
    },
    /** 目录自身 + 所有后代目录 id（用于拖拽目录时的环检测） */
    descendantDirIds(state) {
      return (dirId: string): string[] => {
        const out: string[] = []
        const stack = [dirId]
        while (stack.length) {
          const cur = stack.pop()!
          out.push(cur)
          for (const c of state.tree.childIds[cur] ?? []) {
            if (state.tree.nodes[c]?.url == null) stack.push(c)
          }
        }
        return out
      }
    },
    /**
     * 书签显示位置（childBookmarks 下标）-> 统一 childIds 位置。
     * 语义为「插到第 displayIndex 个书签之前」；没有书签时落表尾（新建=追加直觉，F5）。
     */
    bookmarkSlotToApiIndex(state) {
      return (parentId: string, displayIndex: number): number => {
        const children = state.tree.childIds[parentId] ?? []
        let seen = 0
        let lastBmPos = -1
        for (let i = 0; i < children.length; i++) {
          if (state.tree.nodes[children[i]]?.url != null) {
            if (seen === displayIndex) return i
            seen++
            lastBmPos = i
          }
        }
        // 无书签时旧实现得 0（表头）；改为表尾
        return lastBmPos >= 0 ? lastBmPos + 1 : children.length
      }
    },

    /** 新建子目录的默认 index（F5）：最后一个目录之后；无目录时落表尾。与 bookmarkSlotToApiIndex 对称 */
    dirSlotToApiIndex(state) {
      return (parentId: string): number => {
        const children = state.tree.childIds[parentId] ?? []
        let lastDirPos = -1
        for (let i = 0; i < children.length; i++) {
          if (state.tree.nodes[children[i]]?.url == null) lastDirPos = i
        }
        return lastDirPos >= 0 ? lastDirPos + 1 : children.length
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
        console.warn('[BookmarkCanvas] bookmarks API 不可用:', e)
        this.apiUnavailable = true
        this.loaded = true
      }
    },

    // ---- 内部结构操作（不持久化，供乐观更新与事件对账复用）----

    /** 从父级 childIds 中摘除节点（若存在） */
    detachNode(id: string): void {
      const node = this.tree.nodes[id]
      if (!node || node.parentId == null) return
      const list = this.tree.childIds[node.parentId]
      const index = list ? list.indexOf(id) : -1
      if (index >= 0 && list) list.splice(index, 1)
    },

    /** 插入到 childIds[parentId] 的 index 位置（clamp），并同步维护 node.index */
    insertNode(id: string, parentId: string, index: number) {
      const node = this.tree.nodes[id]
      if (!node) return
      node.parentId = parentId
      const list = this.tree.childIds[parentId] ?? (this.tree.childIds[parentId] = [])
      const clamped = Math.max(0, Math.min(index, list.length))
      list.splice(clamped, 0, id)
      list.forEach((childId, i) => {
        const n = this.tree.nodes[childId]
        if (n) n.index = i
      })
    },

    /** 目录改名/移动后重算该目录及其所有子孙目录的 path */
    recomputePaths(startId: string) {
      const start = this.tree.nodes[startId]
      if (!start || start.url != null) return
      start.path = dirPathOf(this.tree.nodes, start)
      const stack = [startId]
      while (stack.length) {
        const cur = stack.pop()!
        const curNode = this.tree.nodes[cur]
        if (!curNode) continue
        for (const childId of this.tree.childIds[cur] ?? []) {
          const c = this.tree.nodes[childId]
          if (c && c.url == null) {
            // 父级 path 已更新（先入栈先算），可直接推导
            c.path = curNode.path ? `${curNode.path}/${curNode.title}` : curNode.title
            stack.push(childId)
          }
        }
      }
    },

    // ---- 高层 action：变更唯一网关（乐观更新 -> chrome API -> 失败回滚 + toast）----
    // index 语义：统一 childIds 位置（UI 槽位语义，列表含被操作节点）；
    // 同目录后移时 action 内部做「摘除后 index 减一」修正，与 chrome API 对齐。

    /** 移动书签（C3）。幂等：目标即当前位置时不动 */
    async moveBookmark(id: string, target: MoveTarget): Promise<boolean> {
      const node = this.tree.nodes[id]
      if (!node || node.url == null || node.parentId == null) return false
      if (this.isUnwritableContainer(target.parentId)) return false // 根/受管容器不可作落点
      const fromParentId = node.parentId
      const fromIndex = (this.tree.childIds[fromParentId] ?? []).indexOf(id)
      let insertIndex = target.index
      if (fromParentId === target.parentId && fromIndex >= 0 && target.index > fromIndex) {
        insertIndex = target.index - 1
      }
      if (fromParentId === target.parentId && insertIndex === fromIndex) return true

      this.detachNode(id)
      this.insertNode(id, target.parentId, insertIndex)
      try {
        await chrome.bookmarks.move(id, { parentId: target.parentId, index: insertIndex })
        // 成功：onMoved 事件对账（幂等）
        return true
      } catch (e) {
        console.warn('[BookmarkCanvas] move 失败，回滚:', e)
        this.detachNode(id)
        this.insertNode(id, fromParentId, fromIndex)
        useToastStore().show(i18n.global.t('toast.moveFailed', { title: node.title }))
        return false
      }
    },

    /** 移动目录（侧边栏拖拽）。幂等：目标即当前位置时不动 */
    async moveDirectory(id: string, target: MoveTarget): Promise<boolean> {
      const node = this.tree.nodes[id]
      if (!node || node.url != null || node.parentId == null) return false // 根目录不可移动
      if (this.isProtectedDir(id)) return false // 书签栏/其他书签/受管目录不可移动
      if (this.isUnwritableContainer(target.parentId)) return false
      const fromParentId = node.parentId
      const fromIndex = (this.tree.childIds[fromParentId] ?? []).indexOf(id)
      let insertIndex = target.index
      if (fromParentId === target.parentId && fromIndex >= 0 && target.index > fromIndex) {
        insertIndex = target.index - 1
      }
      if (fromParentId === target.parentId && insertIndex === fromIndex) return true

      this.detachNode(id)
      this.insertNode(id, target.parentId, insertIndex)
      this.recomputePaths(id)
      try {
        await chrome.bookmarks.move(id, { parentId: target.parentId, index: insertIndex })
        return true
      } catch (e) {
        console.warn('[BookmarkCanvas] 移动目录失败，回滚:', e)
        this.detachNode(id)
        this.insertNode(id, fromParentId, fromIndex)
        this.recomputePaths(id)
        useToastStore().show(i18n.global.t('toast.moveDirFailed', { title: node.title }))
        return false
      }
    },

    /** 编辑书签标题/URL（行内编辑保存） */
    async editBookmark(id: string, changes: { title: string; url: string }): Promise<boolean> {
      const node = this.tree.nodes[id]
      if (!node || node.url == null) return false
      if (!isAllowedBookmarkUrl(changes.url)) {
        useToastStore().show(i18n.global.t('bookmark.invalidUrl'))
        return false
      }
      const before = { title: node.title, url: node.url }
      if (before.title === changes.title && before.url === changes.url) return true
      node.title = changes.title
      node.url = changes.url
      try {
        await chrome.bookmarks.update(id, { title: changes.title, url: changes.url })
        // 成功：onChanged 事件对账
        return true
      } catch (e) {
        console.warn('[BookmarkCanvas] 保存书签失败，回滚:', e)
        node.title = before.title
        node.url = before.url
        useToastStore().show(i18n.global.t('toast.saveFailed'))
        return false
      }
    },

    /** 重命名目录（同步重算子孙 path） */
    async renameDirectory(id: string, title: string): Promise<boolean> {
      const node = this.tree.nodes[id]
      if (!node || node.url != null) return false
      if (this.isProtectedDir(id)) return false // 书签栏/其他书签/受管目录不可改名
      const before = node.title
      if (before === title) return true
      node.title = title
      this.recomputePaths(id)
      try {
        await chrome.bookmarks.update(id, { title })
        return true
      } catch (e) {
        console.warn('[BookmarkCanvas] 重命名目录失败，回滚:', e)
        node.title = before
        this.recomputePaths(id)
        useToastStore().show(i18n.global.t('toast.renameFailed'))
        return false
      }
    },

    /** 删除书签（E1）。删除前旁路 capture 到回收站（失败降级直删，不阻塞）；回滚时撤销 */
    async deleteBookmark(id: string): Promise<boolean> {
      const node = this.tree.nodes[id]
      if (!node || node.url == null || node.parentId == null) return false
      const snapshot = {
        parentId: node.parentId,
        index: (this.tree.childIds[node.parentId] ?? []).indexOf(id),
        title: node.title,
        url: node.url,
        dateAdded: node.dateAdded,
      }
      // 回收站快照（旁路；失败不阻塞删除）
      let trashId: string | null = null
      try {
        trashId = useTrashStore().capture({
          originParentId: node.parentId,
          originIndex: snapshot.index,
          subtree: { title: node.title, url: node.url },
        })
      } catch (e) {
        console.warn('[BookmarkCanvas] 回收站捕获失败，降级直删:', e)
      }
      this.detachNode(id)
      delete this.tree.nodes[id]
      try {
        await chrome.bookmarks.remove(id)
        // 成功：onRemoved 事件对账（幂等，已删除则 no-op）
        return true
      } catch (e) {
        console.warn('[BookmarkCanvas] 删除书签失败，回滚:', e)
        if (trashId) useTrashStore().revoke(trashId)
        this.tree.nodes[id] = {
          id,
          parentId: snapshot.parentId,
          title: snapshot.title,
          url: snapshot.url,
          index: snapshot.index,
          path: '',
          dateAdded: snapshot.dateAdded,
        }
        this.insertNode(id, snapshot.parentId, snapshot.index)
        useToastStore().show(i18n.global.t('toast.deleteFailed', { title: snapshot.title }))
        return false
      }
    },

    /** 删除目录（含子孙，E 域）；失败时恢复整棵子树。删除前旁路 capture 到回收站 */
    async deleteDirectory(id: string): Promise<boolean> {
      const node = this.tree.nodes[id]
      if (!node || node.url != null || node.parentId == null) return false // 根目录不可删除
      if (this.isProtectedDir(id)) return false // 书签栏/其他书签/受管目录不可删除
      const parentId = node.parentId
      const fromIndex = (this.tree.childIds[parentId] ?? []).indexOf(id)
      const title = node.title

      // 回收站快照（旁路；失败不阻塞删除）。须在乐观删除前序列化，此时子树完整。
      let trashId: string | null = null
      try {
        const subtree = serializeSubtree(this.tree, id)
        if (subtree) {
          trashId = useTrashStore().capture({
            originParentId: parentId,
            originIndex: fromIndex,
            subtree,
          })
        }
      } catch (e) {
        console.warn('[BookmarkCanvas] 回收站捕获失败，降级直删:', e)
      }

      // 快照子树（供失败回滚）
      const subtreeIds: string[] = []
      const stack = [id]
      while (stack.length) {
        const cur = stack.pop()!
        if (subtreeIds.includes(cur)) continue
        subtreeIds.push(cur)
        for (const c of this.tree.childIds[cur] ?? []) stack.push(c)
      }
      const nodesSnap: Record<string, BookmarkNode> = {}
      const childIdsSnap: Record<string, string[]> = {}
      for (const cur of subtreeIds) {
        const n = this.tree.nodes[cur]
        if (n) nodesSnap[cur] = { ...n }
        const l = this.tree.childIds[cur]
        if (l) childIdsSnap[cur] = [...l]
      }

      // 乐观删除
      this.pendingDeleteIds = subtreeIds
      this.detachNode(id)
      for (const cur of subtreeIds) {
        delete this.tree.nodes[cur]
        delete this.tree.childIds[cur]
      }
      try {
        await chrome.bookmarks.removeTree(id)
        // 成功：onRemoved 事件对账；positions 由 App 的 watcher 清理
        return true
      } catch (e) {
        console.warn('[BookmarkCanvas] 删除目录失败，回滚:', e)
        if (trashId) useTrashStore().revoke(trashId)
        for (const cur of subtreeIds) {
          if (nodesSnap[cur]) this.tree.nodes[cur] = { ...nodesSnap[cur] }
          if (childIdsSnap[cur]) this.tree.childIds[cur] = [...childIdsSnap[cur]]
        }
        this.insertNode(id, parentId, fromIndex)
        useToastStore().show(i18n.global.t('toast.deleteDirFailed', { title }))
        return false
      } finally {
        this.pendingDeleteIds = []
      }
    },

    /**
     * 新建书签：先以临时 id 乐观插入，API 返回后替换为真实节点；
     * onCreated 事件对账走幂等分支仅校正字段与位置。
     */
    async createBookmark(input: {
      parentId: string
      title: string
      url: string
      index?: number
    }): Promise<string | null> {
      if (this.isUnwritableContainer(input.parentId)) return null // 根/受管容器不可新建
      if (!isAllowedBookmarkUrl(input.url)) {
        useToastStore().show(i18n.global.t('bookmark.invalidUrl'))
        return null
      }
      const tempId = `fb-tmp-${++tempSeq}`
      const index = input.index ?? (this.tree.childIds[input.parentId] ?? []).length
      this.tree.nodes[tempId] = {
        id: tempId,
        parentId: input.parentId,
        title: input.title,
        url: input.url,
        index,
        path: '',
        dateAdded: Date.now(),
      }
      this.insertNode(tempId, input.parentId, index)
      try {
        const created = await chrome.bookmarks.create({
          parentId: input.parentId,
          title: input.title,
          url: input.url,
          index,
        })
        return this.swapTempNode(tempId, {
          id: created.id,
          parentId: input.parentId,
          title: created.title,
          url: created.url ?? input.url,
          path: '',
          dateAdded: created.dateAdded ?? Date.now(),
        })
      } catch (e) {
        console.warn('[BookmarkCanvas] 新建书签失败，回滚:', e)
        this.detachNode(tempId)
        delete this.tree.nodes[tempId]
        useToastStore().show(i18n.global.t('toast.createBookmarkFailed'))
        return null
      }
    },

    /** 新建目录（同 createBookmark 的临时 id 模式） */
    async createDirectory(input: {
      parentId: string
      title: string
      index?: number
    }): Promise<string | null> {
      if (this.isUnwritableContainer(input.parentId)) return null // 根/受管容器不可新建
      const tempId = `fb-tmp-${++tempSeq}`
      const index = input.index ?? (this.tree.childIds[input.parentId] ?? []).length
      const node: BookmarkNode = {
        id: tempId,
        parentId: input.parentId,
        title: input.title,
        url: null,
        index,
        path: '',
        dateAdded: Date.now(),
      }
      this.tree.nodes[tempId] = node
      this.tree.childIds[tempId] = []
      node.path = dirPathOf(this.tree.nodes, node)
      this.insertNode(tempId, input.parentId, index)
      try {
        const created = await chrome.bookmarks.create({
          parentId: input.parentId,
          title: input.title,
          index,
        })
        const realNode: BookmarkNode = {
          id: created.id,
          parentId: input.parentId,
          title: created.title,
          url: null,
          index,
          path: '',
          dateAdded: created.dateAdded ?? Date.now(),
        }
        realNode.path = dirPathOf(this.tree.nodes, realNode)
        this.tree.childIds[created.id] = []
        return this.swapTempNode(tempId, realNode)
      } catch (e) {
        console.warn('[BookmarkCanvas] 新建目录失败，回滚:', e)
        this.detachNode(tempId)
        delete this.tree.nodes[tempId]
        delete this.tree.childIds[tempId]
        useToastStore().show(i18n.global.t('toast.createDirFailed'))
        return null
      }
    },

    /** create* 成功后：用真实节点替换临时节点（保持 childIds 中原槽位）。
     * onCreated 事件可能先于 create() 返回触发（reconcileCreated 幂等分支已就位），
     * 此时仅摘除临时节点，避免真实 id 重复插入。 */
    swapTempNode(
      tempId: string,
      real: {
        id: string
        parentId: string | null
        title: string
        url: string | null
        path: string
        dateAdded?: number
      },
    ): string {
      const list = this.tree.childIds[real.parentId ?? ''] ?? []
      const at = list.indexOf(tempId)
      if (this.tree.nodes[real.id]) {
        if (at >= 0) list.splice(at, 1)
        delete this.tree.nodes[tempId]
        return real.id
      }
      if (at >= 0) list[at] = real.id
      delete this.tree.nodes[tempId]
      this.tree.nodes[real.id] = {
        id: real.id,
        parentId: real.parentId,
        title: real.title,
        url: real.url,
        index: at >= 0 ? at : 0,
        path: real.path,
        dateAdded: real.dateAdded ?? 0,
      }
      return real.id
    },

    // ---- 事件对账（F4）：以 payload 为准，幂等 ----

    /** chrome.bookmarks.onMoved：书签或目录移动。
     * 统一模型下 info.index 即 childIds 的真实下标，无需近似换算。 */
    reconcileMoved(id: string, info: { parentId: string; index: number }) {
      const node = this.tree.nodes[id]
      if (!node) return
      this.detachNode(id)
      this.insertNode(id, info.parentId, info.index)
      if (node.url == null) this.recomputePaths(id)
    },

    /** chrome.bookmarks.onRemoved：书签或目录（含子孙）整棵移除 */
    reconcileRemoved(id: string) {
      const node = this.tree.nodes[id]
      if (!node) return
      // 收集该节点（目录时含所有子孙）的 id
      const doomed = new Set<string>()
      const stack = [id]
      while (stack.length) {
        const cur = stack.pop()!
        if (doomed.has(cur)) continue
        doomed.add(cur)
        for (const child of this.tree.childIds[cur] ?? []) stack.push(child)
      }
      // 从父级摘除
      if (node.parentId != null) {
        const list = this.tree.childIds[node.parentId]
        const i = list ? list.indexOf(id) : -1
        if (i >= 0) list!.splice(i, 1)
      }
      for (const cur of doomed) {
        delete this.tree.nodes[cur]
        delete this.tree.childIds[cur]
      }
    },

    /** chrome.bookmarks.onChanged：书签标题/URL 或目录名被编辑 */
    reconcileChanged(id: string, info: { title?: string; url?: string }) {
      const node = this.tree.nodes[id]
      if (!node) return
      if (typeof info.title === 'string') node.title = info.title
      if (node.url != null && typeof info.url === 'string') node.url = info.url
      if (node.url == null && typeof info.title === 'string') this.recomputePaths(id)
    },

    /** chrome.bookmarks.onCreated（幂等：节点已存在时仅校正字段与位置） */
    reconcileCreated(node: {
      id: string
      parentId?: string
      title: string
      url?: string
      index?: number
      dateAdded?: number
      folderType?: BookmarkNode['folderType']
      unmodifiable?: BookmarkNode['unmodifiable']
    }) {
      const parentId = node.parentId ?? ''
      const existing = this.tree.nodes[node.id]
      if (existing) {
        // 幂等分支：store action 乐观创建后事件回包，或重复事件
        existing.title = node.title
        if (existing.url != null && typeof node.url === 'string') existing.url = node.url
        if (typeof node.dateAdded === 'number' && node.dateAdded > 0) existing.dateAdded = node.dateAdded
        // 仅非根节点需校正位置（detachNode/insertNode 假定 parentId 为字符串键；
        // 根节点 parentId 为 null，与 flattenTree 一致不登记到任何 childIds）
        if (parentId) {
          this.detachNode(node.id)
          this.insertNode(node.id, parentId, node.index ?? (this.tree.childIds[parentId] ?? []).length)
        }
        if (existing.url == null) this.recomputePaths(node.id)
        return
      }
      const isBookmark = typeof node.url === 'string'
      const title = node.title || (isBookmark ? '' : '未命名目录')
      const created: BookmarkNode = {
        id: node.id,
        parentId: parentId || null,
        title,
        url: isBookmark ? (node.url as string) : null,
        index: node.index ?? 0,
        path: '',
        dateAdded: node.dateAdded ?? 0,
        ...(node.folderType ? { folderType: node.folderType } : {}),
        ...(node.unmodifiable ? { unmodifiable: node.unmodifiable } : {}),
      }
      if (!isBookmark) {
        created.path = dirPathOf(this.tree.nodes, created)
        this.tree.childIds[node.id] = []
      }
      this.tree.nodes[node.id] = created
      // 根节点（parentId 为空）无父级列表，与 flattenTree 一致；非根才登记到父级 childIds
      if (parentId) {
        const list = this.tree.childIds[parentId] ?? (this.tree.childIds[parentId] = [])
        if (!list.includes(node.id)) {
          const clamped = Math.max(0, Math.min(node.index ?? list.length, list.length))
          list.splice(clamped, 0, node.id)
        }
      }
    },

    /** 挂载所有事件监听（画布打开期间，F4）。返回解绑函数 */
    attachListeners(): () => void {
      const onCreated = (id: string, node: chrome.bookmarks.BookmarkTreeNode) => {
        this.reconcileCreated({
          id,
          parentId: node.parentId,
          title: node.title,
          url: node.url,
          index: node.index,
          dateAdded: node.dateAdded,
          folderType: (node as chrome.bookmarks.BookmarkTreeNode & { folderType?: BookmarkNode['folderType'] }).folderType,
          unmodifiable: (node as chrome.bookmarks.BookmarkTreeNode & { unmodifiable?: BookmarkNode['unmodifiable'] }).unmodifiable,
        })
      }
      const onMoved = (id: string, info: Parameters<Parameters<typeof chrome.bookmarks.onMoved.addListener>[0]>[1]) => {
        this.reconcileMoved(id, { parentId: info.parentId, index: info.index })
      }
      const onRemoved = (id: string) => {
        this.reconcileRemoved(id)
      }
      const onChanged = (id: string, info: Parameters<Parameters<typeof chrome.bookmarks.onChanged.addListener>[0]>[1]) => {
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
