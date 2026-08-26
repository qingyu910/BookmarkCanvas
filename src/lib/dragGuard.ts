/**
 * 拖拽后的 click 误触防护。
 * 拖行/拖表结束后，浏览器仍可能在原元素上补发一次 click；
 * 用短时间窗标记吞掉这次 click。
 */

let suppressUntil = 0

export function markDragEnd(): void {
  suppressUntil = performance.now() + 150
}

export function shouldSuppressClick(): boolean {
  return performance.now() < suppressUntil
}

/** 重置抑制窗口（仅供测试隔离模块级状态） */
export function reset(): void {
  suppressUntil = 0
}
