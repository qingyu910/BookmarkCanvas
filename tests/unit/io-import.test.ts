import { describe, expect, it } from 'vitest'
import {
  countImportNodes,
  parseJsonBackup,
  parseNetscapeHtml,
  planImport,
  type HtmlParser,
  type ImportNode,
} from '../../src/lib/io/import'
import { buildBackupFile } from '../../src/lib/io/export'
import { flattenTree, type BookmarkTree } from '../../src/lib/tree'
import { normalizeUrl } from '../../src/lib/dedupe'

interface FakeEl {
  tagName?: string
  getAttribute(name: string): string | null
  textContent?: string | null
  children?: FakeEl[]
}

function el(tagName: string, opts: { attrs?: Record<string, string>; text?: string; children?: FakeEl[] } = {}): FakeEl {
  // 真实 DOM 的 getAttribute 对 HTML 文档大小写不敏感，这里模拟：键统一小写后查找
  const attrs = Object.fromEntries(Object.entries(opts.attrs ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  return {
    tagName,
    getAttribute: (n) => attrs[n.toLowerCase()] ?? null,
    textContent: opts.text ?? '',
    children: opts.children,
  }
}

function fakeParser(els: FakeEl[]): HtmlParser {
  return { parseFromString: () => ({ querySelectorAll: () => els }) }
}

const DT = (child: FakeEl): FakeEl => el('DT', { children: [child] })
const A = (href: string, text: string, addDate?: string): FakeEl =>
  el('A', { attrs: addDate ? { href, add_date: addDate } : { href }, text })
const H3 = (text: string, attrs: Record<string, string> = {}): FakeEl => el('H3', { attrs, text })

describe('parseNetscapeHtml（L3 HTML 解析）', () => {
  it('书签与目录解析，嵌套 DL 挂到所属 H3，add_date 秒转毫秒', () => {
    const outer = el('DL', {
      children: [
        DT(A('https://a.example/', '甲', '1500')),
        DT(H3('工作')),
        el('DL', {
          children: [
            DT(A('https://docs.example/', '文档', '1600')),
            DT(H3('子目录')),
            el('DL', { children: [DT(A('https://deep.example/', '深层'))] }),
          ],
        }),
        DT(A('https://c.example/', '丙')),
      ],
    })
    const nodes = parseNetscapeHtml('<html/>', fakeParser([outer]))

    expect(nodes.map((n) => n.title)).toEqual(['甲', '工作', '丙'])
    const work = nodes[1]
    expect(work.url).toBeNull()
    expect(work.children?.map((n) => n.title)).toEqual(['文档', '子目录'])
    expect(nodes[0]).toMatchObject({ url: 'https://a.example/', dateAdded: 1_500_000 })
    expect(work.children?.[0].dateAdded).toBe(1_600_000)
    expect(work.children?.[1].children?.[0]).toMatchObject({ url: 'https://deep.example/' })
  })

  it('顶级 PERSONAL_TOOLBAR_FOLDER 目录的子项上提合并到外层', () => {
    const outer = el('DL', {
      children: [
        DT(H3('书签栏', { PERSONAL_TOOLBAR_FOLDER: 'true' })),
        el('DL', {
          children: [
            DT(A('https://a.example/', '甲')),
            DT(H3('工作')),
            el('DL', { children: [DT(A('https://docs.example/', '文档'))] }),
          ],
        }),
        DT(A('https://c.example/', '丙')),
      ],
    })
    const nodes = parseNetscapeHtml('<html/>', fakeParser([outer]))
    // 「书签栏」容器被丢弃，其子项（甲、工作）与丙平铺在外层
    expect(nodes.map((n) => n.title)).toEqual(['甲', '工作', '丙'])
    expect(nodes[1].children?.[0]).toMatchObject({ url: 'https://docs.example/' })
  })

  it('普通同名「书签栏」目录不受影响（无标记不 hoist）', () => {
    const outer = el('DL', {
      children: [DT(H3('书签栏')), el('DL', { children: [DT(A('https://a.example/', '甲'))] })],
    })
    const nodes = parseNetscapeHtml('<html/>', fakeParser([outer]))
    expect(nodes.map((n) => n.title)).toEqual(['书签栏'])
  })

  // HTML5 解析器（DOMParser/parse5）对未闭合 <DT> 的真实产物形态：嵌套 DL 被收进 DT 内部，
  // 而非 Netscape 原文的兄弟位置。形态用 parse5 实测核对过。
  const P = (): FakeEl => el('P')
  const DT_DIR = (h3: FakeEl, inner: FakeEl): FakeEl => el('DT', { children: [h3, inner, P()] })

  it('HTML5 解析后形态（嵌套 DL 在 DT 内部）也能正确挂子层', () => {
    const outer = el('DL', {
      children: [
        P(),
        DT(A('https://a.example/', '甲', '1500')),
        DT_DIR(
          H3('工作'),
          el('DL', {
            children: [
              DT(A('https://docs.example/', '文档', '1600')),
              DT_DIR(H3('子目录'), el('DL', { children: [DT(A('https://deep.example/', '深层'))] })),
            ],
          }),
        ),
        DT(A('https://c.example/', '丙')),
      ],
    })
    const nodes = parseNetscapeHtml('<html/>', fakeParser([outer]))

    expect(nodes.map((n) => n.title)).toEqual(['甲', '工作', '丙'])
    const work = nodes[1]
    expect(work.url).toBeNull()
    expect(work.children?.map((n) => n.title)).toEqual(['文档', '子目录'])
    expect(work.children?.[1].children?.[0]).toMatchObject({ url: 'https://deep.example/' })
    expect(nodes[0]).toMatchObject({ url: 'https://a.example/', dateAdded: 1_500_000 })
    expect(work.children?.[0].dateAdded).toBe(1_600_000)
  })

  it('HTML5 解析后形态下 Chrome 导出的顶级书签栏（toolbar 标记）子项上提合并', () => {
    const outer = el('DL', {
      children: [
        P(),
        DT_DIR(
          H3('书签栏', { PERSONAL_TOOLBAR_FOLDER: 'true' }),
          el('DL', {
            children: [
              DT(A('https://a.example/', '甲')),
              DT_DIR(H3('工作'), el('DL', { children: [DT(A('https://docs.example/', '文档'))] })),
            ],
          }),
        ),
      ],
    })
    const nodes = parseNetscapeHtml('<html/>', fakeParser([outer]))
    // 「书签栏」容器被丢弃，其子项平铺在外层
    expect(nodes.map((n) => n.title)).toEqual(['甲', '工作'])
    expect(nodes[1].children?.[0]).toMatchObject({ url: 'https://docs.example/' })
  })

  it('缺 href 的 A / 无法识别的 DT 被跳过；空结构返回空数组', () => {
    const outer = el('DL', {
      children: [DT(el('A', { text: '无 href' })), DT(el('SPAN', { text: '怪东西' })), DT(A('https://ok.example/', '甲'))],
    })
    expect(parseNetscapeHtml('<html/>', fakeParser([outer])).map((n) => n.title)).toEqual(['甲'])
    expect(parseNetscapeHtml('<html/>', fakeParser([]))).toEqual([])
  })
})

describe('parseJsonBackup（L3 JSON 校验）', () => {
  const TREE: BookmarkTree = flattenTree({
    id: '0',
    title: '',
    children: [
      { id: '1', title: '书签栏', parentId: '0', children: [
        { id: 'b1', title: '甲', url: 'https://a.example/', parentId: '1', dateAdded: 100 },
      ] },
    ],
  } as never)

  it('合法快照通过校验并原样返回', () => {
    const file = buildBackupFile(TREE, '0', 123456)
    const json = JSON.stringify(file)
    const parsed = parseJsonBackup(json)
    expect(parsed.version).toBe(1)
    expect(parsed.tree[0].title).toBe('书签栏')
    expect(parsed.tree[0].children?.[0]).toMatchObject({ url: 'https://a.example/', dateAdded: 100 })
  })

  it('非法 JSON / 版本不符 / 结构不合法分别抛错', () => {
    expect(() => parseJsonBackup('not json')).toThrow('invalid-json')
    expect(() => parseJsonBackup('{"app":"other","version":1,"tree":[]}')).toThrow('unsupported-version')
    expect(() => parseJsonBackup('{"app":"BookmarkCanvas","version":2,"tree":[]}')).toThrow('unsupported-version')
    expect(() => parseJsonBackup('{"app":"BookmarkCanvas","version":1,"tree":{}}')).toThrow('invalid-json')
    expect(() => parseJsonBackup('{"app":"BookmarkCanvas","version":1,"tree":[{"title":1}]}')).toThrow('invalid-json')
    expect(() => parseJsonBackup('{"app":"BookmarkCanvas","version":1,"tree":[{"title":"x","url":3}]}')).toThrow('invalid-json')
  })
})

describe('countImportNodes', () => {
  const nodes: ImportNode[] = [
    { title: '甲', url: 'https://a.example/' },
    { title: '工作', url: null, children: [
      { title: '文档', url: 'https://docs.example/' },
      { title: '空目录', url: null, children: [] },
    ] },
  ]
  it('目录含嵌套与空目录，书签计叶', () => {
    expect(countImportNodes(nodes)).toEqual({ dirs: 2, bookmarks: 2 })
  })
})

describe('planImport（L4 重复预检）', () => {
  // keys 等价于对下树跑 buildNormalizedKeySet：书签栏下 b1(https://a.example/)、b2(https://b.example/path/)
  const keys = new Set(['https://a.example', normalizeUrl('https://b.example/path/')!])

  const incoming: ImportNode[] = [
    { title: '甲（重复）', url: 'http://a.example' },
    { title: '新页', url: 'https://new.example/' },
    { title: '工作', url: null, children: [
      { title: '乙（重复）', url: 'https://b.example/path' },
      { title: '深层新页', url: 'https://deep.example/' },
    ] },
    { title: '全重复目录', url: null, children: [{ title: '乙2', url: 'https://B.example/path//' }] },
  ]

  it('skipDuplicates=false 原样透传', () => {
    const r = planImport(incoming, keys, false)
    expect(r.toCreate).toBe(incoming)
    expect(r.skipped).toBe(0)
  })

  it('跳过与现有树重复的书签（归一匹配），子项全被剔的空目录不导入', () => {
    const r = planImport(incoming, keys, true)
    expect(r.skipped).toBe(3) // 甲（重复）、乙（重复）、乙2（host 大小写 + 多重尾斜杠归一后命中）
    expect(r.toCreate.map((n) => n.title)).toEqual(['新页', '工作'])
    expect(r.toCreate[1].children?.map((n) => n.title)).toEqual(['深层新页'])
  })
})
