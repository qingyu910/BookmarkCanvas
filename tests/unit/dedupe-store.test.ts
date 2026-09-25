import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBookmarksStore } from '../../src/stores/bookmarks'
import { useDedupeStore } from '../../src/stores/dedupe'
import { useToastStore } from '../../src/stores/toast'
import { resetChromeStore } from './setup'

/** 样本：a.example 三份（dateAdded 不同），b.example 两份，c 一份 */
const TREE = {
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: '书签栏',
      parentId: '0',
      children: [
        { id: 'b1', title: '甲', url: 'https://a.example/', parentId: '1', dateAdded: 100 },
        { id: 'b2', title: '甲2', url: 'https://a.example', parentId: '1', dateAdded: 300 },
        { id: 'd1', title: '工作', parentId: '1', children: [
          { id: 'b3', title: '甲3', url: 'HTTP://A.EXAMPLE/', parentId: 'd1', dateAdded: 200 },
          { id: 'b4', title: '乙', url: 'https://b.example/path', parentId: 'd1', dateAdded: 50 },
        ] },
        { id: 'b5', title: '乙2', url: 'https://b.example/path/', parentId: '1', dateAdded: 60 },
        { id: 'b6', title: '丙', url: 'https://c.example/', parentId: '1', dateAdded: 70 },
      ],
    },
  ],
}

async function load() {
  vi.mocked(chrome.bookmarks.getTree).mockResolvedValue([TREE])
  const bookmarks = useBookmarksStore()
  await bookmarks.load()
  return bookmarks
}

describe('dedupe store（K 域）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetChromeStore()
    vi.mocked(chrome.bookmarks.remove).mockResolvedValue(undefined)
  })

  it('scan：分组 + 默认勾选全部非保留项', async () => {
    await load()
    const dedupe = useDedupeStore()
    dedupe.scan()
    expect(dedupe.scanned).toBe(true)
    expect(dedupe.groups).toHaveLength(2)
    // first 策略：a 组保留 b1（DFS 首个），b 组保留 b4
    expect(dedupe.groups[0].keepId).toBe('b1')
    expect(dedupe.groups[1].keepId).toBe('b4')
    expect(dedupe.selected).toEqual(new Set(['b2', 'b3', 'b5']))
    expect(dedupe.selectedCount).toBe(3)
  })

  it('setStrategy(latest)：keepId 重算、勾选重置', async () => {
    await load()
    const dedupe = useDedupeStore()
    dedupe.scan()
    dedupe.setStrategy('latest')
    expect(dedupe.groups[0].keepId).toBe('b2') // a 组：dateAdded 300 最大
    expect(dedupe.groups[1].keepId).toBe('b5') // b 组：b5(60) > b4(50)
    expect(dedupe.selected).toEqual(new Set(['b1', 'b3', 'b4']))
    // 同策略重复设置不重置勾选
    dedupe.selected = new Set(['b1'])
    dedupe.setStrategy('latest')
    expect(dedupe.selected).toEqual(new Set(['b1']))
  })

  it('setKeep：保留项切换，原保留项转入待删', async () => {
    await load()
    const dedupe = useDedupeStore()
    dedupe.scan()
    const key = dedupe.groups[0].key
    dedupe.setKeep(key, 'b3')
    expect(dedupe.groups[0].keepId).toBe('b3')
    expect(dedupe.selected).toEqual(new Set(['b2', 'b1', 'b5']))
  })

  it('deleteSelected：逐条删除、结果移除、toast 汇总', async () => {
    await load()
    const dedupe = useDedupeStore()
    dedupe.scan()
    await dedupe.deleteSelected()
    expect(chrome.bookmarks.remove).toHaveBeenCalledTimes(3)
    expect(dedupe.groups).toHaveLength(0) // 全删光后组均不足 2 项
    expect(dedupe.selectedCount).toBe(0)
    expect(dedupe.deletedCount).toBe(3)
    const toast = useToastStore()
    expect(toast.items).toHaveLength(1)
    expect(toast.items[0].kind).toBe('info')
  })

  it('deleteSelected：失败项保留在结果中', async () => {
    let calls = 0
    vi.mocked(chrome.bookmarks.remove).mockImplementation(async () => {
      if (++calls === 1) throw new Error('boom')
    })
    await load()
    const dedupe = useDedupeStore()
    dedupe.scan()
    await dedupe.deleteSelected()
    expect(dedupe.deletedCount).toBe(2)
    expect(dedupe.selectedCount).toBe(1) // 失败的 b2 仍在勾选中
    // b3/b5 已移出结果 -> a 组剩 [b1, b2]；b 组只剩 b4 整组消失
    expect(dedupe.groups).toHaveLength(1)
    expect(dedupe.groups[0].members.map((m) => m.id)).toEqual(['b1', 'b2'])
    const toast = useToastStore()
    expect(toast.items[0].kind).toBe('error')
  })

  it('toggle / selectAll / clearSelection', async () => {
    await load()
    const dedupe = useDedupeStore()
    dedupe.scan()
    dedupe.toggle('b2')
    expect(dedupe.selectedCount).toBe(2)
    dedupe.selectAll()
    expect(dedupe.selectedCount).toBe(3)
    dedupe.clearSelection()
    expect(dedupe.selectedCount).toBe(0)
  })

  it('reset：退出视图清态', async () => {
    await load()
    const dedupe = useDedupeStore()
    dedupe.scan()
    dedupe.reset()
    expect(dedupe.scanned).toBe(false)
    expect(dedupe.groups).toHaveLength(0)
    expect(dedupe.deletedCount).toBe(0)
  })
})
