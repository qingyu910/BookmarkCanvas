/**
 * 去重 store（K 域）。
 * 扫描 = findDuplicates 纯函数跑在当前书签树上；删除复用 bookmarks.deleteBookmark
 * （乐观更新 + 回收站 capture + 失败回滚），因此去重删除可从回收站恢复（E3 语义）。
 * 勾选模型（K6）：每组保留项（keepId）不可勾选，其余成员默认勾选；
 * 组内「保留此项」把 keepId 切到该行、原保留项转入待删。
 */

import { defineStore } from 'pinia'
import i18n from '../i18n'
import { findDuplicates, pickKeepId, type DuplicateGroup, type KeepStrategy } from '../lib/dedupe'
import { useBookmarksStore } from './bookmarks'
import { useToastStore } from './toast'

/** 默认勾选：每组保留项之外全部勾选（K6「批量选中非保留项」） */
function defaultSelection(groups: DuplicateGroup[]): Set<string> {
  const sel = new Set<string>()
  for (const g of groups) {
    for (const m of g.members) {
      if (m.id !== g.keepId) sel.add(m.id)
    }
  }
  return sel
}

export const useDedupeStore = defineStore('dedupe', {
  state: () => ({
    /** 已完成过一次扫描（控制视图空态文案） */
    scanned: false,
    scanning: false,
    strategy: 'first' as KeepStrategy,
    groups: [] as DuplicateGroup[],
    /** 待删勾选集（不含各组保留项） */
    selected: new Set<string>(),
    /** 本轮（自进入视图以来）已删计数 */
    deletedCount: 0,
  }),

  getters: {
    /** 重复书签总数（各组成员数之和） */
    duplicateCount(state): number {
      return state.groups.reduce((n, g) => n + g.members.length, 0)
    },
    selectedCount(state): number {
      return state.selected.size
    },
  },

  actions: {
    /** 开始检测（K4）：全树扫描，重置勾选与计数 */
    scan() {
      const bookmarks = useBookmarksStore()
      this.scanning = true
      try {
        this.groups = findDuplicates(bookmarks.tree, this.strategy)
        this.selected = defaultSelection(this.groups)
        this.scanned = true
        this.deletedCount = 0
      } finally {
        this.scanning = false
      }
    },

    /** 切换保留策略（K3）：重算各组 keepId 并按新策略重置勾选 */
    setStrategy(s: KeepStrategy) {
      if (this.strategy === s) return
      this.strategy = s
      for (const g of this.groups) g.keepId = pickKeepId(g.members, s)
      this.selected = defaultSelection(this.groups)
    },

    /** 勾选/取消单个待删项（保留项在 UI 层不提供勾选入口） */
    toggle(id: string) {
      const sel = new Set(this.selected)
      if (sel.has(id)) sel.delete(id)
      else sel.add(id)
      this.selected = sel
    },

    /** 组内「保留此项」：keepId 切到该行，原保留项转入待删 */
    setKeep(groupId: string, id: string) {
      const g = this.groups.find((x) => x.key === groupId)
      if (!g || !g.members.some((m) => m.id === id)) return
      const old = g.keepId
      if (old === id) return
      g.keepId = id
      const sel = new Set(this.selected)
      sel.delete(id)
      if (old) sel.add(old)
      this.selected = sel
    },

    /** 全选待删（所有非保留项） */
    selectAll() {
      this.selected = defaultSelection(this.groups)
    },

    /** 清空勾选 */
    clearSelection() {
      this.selected = new Set()
    },

    /** 从组中移除成员；组内不足 2 项时由调用方过滤整组 */
    removeMember(id: string) {
      for (const g of this.groups) {
        const i = g.members.findIndex((m) => m.id === id)
        if (i < 0) continue
        g.members.splice(i, 1)
        if (g.keepId === id && g.members.length > 0) g.keepId = g.members[0].id
      }
    },

    /** 删除勾选项（K5）：逐条复用 deleteBookmark；成功项移出结果，失败项保留在列表 */
    async deleteSelected(): Promise<void> {
      const bookmarks = useBookmarksStore()
      const ids = [...this.selected]
      let ok = 0
      let failed = 0
      for (const id of ids) {
        // 逐条重判：前面的删除可能已级联影响（如外部变更对账），已消失的按成功计
        if (!bookmarks.tree.nodes[id]) {
          const sel = new Set(this.selected)
          sel.delete(id)
          this.selected = sel
          continue
        }
        const done = await bookmarks.deleteBookmark(id)
        if (done) {
          ok++
          const sel = new Set(this.selected)
          sel.delete(id)
          this.selected = sel
          this.removeMember(id)
        } else {
          failed++
        }
      }
      this.groups = this.groups.filter((g) => g.members.length >= 2)
      this.deletedCount += ok
      const toast = useToastStore()
      if (failed > 0) {
        toast.show(i18n.global.t('dedupe.doneWithFailures', { ok, failed }), 'error')
      } else if (ok > 0) {
        toast.show(i18n.global.t('dedupe.done', { ok }), 'info')
      }
    },

    /** 退出视图时清态 */
    reset() {
      this.scanned = false
      this.scanning = false
      this.groups = []
      this.selected = new Set()
      this.deletedCount = 0
    },
  },
})
