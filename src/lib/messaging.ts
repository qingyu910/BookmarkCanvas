/**
 * canvas <-> background 消息协议（D 域）。
 */

import type { CheckResult } from './connectivity'

export const MSG_CHECK_URL = 'fb:check-url' as const

export interface CheckUrlRequest {
  type: typeof MSG_CHECK_URL
  url: string
}

export type CheckUrlResponse =
  | { ok: true; result: CheckResult }
  | { ok: false; error: string }

export function isCheckUrlRequest(msg: unknown): msg is CheckUrlRequest {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as Record<string, unknown>).type === MSG_CHECK_URL &&
    typeof (msg as Record<string, unknown>).url === 'string'
  )
}

/**
 * canvas 侧调用：向 background 请求检测某 URL。
 * @deprecated 画布页改为直接 fetch（不走 background），见 CLAUDE.md「连通性检测在画布页直接 fetch」。
 *   此函数仅保留协议定义，新代码勿调用。
 */
export function requestCheckUrl(url: string): Promise<CheckUrlResponse> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: MSG_CHECK_URL, url } satisfies CheckUrlRequest, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message ?? 'runtime error' })
        return
      }
      resolve((res ?? { ok: false, error: 'empty response' }) as CheckUrlResponse)
    })
  })
}
