/**
 * 回收站 store（E 域扩展）。
 * 删除前 capture 快照到 fb_trash；恢复时按 DFS 用 chrome.bookmarks.create 重建子树（拿新 id），
 * 成功后移除条目；彻底删除/清空只动 fb_trash（chrome 树早已真删）。
 * 持久化走 chrome.storage.local，失败降级内存态（不抛错，沿用 F3/G3 约定）。
 * 与 bookmarks store 的循环引用安全：双方仅在 action 内调用对方 useX()，模块顶层无求值。
 */

import { defineStore } from 'pinia'
import i18n from '../i18n'
import { useToastStore } from './toast'
import { useBookmarksStore } from './bookmarks'
import { StorageKeys, chromeStorage, readJson, writeJson } from '../lib/storage'
import {
  DEFAULT_TTL_DAYS,
  MAX_ENTRIES,
  countSubtree,
  daysUntilExpiry,
  enforceCap,
  filterExpired,
  planRestore,
  type SerializedNode,
  type TrashEntry,
} from '../lib/trash'

/** 条目 id 序列（capture 用，与 bookmarks.tempSeq 同模式） */
let trashSeq = 0

/**
 * DFS 重建子树：先建父节点（拿新 id），再依原顺序 append 子节点。
 * 根节点可带 index（插入到目标父指定位置）；子节点不传 index（追加，保留原顺序）。
 * 失败时把本次已创建的节点逆序删除（removeTree），避免重试产生重复子树。
 */
async function recreate(node: SerializedNode, parentId: string, index?: number): Promise<string> {
  const createdIds: string[] = []
  const build = async (n: SerializedNode, pid: string, at?: number): Promise<string> => {
    const arg: chrome.bookmarks.BookmarkCreateArg = { parentId: pid, title: n.title, index: at }
    if (n.url != null) arg.url = n.url
    const created = await chrome.bookmarks.create(arg)
    createdIds.push(created.id)
    if (n.children) {
      for (const child of n.children) {
        await build(child, created.id)
      }
    }
    return created.id
  }
  try {
    return await build(node, parentId, index)
  } catch (e) {
    // 逆序清理：深层先删，再删父；任一清理失败忽略（避免掩盖原始错误）
    for (const id of createdIds.reverse()) {
      try {
        await chrome.bookmarks.removeTree(id)
      } catch {
        /* 清理失败不阻塞 */
      }
    }
    throw e
  }
}

/** 回收站视图形态（用户偏好，持久化到 fb_trash_view） */
export type TrashViewMode = 'list' | 'grid'

