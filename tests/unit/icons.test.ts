import { describe, expect, it } from 'vitest'
import { ICONS } from '../../src/lib/icons'

/** 全部图标槽位（防误删键；新增槽位时同步补充） */
const EXPECTED_KEYS = [
  'ZOOM_IN',
  'ZOOM_OUT',
  'RESET',
  'FIT',
  'RELAYOUT',
  'SHUFFLE',
  'DICE',
  'CONFIRM_ON',
  'CONFIRM_OFF',
  'SETTINGS',
  'THEME_LIGHT',
  'THEME_DARK',
  'CHECK_ALL',
  'EDIT',
  'DELETE',
  'FOLDER',
  'FOLDER_PLUS',
  'STATUS_PENDING',
  'STATUS_CHECKING',
  'STATUS_REACHABLE',
  'STATUS_UNREACHABLE',
  'STATUS_UNCERTAIN',
  'STATUS_REDIRECT',
  'STATUS_REMAP',
  'SAVE',
  'CANCEL',
  'TRASH',
  'RESTORE',
  'CHEVRON_RIGHT',
  'COLLAPSE_ALL',
  'EXPAND_ALL',
  'SIDEBAR_HIDE',
  'SIDEBAR_SHOW',
  'BOOKMARK',
  'LANGUAGE',
  'SEARCH',
  'BROOM',
  'LIST_VIEW',
  'GRID_VIEW',
  'CLONE',
  'COPY_MD',
  'UNIQUE',
  'IMPORT',
  'EXPORT',
  'KEEP',
  'PALETTE',
  'FOCUS_ON',
  'FOCUS_OFF',
] as const

describe('ICONS 常量表', () => {
  it('槽位与预期清单完全一致（无缺失、无多余）', () => {
    expect(Object.keys(ICONS).sort()).toEqual([...EXPECTED_KEYS].sort())
  })

  it('所有常量值为 FontAwesome IconDefinition 形状', () => {
    for (const [name, value] of Object.entries(ICONS)) {
      expect(value, name).toHaveProperty('prefix')
      expect(value, name).toHaveProperty('iconName')
      expect(value, name).toHaveProperty('icon')
      expect(Array.isArray(value.icon), name).toBe(true)
    }
  })

  it('不同槽位不复用同一图标（防复制粘贴选重）', () => {
    const seen = new Map<string, string>()
    for (const [name, value] of Object.entries(ICONS)) {
      const key = `${value.prefix}:${value.iconName}`
      expect(seen.has(key), `${name} 与 ${seen.get(key)} 共用 ${key}`).toBe(false)
      seen.set(key, name)
    }
  })
})
