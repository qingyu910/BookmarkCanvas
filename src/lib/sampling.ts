/**
 * 随机抽样（popup「随机」tab）。
 * Fisher–Yates 部分洗牌：O(n) 拷贝 + O(count) 交换，不修改入参。
 * rng 可注入，便于单测；rng() 返回 [0, 1) 之外的异常值时也会夹紧，避免越界。
 */
export function sampleN<T>(items: readonly T[], count: number, rng: () => number = Math.random): T[] {
  if (!items.length || count <= 0) return []
  const size = Math.min(Math.floor(count), items.length)
  const pool = items.slice()

  for (let i = 0; i < size; i++) {
    const span = pool.length - i
    const raw = Math.floor(rng() * span)
    const offset = Math.min(span - 1, Math.max(0, Number.isFinite(raw) ? raw : 0))
    const j = i + offset
    const tmp = pool[i]
    pool[i] = pool[j]
    pool[j] = tmp
  }

  return pool.slice(0, size)
}
