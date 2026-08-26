/**
 * Background service worker（D 域）。
 * 唯一职责：代 canvas 执行连通性检测（页面 fetch 受 CORS 限制，background 有 host_permissions）。
 */

import { checkUrl } from '../lib/connectivity'
import { isCheckUrlRequest, MSG_CHECK_URL, type CheckUrlResponse } from '../lib/messaging'

chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
  if (!isCheckUrlRequest(msg)) return false

  // 异步响应：返回 true 保持消息通道开放
  void checkUrl(msg.url, (input, init) => fetch(input, init))
    .then((result): CheckUrlResponse => ({ ok: true, result }))
    .catch((e): CheckUrlResponse => {
      console.warn('[BookmarkCanvas] background 检测异常:', e)
      return { ok: false, error: String(e) }
    })
    .then(sendResponse)
  return true
})

// 保持 module 活性引用，避免打包器 tree-shake 消息常量
export const MESSAGE_TYPE = MSG_CHECK_URL
