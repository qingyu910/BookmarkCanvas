/**
 * 视口持久化 store（F3/G3）。
 */

import { defineStore } from 'pinia'
import { StorageKeys, chromeStorage, readJson, writeJson, type Viewport } from '../lib/storage'
import { boundingBox } from '../lib/layout'
import { usePositionsStore } from './positions'

const SAVE_DEBOUNCE_MS = 400
const MIN_SCALE = 0.2
const MAX_SCALE = 3
/** 适应内容时四周留白（P0-2：内容与侧栏各留 24px 安全边） */
export const FIT_PAD = 24
/** 顶部额外避让：右上角搜索 + 工具条是浮层，首屏 fit 不应把表顶到它底下 */
export const FIT_PAD_TOP = 64

export const useViewportStore = defineStore('viewport', {
  state: () => ({
    scale: 1,
    tx: 0,
    ty: 0,
    loaded: false,
    /** 是否读取到用户已保存的视口：false = 首次打开，需要自动 fit（P0-2） */
    hasSaved: false,
    _saveTimer: null as ReturnType<typeof setTimeout> | null,
  }),

  actions: {
    async load() {
      const saved = await readJson<Viewport>(chromeStorage, StorageKeys.VIEWPORT_KEY)
      if (saved && typeof saved.scale === 'number' && Number.isFinite(saved.scale)) {
        this.scale = clampScale(saved.scale)
        this.tx = saved.tx ?? 0
        this.ty = saved.ty ?? 0
        this.hasSaved = true
      }
      this.loaded = true
    },

    set(scale: number, tx: number, ty: number) {
      this.scale = clampScale(scale)
      this.tx = tx
      this.ty = ty
      this.scheduleSave()
    },

    /** 复位：回到原点、1x（A5） */
    reset() {
      this.set(1, 0, 0)
    },

    /** 适应内容：包围盒铺满视口（A5）；heights 传实测表高，避免高表被截（P0-2） */
    fitToContent(viewportWidth: number, viewportHeight: number, heights: Record<string, number> = {}) {
      const positions = usePositionsStore()
      // 位置未就绪时不应复位视口（防新入口误调）
      if (!positions.loaded) return
      const box = boundingBox(positions.positions, heights)
      if (!box) {
        this.reset()
        return
      }
      const boxW = box.maxX - box.minX
      const boxH = box.maxY - box.minY
      if (boxW <= 0 || boxH <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
        this.reset()
        return
      }
      const availW = Math.max(1, viewportWidth - FIT_PAD * 2)
      const availH = Math.max(1, viewportHeight - FIT_PAD - FIT_PAD_TOP)
      // 不放大：内容比视口小时保持 100%，仅在安全区内居中
      const scale = clampScale(Math.min(1, Math.min(availW / boxW, availH / boxH)))
      this.set(
        scale,
        FIT_PAD + (availW - boxW * scale) / 2 - box.minX * scale,
        FIT_PAD_TOP + (availH - boxH * scale) / 2 - box.minY * scale,
      )
    },

    scheduleSave() {
      if (this._saveTimer) clearTimeout(this._saveTimer)
      this._saveTimer = setTimeout(() => {
        this._saveTimer = null
        void writeJson(chromeStorage, StorageKeys.VIEWPORT_KEY, {
          scale: this.scale,
          tx: this.tx,
          ty: this.ty,
        })
      }, SAVE_DEBOUNCE_MS)
    },
  },
})

function clampScale(s: number): number {
  if (!Number.isFinite(s)) return 1
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))
}
