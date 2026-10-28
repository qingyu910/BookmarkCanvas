import { describe, expect, it } from 'vitest'
import { hostOf } from '../../src/lib/url'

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
