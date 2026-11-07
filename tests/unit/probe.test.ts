import { describe, expect, it } from 'vitest'
import {
  gateProbe,
  isPrivateHost,
  isProbeableUrl,
  originPatternOf,
} from '../../src/lib/probe'

describe('probe 探测目标策略', () => {
  it('仅接受 http/https 绝对地址', () => {
    expect(isProbeableUrl('https://example.com/a')).toBe(true)
    expect(isProbeableUrl('http://example.com')).toBe(true)
    expect(isProbeableUrl('chrome://bookmarks')).toBe(false)
    expect(isProbeableUrl('file:///tmp/a.html')).toBe(false)
    expect(isProbeableUrl('javascript:alert(1)')).toBe(false)
    expect(isProbeableUrl('not a url')).toBe(false)
  })

  it('识别内网与本机地址', () => {
    for (const u of [
      'http://localhost:3000',
      'http://127.0.0.1',
      'http://10.0.0.5',
      'http://192.168.1.1',
      'http://172.20.0.1',
      'http://169.254.1.1',
      'http://[::1]/',
      'http://0.0.0.0',
    ]) {
      expect(isPrivateHost(u)).toBe(true)
    }
    expect(isPrivateHost('https://example.com')).toBe(false)
    expect(isPrivateHost('https://172.32.0.1')).toBe(false)
  })

  it('originPatternOf 只保留协议与主机', () => {
    expect(originPatternOf('https://example.com/a/b?q=1')).toBe('https://example.com/*')
    expect(originPatternOf('http://localhost:8080/x')).toBe('http://localhost/*')
    expect(originPatternOf('chrome://bookmarks')).toBeNull()
    expect(originPatternOf('broken')).toBeNull()
  })

  it('gateProbe：合法公网 + 已授权 -> 放行；否则给出原因', () => {
    expect(gateProbe('https://example.com', () => true)).toEqual({
      ok: true,
      pattern: 'https://example.com/*',
    })
    expect(gateProbe('https://example.com', () => false)).toEqual({
      ok: false,
      reason: 'no-permission',
    })
    expect(gateProbe('http://127.0.0.1', () => true)).toEqual({
      ok: false,
      reason: 'private',
    })
    expect(gateProbe('javascript:void(0)', () => true)).toEqual({
      ok: false,
      reason: 'invalid',
    })
  })
})
