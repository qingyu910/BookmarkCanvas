/**
 * 目录表自动布局（F2）：DFS 网格，父上子下。
 * 纯函数：给定目录父子关系 -> 每个目录的画布坐标。
 */

export interface Point {
  x: number
  y: number
}

/** 表格位置（含层级）：z 由「点击前置层级」维护（bringToFront），缺省 = 基础层（DOM 序） */
export interface TablePos extends Point {
  z?: number
}

export interface PositionMap {
  [dirId: string]: TablePos
}

/** 表格尺寸常量，与 DirectoryTable 组件保持一致（B3：宽约 320px）。
 *  高度 = 表头 52 + 5 行 × 40（P1-1 后的行高）；仅作未挂载表的估算兜底，
 *  已挂载表一律用 DOM 实测高度。 */
export const TABLE_WIDTH = 320
export const TABLE_HEIGHT = 252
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
 * 表格层级前置（用户功能）：把 dirId 提到其余所有表之上（z = 其余最大 z + 1）。
 * 已严格高于其余所有表时返回 null（无变化，调用方跳过写入与持久化）。
 * 不改动入参，返回新 map。
 */
export function bringToFront(positions: PositionMap, dirId: string): PositionMap | null {
  const cur = positions[dirId]
  if (!cur) return null
  let maxOther = 0
  for (const [id, p] of Object.entries(positions)) {
    if (id !== dirId && p.z != null && p.z > maxOther) maxOther = p.z
  }
  if (cur.z != null && cur.z > maxOther) return null
  return { ...positions, [dirId]: { ...cur, z: maxOther + 1 } }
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
 * 随机打乱（用户功能）：洗牌后按列轮流分配，列内按真实表高竖向堆叠——严格不重叠。
 * 列数贴近视口宽高比；每列内容随机小偏移（≤ GRID_GAP）制造散落感；整体水平居中。
 * heights 传 DOM 实测表高（缺省退回估算 TABLE_HEIGHT，与 columnLayout 同约定）；
 * 表多时区域可超出视口，由「适应内容」兜底呈现。rng 可注入便于测试。
 */
export function randomLayout(
  dirIds: string[],
  viewportWidth: number,
  viewportHeight: number,
  heights: Record<string, number> = {},
  rng: () => number = Math.random,
): PositionMap {
  const positions: PositionMap = {}
  const n = dirIds.length
  if (!n) return positions

  const colStep = TABLE_WIDTH + GRID_GAP
  const aspect = viewportWidth > 0 && viewportHeight > 0 ? viewportWidth / viewportHeight : 16 / 9

  // 列数：贴近视口宽高比，且不超过目录数
  const cols = Math.min(n, Math.max(1, Math.round(Math.sqrt((n * aspect * TABLE_HEIGHT) / colStep))))

  // Fisher–Yates 洗牌
  const order = [...dirIds]
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }

  // 洗牌后的表轮流分配到各列（序号 i % cols），列内按真实高度自上而下堆叠
  const colContents: string[][] = Array.from({ length: cols }, () => [])
  const colHeights = new Array<number>(cols).fill(0)
  order.forEach((id, i) => {
    const col = i % cols
    colContents[col].push(id)
    colHeights[col] += (heights[id] ?? TABLE_HEIGHT) + GRID_GAP
  })

  // 整体按内容宽度水平居中（列宽固定 colStep）
  const totalW = cols * colStep - GRID_GAP
  const offsetX = Math.max(0, (viewportWidth - totalW) / 2)

  for (let col = 0; col < cols; col++) {
    // 每列整体随机下移 0~GRID_GAP（散落感；列间距由 colStep 保证不叠）
    const jitter = Math.round(rng() * GRID_GAP)
    let y = jitter
    for (const id of colContents[col]) {
      positions[id] = { x: Math.round(offsetX + col * colStep), y }
      y += (heights[id] ?? TABLE_HEIGHT) + GRID_GAP
    }
  }
  return positions
}

/**
 * 所有表格的包围盒，供「适应内容」使用（A5）。
 * heights 传 DOM 实测表高：缺省用 TABLE_HEIGHT 估算会把高表截掉，
 * 导致 fit 后底部仍超出视口（P0-2）。
 */
export function boundingBox(
  positions: PositionMap,
  heights: Record<string, number> = {},
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const entries = Object.entries(positions)
  if (!entries.length) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [id, p] of entries) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x + TABLE_WIDTH)
    maxY = Math.max(maxY, p.y + (heights[id] ?? TABLE_HEIGHT))
  }
  return { minX, minY, maxX, maxY }
}
