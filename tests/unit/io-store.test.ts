import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBookmarksStore } from '../../src/stores/bookmarks'
import { useIoStore } from '../../src/stores/io'

import { resetChromeStore } from './setup'

const TREE = {
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: '书签栏',
      parentId: '0',
      children: [
        { id: 'b1', title: '已有', url: 'https://a.example/', parentId: '1' },
        { id: 'd1', title: '工作', parentId: '1', children: [] },
      ],
    },
    { id: '2', title: '其他书签', parentId: '0', children: [] },
  ],
}

async function load() {
  vi.mocked(chrome.bookmarks.getTree).mockResolvedValue([TREE])
  const bookmarks = useBookmarksStore()
  await bookmarks.load()
  return bookmarks
}

/** 极简 fake DOM（parseNetscapeHtml 的 El 形状） */
interface FakeEl {
  tagName?: string
  getAttribute(name: string): string | null
  textContent?: string | null
  children?: FakeEl[]
}
function el(
  tagName: string,
  opts: { attrs?: Record<string, string>; text?: string; children?: FakeEl[] } = {},
): FakeEl {
  const attrs = Object.fromEntries(Object.entries(opts.attrs ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  return { tagName, getAttribute: (n) => attrs[n.toLowerCase()] ?? null, textContent: opts.text ?? '', children: opts.children }
}
const DT = (child: FakeEl): FakeEl => el('DT', { children: [child] })

function installFakeDomParser(els: FakeEl[]) {
  ;(globalThis as Record<string, unknown>).DOMParser = class {
    parseFromString() {
      return { querySelectorAll: () => els }
    }
  }
}

let idSeq = 0
function uniqueCreate() {
  vi.mocked(chrome.bookmarks.create).mockImplementation(async (p: unknown) => {
    const arg = p as { parentId: string; title: string; url?: string }
    return { id: `gen-${++idSeq}`, parentId: arg.parentId, title: arg.title, url: arg.url } as never
  })
}

describe('io store：loadPreview（L3/L4）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
    delete (globalThis as Record<string, unknown>).DOMParser
  })

  it('JSON 快照：统计与重复预检计数', async () => {
    await load()
    const io = useIoStore()
    const backup = {
      app: 'BookmarkCanvas',
      version: 1,
      exportedAt: 123,
      tree: [
        { title: '甲', url: 'https://a.example' },
        { title: '新页', url: 'https://new.example/' },
        { title: '夹', url: null, children: [{ title: '乙', url: 'https://B.example/path//' }] },
      ],
    }
    io.loadPreview(JSON.stringify(backup))
    expect(io.previewError).toBeNull()
    expect(io.preview?.source).toBe('json')
    expect(io.preview?.stats).toEqual({ dirs: 1, bookmarks: 3 })
    expect(io.preview?.duplicates).toBe(1) // 甲（https://a.example 归一同已有 b1）
  })

  it('HTML：走 DOMParser 解析', async () => {
    await load()
    const io = useIoStore()
    installFakeDomParser([
      el('DL', {
        children: [
          DT(el('A', { attrs: { href: 'https://a.example/' }, text: '甲' })),
          DT(el('A', { attrs: { href: 'https://fresh.example/' }, text: '新页' })),
        ],
      }),
    ])
    io.loadPreview('<!DOCTYPE NETSCAPE-Bookmark-file-1>...')
    expect(io.previewError).toBeNull()
    expect(io.preview?.source).toBe('html')
    expect(io.preview?.stats).toEqual({ dirs: 0, bookmarks: 2 })
    expect(io.preview?.duplicates).toBe(1)
  })

  it('非法内容置 previewError', async () => {
    await load()
    const io = useIoStore()
    io.loadPreview('')
    expect(io.previewError).toBe('invalidFile')
    io.loadPreview('{"app":"BookmarkCanvas","version":2,"tree":[]}')
    expect(io.previewError).toBe('unsupported-version')
    io.loadPreview('not json and not html')
    expect(io.previewError).toBe('invalidFile')
    installFakeDomParser([el('DL', { children: [] })])
    io.loadPreview('<html></html>')
    expect(io.previewError).toBe('invalidFile')
  })
})

describe('io store：runImport（L5~L8）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
    delete (globalThis as Record<string, unknown>).DOMParser
    idSeq = 0
  })

  const BACKUP = JSON.stringify({
    app: 'BookmarkCanvas',
    version: 1,
    exportedAt: 123,
    tree: [
      { title: '甲', url: 'https://a.example' }, // 与现有重复
      { title: '新页', url: 'https://new.example/' },
      { title: '夹', url: null, children: [{ title: '深层', url: 'https://deep.example/' }] },
    ],
  })

  it('导入到书签栏根；skipDuplicates=true 跳过重复；进度与结果正确', async () => {
    await load()
    uniqueCreate()
    const io = useIoStore()
    io.loadPreview(BACKUP)
    const r = await io.runImport(true)
    expect(r).toEqual({ created: 3, skipped: 1, failed: 0 })
    // 落点：书签栏 = 根的第一个目录子级 '1'；跳过的「甲」不创建
    const calls = vi.mocked(chrome.bookmarks.create).mock.calls.map((c) => c[0] as { parentId: string; title?: string })
    expect(calls.every((c) => c.parentId === '1' || c.parentId.startsWith('gen-'))).toBe(true)
    expect(calls.some((c) => c.title === '夹')).toBe(true)
    expect(calls.some((c) => c.title === '甲')).toBe(false)
    // 导入完成后预览清空
    expect(io.preview).toBeNull()
    expect(io.importing).toBe(false)
  })

  it('skipDuplicates=false 全量导入', async () => {
    await load()
    uniqueCreate()
    const io = useIoStore()
    io.loadPreview(BACKUP)
    const r = await io.runImport(false)
    expect(r).toEqual({ created: 4, skipped: 0, failed: 0 })
  })

  it('创建失败计入 failed 并继续；父成功则子树照常创建', async () => {
    await load()
    vi.mocked(chrome.bookmarks.create).mockImplementation(async (p: unknown) => {
      const arg = p as { parentId: string; title: string; url?: string }
      // 「新页」失败
      if (arg.title === '新页') throw new Error('boom')
      return { id: `gen-${++idSeq}`, parentId: arg.parentId, title: arg.title, url: arg.url } as never
    })
    const io = useIoStore()
    io.loadPreview(BACKUP)
    const r = await io.runImport(true)
    expect(r).toEqual({ created: 2, skipped: 1, failed: 1 })
    const titles = vi.mocked(chrome.bookmarks.create).mock.calls.map(
      (c) => (c[0] as { title?: string }).title,
    )
    // 夹成功创建 -> 其子项「深层」照常创建；「新页」尝试过但抛错（created=2/failed=1 已验证）
    expect(titles).toContain('深层')
    expect(titles).toContain('新页')
  })
})
