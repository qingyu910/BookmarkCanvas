import { describe, expect, it } from 'vitest'
import { hostOf, isAllowedBookmarkUrl } from '../../src/lib/url'

describe('hostOf（P0-1 行内只显示域名）', () => {
  it('剥离协议与路径，返回 host', () => {
    expect(hostOf('https://github.com/')).toBe('github.com')
    expect(hostOf('https://developer.mozilla.org/zh-CN/docs/Web/API')).toBe('developer.mozilla.org')
    expect(hostOf('http://localhost:5173/canvas')).toBe('localhost')
  })

  it('去掉 www. 前缀（保留其它子域）', () => {
    expect(hostOf('https://www.bilibili.com/video/BV1')).toBe('bilibili.com')
    expect(hostOf('https://docs.github.com/en')).toBe('docs.github.com')
  })

  it('保留端口之外的查询与哈希不影响结果', () => {
    expect(hostOf('https://example.com:8443/a?b=1#c')).toBe('example.com')
    expect(hostOf('https://example.com?q=1')).toBe('example.com')
  })

  it('非法/无 host 的协议不返回空串', () => {
    expect(hostOf('chrome://extensions')).toBe('extensions')
    expect(hostOf('not a url')).toBe('not')
    expect(hostOf('')).toBe('')
    expect(hostOf('   ')).toBe('')
  })
})

describe('isAllowedBookmarkUrl（写入白名单）', () => {
  it('放行常见可导航协议', () => {
    for (const u of [
      'https://example.com/a',
      'http://localhost:3000',
      'ftp://files.example.com/x',
      'file:///C:/docs/a.html',
      'chrome://bookmarks',
      'about:blank',
    ]) {
      expect(isAllowedBookmarkUrl(u)).toBe(true)
    }
  })

  it('拒绝脚本/数据等危险协议与非法输入', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html,<script>x</script>', '', '   ', 'not a url']) {
      expect(isAllowedBookmarkUrl(u)).toBe(false)
    }
  })
})
