/**
 * 行级虚拟化窗口计算（纯函数）。
 * 表格按 40px 固定行高渲染；超长目录（千级书签）只挂载可视行附近的 DOM，
 * 上下用 padding 占位保持滚动高度与插入线坐标正确。
 *
 * 约定：index 为渲染顺序下标（0 起），不含表头；返回 [start, end) 半开区间。
 */

/** 与 styles.css 中 .fb-table .row 的 min-height 保持一致 */
export const ROW_HEIGHT = 40

/** 触发虚拟化的阈值：小目录全量渲染，避免无意义的撑高/占位计算 */
export const VIRTUALIZE_THRESHOLD = 120

export interface RowWindow {
  /** 首个挂载行下标 */
  start: number
  /** 末个挂载行下标（不含） */
  end: number
  /** 上方占位高度（px） */
  padTop: number
  /** 下方占位高度（px） */
  padBottom: number
}

/**
 * 计算渲染窗口。
 * @param total     行总数
 * @param scrollTop 表体滚动偏移（px，0 = 顶部）
 * @param viewportH 可视高度（px）
 * @param overscan  上下缓冲行数（默认 8）
 */
export function computeRowWindow(
  total: number,
  scrollTop: number,
  viewportH: number,
  overscan = 8,
): RowWindow {
  if (total <= VIRTUALIZE_THRESHOLD) {
    return { start: 0, end: total, padTop: 0, padBottom: 0 }
  }
  const safeTop = Math.max(0, Math.min(scrollTop, total * ROW_HEIGHT))
  const firstVisible = Math.floor(safeTop / ROW_HEIGHT)
  const visibleCount = Math.ceil(Math.max(0, viewportH) / ROW_HEIGHT)
  const start = Math.max(0, firstVisible - overscan)
  const end = Math.min(total, firstVisible + visibleCount + overscan)
  return {
    start,
    end,
    padTop: start * ROW_HEIGHT,
    padBottom: (total - end) * ROW_HEIGHT,
  }
}

/** 内容总高度（含 tag 行等外部行时由调用方自行叠加） */
export function totalHeightOf(total: number): number {
  return total * ROW_HEIGHT
}
