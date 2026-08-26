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

export const useViewportStore = defineStore('viewport', {
  state: () => ({
    scale: 1,
    tx: 0,
    ty: 0,
    loaded: false,
    _saveTimer: null as ReturnType<typeof setTimeout> | null,
  }),

  actions: {
    async load() {
      const saved = await readJson<Viewport>(chromeStorage, StorageKeys.VIEWPORT_KEY)
      if (saved && typeof saved.scale === 'number' && Number.isFinite(saved.scale)) {
        this.scale = clampScale(saved.scale)
        this.tx = saved.tx ?? 0
        this.ty = saved.ty ?? 0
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

    /** 适应内容：包围盒铺满视口（A5） */
    fitToContent(viewportWidth: number, viewportHeight: number) {
      const positions = usePositionsStore()
      // 位置未就绪时不应复位视口（防新入口误调）
      if (!positions.loaded) return
      const box = boundingBox(positions.positions)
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
      const scale = clampScale(Math.min(viewportWidth / boxW, viewportHeight / boxH) * 0.9)
      this.set(scale, (viewportWidth - boxW * scale) / 2 - box.minX * scale, (viewportHeight - boxH * scale) / 2 - box.minY * scale)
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
