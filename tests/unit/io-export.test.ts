import { describe, expect, it } from 'vitest'
import {
  BACKUP_VERSION,
  buildBackupFile,
  buildBackupNodes,
  buildNetscapeHtml,
  suggestFilename,
} from '../../src/lib/io/export'
import { flattenTree, type BookmarkTree } from '../../src/lib/tree'

const TREE: BookmarkTree = flattenTree({
  id: '0',
  title: '',
  dateAdded: 1000,
  children: [
    {
      id: '1',
      title: '书签栏',
      parentId: '0',
      dateAdded: 1100,
      children: [
        { id: 'b1', title: '甲 & <乙>', url: 'https://a.example/?q=1&x=2', parentId: '1', dateAdded: 1_500_000 },
        { id: 'd1', title: '工作', parentId: '1', dateAdded: 1_200_000, children: [
          { id: 'b2', title: '文档', url: 'https://docs.example/', parentId: 'd1', dateAdded: 1_300_000 },
        ] },
        { id: 'b3', title: '散书签', url: 'https://c.example/', parentId: '1', dateAdded: 1_400_000 },
      ],
    },
    { id: '2', title: '其他书签', parentId: '0', dateAdded: 1150, children: [] },
  ],
} as never)

const NOW = 1_785_000_000_000 // 任意固定时间戳

describe('buildBackupNodes / buildBackupFile（L2 JSON 快照）', () => {
  it('保留 childIds 原始混合顺序，书签为叶、目录带 children', () => {
    const nodes = buildBackupNodes(TREE, '0')
    expect(nodes.map((n) => n.title)).toEqual(['书签栏', '其他书签'])
    const bar = nodes[0]
    expect(bar.children?.map((n) => n.title)).toEqual(['甲 & <乙>', '工作', '散书签'])
    expect(bar.children?.[0]).toMatchObject({ url: 'https://a.example/?q=1&x=2', dateAdded: 1_500_000 })
    expect(bar.children?.[1].children?.[0]).toMatchObject({ url: 'https://docs.example/' })
  })

  it('BackupFile 结构：app/version/exportedAt', () => {
    const file = buildBackupFile(TREE, '0', NOW)
    expect(file.app).toBe('BookmarkCanvas')
    expect(file.version).toBe(BACKUP_VERSION)
    expect(file.exportedAt).toBe(NOW)
    expect(file.tree).toHaveLength(2)
  })

  it('rootId 不存在时返回空列表', () => {
    expect(buildBackupNodes(TREE, 'nope')).toEqual([])
  })
})

describe('buildNetscapeHtml（L1 Netscape HTML）', () => {
  const html = buildNetscapeHtml(TREE, '0')

  it('包含 Netscape 头与 UTF-8 声明', () => {
    expect(html).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>')
    expect(html).toContain('charset=UTF-8')
    expect(html).toContain('<H1>Bookmarks</H1>')
  })

  it('目录为 H3 + 嵌套 DL，书签为 A 标签', () => {
    expect(html).toContain('<DT><H3 ADD_DATE="1200">工作</H3>')
    expect(html).toContain('<DT><A HREF="https://docs.example/" ADD_DATE="1300">文档</A>')
    expect(html).toContain('<DT><A HREF="https://c.example/" ADD_DATE="1400">散书签</A>')
  })

  it('标题与 URL 属性做 HTML 转义', () => {
    expect(html).toContain('<DT><A HREF="https://a.example/?q=1&amp;x=2" ADD_DATE="1500">甲 &amp; &lt;乙&gt;</A>')
  })

  it('ADD_DATE 为秒级时间戳（ms / 1000）', () => {
    expect(html).toContain('ADD_DATE="1500">甲')
    expect(html).not.toContain('ADD_DATE="1500000"')
  })

  it('DL 嵌套配平', () => {
    expect((html.match(/<DL><p>/g) ?? []).length).toBe((html.match(/<\/DL><p>/g) ?? []).length)
  })
})

describe('suggestFilename', () => {
  it('bookmarkcanvas-YYYY-MM-DD.{ext}', () => {
    // 2026-09-25（本地时区构造）
    const d = new Date(2026, 8, 25, 12, 0, 0).getTime()
    expect(suggestFilename('json', d)).toBe('bookmarkcanvas-2026-09-25.json')
    expect(suggestFilename('html', d)).toBe('bookmarkcanvas-2026-09-25.html')
  })
})
