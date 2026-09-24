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
  'CONFIRM_ON',
  'CONFIRM_OFF',
  'THEME_LIGHT',
  'THEME_DARK',
  'CHECK_ALL',
  'EDIT',
  'DELETE',
  'FOLDER',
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
] as const

describe('ICONS 常量表', () => {
  it('包含全部 36 个槽位，无多余键', () => {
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
})
