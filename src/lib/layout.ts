/**
 * 目录表自动布局（F2）：DFS 网格，父上子下。
 * 纯函数：给定目录父子关系 -> 每个目录的画布坐标。
 */

export interface Point {
  x: number
  y: number
}

export interface PositionMap {
  [dirId: string]: Point
}

/** 表格尺寸常量，与 DirectoryTable 组件保持一致（B3：宽约 320px） */
export const TABLE_WIDTH = 320
export const TABLE_HEIGHT = 220
export const GRID_GAP = 40

export interface LayoutDirInfo {
  id: string
  parentId: string | null
}

/**
 * DFS 网格布局：x 轴 = DFS 序（列），y 轴 = 深度（行）。
 * 父节点永远在子节点正上方（父上子下）；每个节点独占一列，天然无重叠。
 * childrenOf 需返回按稳定顺序排列的直接子目录。
 */
export function autoLayout(
  dirs: LayoutDirInfo[],
  childrenOf: (dirId: string) => string[],
): PositionMap {
  const byId = new Map(dirs.map((d) => [d.id, d]))
  const positions: PositionMap = {}
  let column = 0
  const visited = new Set<string>()

  const dfs = (id: string, depth: number): void => {
    if (visited.has(id)) return
    visited.add(id)
    positions[id] = {
      x: column * (TABLE_WIDTH + GRID_GAP),
      y: depth * (TABLE_HEIGHT + GRID_GAP),
    }
    column++
    for (const childId of childrenOf(id)) {
      if (byId.has(childId)) dfs(childId, depth + 1)
    }
  }

  // 先从根开始，剩余游离节点（理论上不存在）追加到末尾
  for (const d of dirs) {
    if (d.parentId === null) dfs(d.id, 0)
  }
  for (const d of dirs) {
    if (!visited.has(d.id)) dfs(d.id, 0)
  }
  return positions
}

/**
 * 为新目录找空槽（F2「新目录就近/取下一空槽」）：
 * 优先复用网格中已有的空洞，否则取 max(x)+1 列的下一空位。
 */
export function findFreeSlot(positions: PositionMap, occupiedIds: Set<string>): Point {
  const taken = new Set<string>()
  let maxCol = -1
  let maxRow = 0
  const colStep = TABLE_WIDTH + GRID_GAP
  const rowStep = TABLE_HEIGHT + GRID_GAP

  for (const [dirId, p] of Object.entries(positions)) {
    if (!occupiedIds.has(dirId)) continue
    taken.add(`${Math.round(p.x / colStep)}:${Math.round(p.y / rowStep)}`)
    maxCol = Math.max(maxCol, Math.round(p.x / colStep))
    maxRow = Math.max(maxRow, Math.round(p.y / rowStep))
  }

  // 就近：从原点向右扫描第一个空洞
  for (let col = 0; col <= maxCol; col++) {
    for (let row = 0; row <= maxRow; row++) {
      if (!taken.has(`${col}:${row}`)) {
        return { x: col * colStep, y: row * rowStep }
      }
    }
  }
  // 下一空槽：新起一列
  return { x: (maxCol + 1) * colStep, y: 0 }
}

/** 清理已删除目录的持久化条目（F2） */
export function prunePositions(positions: PositionMap, liveIds: Set<string>): PositionMap {
  const next: PositionMap = {}
  for (const [dirId, p] of Object.entries(positions)) {
    if (liveIds.has(dirId)) next[dirId] = p
  }
  return next
}

/**
 * 重新布局（用户功能）：尽量竖向且铺满视口。
 * DFS 序（父子相邻）逐张向下装箱，当前列放不下时开新列（向右），整体水平居中。
 * heights 传真实表高（DOM 实测）；缺省退回估算值。
 */
export function columnLayout(
  dirs: LayoutDirInfo[],
  childrenOf: (dirId: string) => string[],
  viewportWidth: number,
  viewportHeight: number,
  heights: Record<string, number> = {},
): PositionMap {
  const byId = new Map(dirs.map((d) => [d.id, d]))
  // DFS 序：父目录永远排在其子目录之前（保持亲缘相邻）
  const order: string[] = []
  const visited = new Set<string>()
  const dfs = (id: string): void => {
    if (visited.has(id) || !byId.has(id)) return
    visited.add(id)
    order.push(id)
    for (const childId of childrenOf(id)) dfs(childId)
  }
  for (const d of dirs) {
    if (d.parentId === null) dfs(d.id)
  }
  for (const d of dirs) {
    if (!visited.has(d.id)) dfs(d.id)
  }

  const colStep = TABLE_WIDTH + GRID_GAP
  const positions: PositionMap = {}
  let col = 0
  let y = 0

  for (const id of order) {
    const h = heights[id] ?? TABLE_HEIGHT
    // 当前列已放内容且再放这张表会超出视口 -> 开新列
    if (y > 0 && y + h > viewportHeight - GRID_GAP) {
      col++
      y = 0
    }
    positions[id] = { x: col * colStep, y }
    y += h + GRID_GAP
  }

  // 整体水平居中（内容窄于视口时）
  const cols = col + 1
  const totalW = Math.max(0, cols * colStep - GRID_GAP)
  const offsetX = Math.max(0, (viewportWidth - totalW) / 2)
  if (offsetX > 0) {
    for (const p of Object.values(positions)) p.x += offsetX
  }
  return positions
}

/**
 * 随机打乱（用户功能）：所有表在视口范围内随机落位。
 * rng 可注入便于测试。
 */
export function randomLayout(
  dirIds: string[],
  viewportWidth: number,
  viewportHeight: number,
  rng: () => number = Math.random,
): PositionMap {
  const maxX = Math.max(0, viewportWidth - TABLE_WIDTH)
  const maxY = Math.max(0, viewportHeight - TABLE_HEIGHT)
  const positions: PositionMap = {}
  for (const id of dirIds) {
    positions[id] = { x: Math.round(rng() * maxX), y: Math.round(rng() * maxY) }
  }
  return positions
}

/** 所有表格的包围盒，供「适应内容」使用（A5） */
export function boundingBox(positions: PositionMap): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const entries = Object.values(positions)
  if (!entries.length) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of entries) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x + TABLE_WIDTH)
    maxY = Math.max(maxY, p.y + TABLE_HEIGHT)
  }
  return { minX, minY, maxX, maxY }
}
