import { describe, expect, it } from 'vitest'
import { isCheckUrlRequest, MSG_CHECK_URL } from '../../src/lib/messaging'

describe('messaging', () => {
  describe('isCheckUrlRequest', () => {
    it('识别合法请求', () => {
      expect(isCheckUrlRequest({ type: MSG_CHECK_URL, url: 'https://example.com' })).toBe(true)
    })

    it('type 不匹配返回 false', () => {
      expect(isCheckUrlRequest({ type: 'other', url: 'https://example.com' })).toBe(false)
      expect(isCheckUrlRequest({})).toBe(false)
      expect(isCheckUrlRequest(null)).toBe(false)
      expect(isCheckUrlRequest(undefined)).toBe(false)
    })

    it('缺 url 返回 false', () => {
      expect(isCheckUrlRequest({ type: MSG_CHECK_URL })).toBe(false)
      expect(isCheckUrlRequest({ type: MSG_CHECK_URL, url: 123 })).toBe(false)
    })

    it('url 为空字符串仍为合法请求（空串是 string）', () => {
      expect(isCheckUrlRequest({ type: MSG_CHECK_URL, url: '' })).toBe(true)
    })
  })
})
