/**
 * 表格位置持久化 store（F2/G3）。
 */

import { defineStore } from 'pinia'
import { autoLayout, bringToFront, findFreeSlot, prunePositions, type PositionMap, type Point } from '../lib/layout'
import { StorageKeys, chromeStorage, readJson, writeJson } from '../lib/storage'
import { useBookmarksStore } from './bookmarks'

const SAVE_DEBOUNCE_MS = 400

export const usePositionsStore = defineStore('positions', {
  state: () => ({
    positions: {} as PositionMap,
    loaded: false,
    _saveTimer: null as ReturnType<typeof setTimeout> | null,
  }),

  actions: {
    async load() {
      const saved = await readJson<PositionMap>(chromeStorage, StorageKeys.POSITIONS_KEY)
      this.positions = saved && typeof saved === 'object' ? saved : {}
      this.loaded = true
    },

    /**
     * 与当前存活目录集合对齐（F2）：
     * - 无任何存量（首次）-> 全量 DFS 自动布局
     * - 新目录 -> findFreeSlot 就近补槽
     * - 已删除目录 -> 清理条目
     */
    syncToLiveDirs() {
      const bookmarks = useBookmarksStore()
      // 依赖书签树就绪；未就绪时不应清空既有位置（防新入口误调）
      if (!bookmarks.loaded) return
      const liveIds = new Set(bookmarks.directoryIds)
      // 删除进行中：目录被乐观移除但 API 可能失败回滚。此时跳过剪枝，
      // 否则失败回滚后位置已被清理并按空槽重排（删除特殊文件夹失败的严重副作用）。
      for (const id of bookmarks.pendingDeleteIds) liveIds.add(id)
      if (!liveIds.size) {
        this.positions = {}
        return
      }

      let next = prunePositions(this.positions, liveIds)
      const hasAny = Object.keys(next).length > 0
      if (!hasAny) {
        next = autoLayout(
          bookmarks.directoryIds.map((id) => {
            const dir = bookmarks.directory(id)!
            return { id: dir.id, parentId: dir.parentId }
          }),
          (dirId) => bookmarks.childSubdirs(dirId),
        )
      } else {
        for (const id of liveIds) {
          if (!next[id]) next[id] = findFreeSlot(next, liveIds)
        }
      }
      this.positions = next
      this.scheduleSave()
    },

    /** 拖表头移动整表（C1）；保留该表已有层级 z，否则拖拽中会沉到被盖住 */
    moveTable(dirId: string, pos: Point) {
      const prev = this.positions[dirId]
      this.positions = { ...this.positions, [dirId]: { ...pos, z: prev?.z } }
      this.scheduleSave()
    },

    /**
     * 表格层级前置：表格被按下时调用（DirectoryTable 捕获阶段触发）。
     * 已居顶则无操作（不触发写入）；z 随 fb_positions 一并持久化。
     */
    raiseTable(dirId: string) {
      const next = bringToFront(this.positions, dirId)
      if (!next) return
      this.positions = next
      this.scheduleSave()
    },

    /** 整体替换位置（重新布局 / 随机打乱；层级 z 一并重置为基础层） */
    replaceAll(next: PositionMap) {
      this.positions = next
      this.scheduleSave()
    },

    scheduleSave() {
      if (this._saveTimer) clearTimeout(this._saveTimer)
      this._saveTimer = setTimeout(() => {
        this._saveTimer = null
        void this.save()
      }, SAVE_DEBOUNCE_MS)
    },

    /** 写入失败由 writeJson 内部 console.warn 降级（G3，与 viewport/theme 等一致） */
    async save() {
      void writeJson(chromeStorage, StorageKeys.POSITIONS_KEY, this.positions)
    },
  },
})