export const useTrashStore = defineStore('trash', {
  state: () => ({
    entries: [] as TrashEntry[],
    /** 自动清理周期（天）；0 = 永不过期 */
    ttlDays: DEFAULT_TTL_DAYS,
    /** 条目展示形态：列表 / 网格（持久化） */
    view: 'list' as TrashViewMode,
    loaded: false,
  }),

  getters: {
    count(state): number {
      return state.entries.length
    },
  },

  actions: {
    async load() {
      const savedTtl = await readJson<number>(chromeStorage, StorageKeys.TRASH_TTL_KEY)
      if (typeof savedTtl === 'number' && savedTtl >= 0) this.ttlDays = savedTtl
      const savedView = await readJson<TrashViewMode>(chromeStorage, StorageKeys.TRASH_VIEW_KEY)
      if (savedView === 'list' || savedView === 'grid') this.view = savedView
      let saved = await readJson<TrashEntry[]>(chromeStorage, StorageKeys.TRASH_KEY)
      // 兜底：旧版 persist 可能把数组结构化克隆成类数组对象，这里归一为真数组。
      // readJson 的泛型只是断言，运行时形状不可信，故先退到 unknown 再判。
      const raw: unknown = saved
      if (raw && typeof raw === 'object' && !Array.isArray(raw) && typeof (raw as ArrayLike<TrashEntry>).length === 'number') {
        saved = Array.from(raw as ArrayLike<TrashEntry>)
      }
      // 读取失败/非数组：保持空内存态，不回写（避免误覆盖已有数据）
      if (!Array.isArray(saved)) {
        this.entries = []
        this.loaded = true
        return
      }
      // 加载即清理过期 + 容量淘汰
      const now = Date.now()
      const filtered = enforceCap(filterExpired(saved, this.ttlDays, now), MAX_ENTRIES)
      this.entries = filtered
      // 仅当清理导致条目减少时回写，保持 storage 与内存一致
      if (filtered.length < saved.length) void this.persist()
      this.loaded = true
    },

    /** 持久化条目（立即写；删除/恢复等低频操作不走去抖）。
     *  深拷贝为纯数据再写：chrome.storage.local.set 用结构化克隆，
     *  Pinia reactive Proxy（尤其数组+嵌套子树）可能触发 lastError 而静默丢数据。 */
    persist() {
      const plain = JSON.parse(JSON.stringify(this.entries))
      void writeJson(chromeStorage, StorageKeys.TRASH_KEY, plain)
    },

    /**
     * 捕获删除快照。由 bookmarks store 在真删前旁路调用；
     * 失败不抛错（降级为直删，不阻塞删除流程）。
     * 返回条目 id 供失败回滚时 revoke。
     */
    capture(input: {
      originParentId: string
      originIndex: number
      subtree: SerializedNode
    }): string {
      const id = `fb-trash-${Date.now()}-${++trashSeq}`
      const entry: TrashEntry = {
        id,
        deletedAt: Date.now(),
        originParentId: input.originParentId,
        originIndex: input.originIndex,
        subtree: input.subtree,
      }
      this.entries.unshift(entry)
      this.entries = enforceCap(this.entries, MAX_ENTRIES)
      this.persist()
      return id
    },

    /** 删除回滚时撤销捕获（条目未真删，不应留回收站） */
    revoke(entryId: string) {
      const i = this.entries.findIndex((e) => e.id === entryId)
      if (i < 0) return
      this.entries.splice(i, 1)
      this.persist()
    },

    /**
     * 恢复单条：按当前书签树决定目标父，DFS 重建子树。
     * 成功后从回收站移除条目；原父已删则 fallback 到根并 toast 提示。
     * 重建产生新 id，onCreated 事件幂等对账（节点本就不在树中）。
     */
    async restore(entryId: string): Promise<boolean> {
      const idx = this.entries.findIndex((e) => e.id === entryId)
      if (idx < 0) return false
      const entry = this.entries[idx]
      const bookmarks = useBookmarksStore()
      const plan = planRestore(entry, bookmarks.tree, bookmarks.rootId, bookmarks.isUnwritableContainerSet)
      if (!plan.targetParentId) {
        useToastStore().show(i18n.global.t('trash.restoreFailed'), 'error')
        return false
      }
      try {
        await recreate(entry.subtree, plan.targetParentId, plan.index)
        this.entries.splice(idx, 1)
        this.persist()
        const title = entry.subtree.title
        const toast = useToastStore()
        if (plan.fellBack) {
          toast.show(i18n.global.t('trash.restoredFallback', { name: title }), 'info')
        } else {
          toast.show(i18n.global.t('trash.restored', { name: title }), 'info')
        }
        return true
      } catch (e) {
        console.warn('[BookmarkCanvas] 恢复失败:', e)
        useToastStore().show(i18n.global.t('trash.restoreFailed'))
        return false
      }
    },

    /** 批量恢复所选条目（顺序执行；中途失败不影响后续） */
    async restoreBatch(entryIds: string[]): Promise<number> {
      let n = 0
      for (const id of entryIds) {
        if (await this.restore(id)) n++
      }
      return n
    },

    /** 彻底删除单条（仅清 fb_trash；chrome 树早已删） */
    purge(entryId: string) {
      const i = this.entries.findIndex((e) => e.id === entryId)
      if (i < 0) return
      this.entries.splice(i, 1)
      this.persist()
    },

    /** 批量彻底删除 */
    purgeBatch(entryIds: string[]) {
      const set = new Set(entryIds)
      this.entries = this.entries.filter((e) => !set.has(e.id))
      this.persist()
    },

    /** 清空回收站 */
    clearAll() {
      this.entries = []
      this.persist()
    },

    /** 设置自动清理周期；0 = 永不过期 */
    setTtl(days: number) {
      const v = Math.max(0, Math.floor(days))
      this.ttlDays = v
      void writeJson(chromeStorage, StorageKeys.TRASH_TTL_KEY, v)
      // 缩短 TTL 后立即清掉新过期的
      const now = Date.now()
      this.entries = enforceCap(filterExpired(this.entries, v, now), MAX_ENTRIES)
      this.persist()
    },

    /** 切换条目展示形态（列表/网格），立即持久化 */
    setView(v: TrashViewMode) {
      if (this.view === v) return
      this.view = v
      void writeJson(chromeStorage, StorageKeys.TRASH_VIEW_KEY, v)
    },
  },
})

/** UI 辅助：距过期剩余天数（委托纯函数） */
export function remainingDays(entry: TrashEntry, ttlDays: number): number {
  return daysUntilExpiry(entry, ttlDays, Date.now())
}

export { countSubtree }
