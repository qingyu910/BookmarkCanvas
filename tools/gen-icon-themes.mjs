#!/usr/bin/env node
/**
 * 图标主题数据生成器：为扩展生成 src/lib/iconThemeData.ts
 * - 线性主题（lucide/tabler/ph/ri/bi/ms）：批量接口取 path 数据，运行时 currentColor 渲染
 * - 彩色主题（noto/fluent-emoji/twemoji/flat-color-icons）：候选名探测单图标接口，整串 SVG 内联
 * 用法：node tools/gen-icon-themes.mjs（需要联网访问 api.iconify.design）
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const OUT = join(here, '..', 'src', 'lib', 'iconThemeData.ts')

// 主题 id → Iconify prefix（fa 不需要数据，走原生 FontAwesomeIcon）
const SETS = {
  lucide: 'lucide', tabler: 'tabler', ph: 'ph', ri: 'ri', bi: 'bi', ms: 'material-symbols',
  noto: 'noto', fluent: 'fluent-emoji', twemoji: 'twemoji', flat: 'flat-color-icons',
}
const COLORFUL = new Set(['noto', 'fluent', 'twemoji', 'flat'])

// [语义键, fa名, 线性套映射 {lucide,tabler,ph,ri,bi,ms}]
const ROWS = [
  ['ZOOM_IN','magnifying-glass-plus',{lucide:'zoom-in',tabler:'zoom-in',ph:'magnifying-glass-plus',ri:'zoom-in-line',bi:'zoom-in',ms:'zoom-in-rounded'}],
  ['ZOOM_OUT','magnifying-glass-minus',{lucide:'zoom-out',tabler:'zoom-out',ph:'magnifying-glass-minus',ri:'zoom-out-line',bi:'zoom-out',ms:'zoom-out-rounded'}],
  ['RESET','house',{lucide:'house',tabler:'home',ph:'house',ri:'home-line',bi:'house',ms:'home-rounded'}],
  ['FIT','expand',{lucide:'maximize',tabler:'maximize',ph:'arrows-out',ri:'expand-diagonal-line',bi:'arrows-fullscreen',ms:'open-in-full-rounded'}],
  ['RELAYOUT','table-cells-large',{lucide:'layout-grid',tabler:'layout-grid',ph:'grid-four',ri:'grid-line',bi:'grid-3x3-gap',ms:'grid-view-rounded'}],
  ['SHUFFLE','shuffle',{lucide:'shuffle',tabler:'arrows-shuffle',ph:'shuffle',ri:'shuffle-line',bi:'shuffle',ms:'shuffle-rounded'}],
  ['CONFIRM_ON','bell',{lucide:'bell',tabler:'bell',ph:'bell',ri:'bell-line',bi:'bell',ms:'notifications-rounded'}],
  ['CONFIRM_OFF','bell-slash',{lucide:'bell-off',tabler:'bell-off',ph:'bell-slash',ri:'notification-off-line',bi:'bell-slash',ms:'notifications-off-rounded'}],
  ['BROOM','broom',{lucide:'eraser',tabler:'eraser',ph:'broom',ri:'brush-line',bi:'eraser',ms:'cleaning-services-rounded'}],
  ['CLONE','clone',{lucide:'copy',tabler:'copy',ph:'copy',ri:'file-copy-line',bi:'copy',ms:'content-copy-rounded'}],
  ['IMPORT','file-import',{lucide:'import',tabler:'file-import',ph:'file-arrow-down',ri:'file-download-line',bi:'box-arrow-in-down',ms:'download-rounded'}],
  ['EXPORT','file-export',{lucide:'file-up',tabler:'file-export',ph:'file-arrow-up',ri:'file-upload-line',bi:'box-arrow-up',ms:'upload-rounded'}],
  ['TRASH','recycle',{lucide:'recycle',tabler:'recycle',ph:'recycle',ri:'recycle-line',bi:'recycle',ms:'recycling-rounded'}],
  ['CHECK_ALL','bolt',{lucide:'zap',tabler:'bolt',ph:'lightning',ri:'flashlight-line',bi:'lightning-charge',ms:'bolt-rounded'}],
  ['STATUS_PENDING','circle-question',{lucide:'circle-help',tabler:'help',ph:'question',ri:'question-line',bi:'question-circle',ms:'help-rounded'}],
  ['STATUS_CHECKING','spinner',{lucide:'loader-circle',tabler:'loader-2',ph:'circle-notch',ri:'loader-4-line',bi:'arrow-repeat',ms:'progress-activity-rounded'}],
  ['STATUS_REACHABLE','circle-check',{lucide:'circle-check',tabler:'circle-check',ph:'check-circle',ri:'checkbox-circle-line',bi:'check-circle',ms:'check-circle-rounded'}],
  ['STATUS_UNREACHABLE','circle-xmark',{lucide:'circle-x',tabler:'circle-x',ph:'x-circle',ri:'close-circle-line',bi:'x-circle',ms:'cancel-rounded'}],
  ['STATUS_UNCERTAIN','shield-halved',{lucide:'shield-half',tabler:'shield-half',ph:'shield-warning',ri:'shield-cross-line',bi:'shield-exclamation',ms:'gpp-maybe-rounded'}],
  ['STATUS_REDIRECT','arrow-up-right-from-square',{lucide:'external-link',tabler:'external-link',ph:'arrow-square-out',ri:'external-link-line',bi:'box-arrow-up-right',ms:'open-in-new-rounded'}],
  ['STATUS_REMAP','right-left',{lucide:'arrow-right-left',tabler:'arrows-exchange',ph:'arrows-left-right',ri:'arrow-left-right-line',bi:'arrow-left-right',ms:'swap-horiz-rounded'}],
  ['EDIT','pencil',{lucide:'pencil',tabler:'pencil',ph:'pencil',ri:'edit-line',bi:'pencil',ms:'edit-rounded'}],
  ['DELETE','trash-can',{lucide:'trash-2',tabler:'trash',ph:'trash',ri:'delete-bin-line',bi:'trash',ms:'delete-rounded'}],
  ['SAVE','check',{lucide:'check',tabler:'check',ph:'check',ri:'check-line',bi:'check-lg',ms:'check-rounded'}],
  ['CANCEL','xmark',{lucide:'x',tabler:'x',ph:'x',ri:'close-line',bi:'x-lg',ms:'close-rounded'}],
  ['THEME_LIGHT','sun',{lucide:'sun',tabler:'sun',ph:'sun',ri:'sun-line',bi:'sun',ms:'light-mode-rounded'}],
  ['THEME_DARK','moon',{lucide:'moon',tabler:'moon',ph:'moon',ri:'moon-line',bi:'moon-stars',ms:'dark-mode-rounded'}],
  ['LANGUAGE','globe',{lucide:'globe',tabler:'world',ph:'globe',ri:'global-line',bi:'globe',ms:'language-rounded'}],
  ['SEARCH','magnifying-glass',{lucide:'search',tabler:'search',ph:'magnifying-glass',ri:'search-line',bi:'search',ms:'search-rounded'}],
  ['FOLDER','folder',{lucide:'folder',tabler:'folder',ph:'folder',ri:'folder-line',bi:'folder',ms:'folder-rounded'}],
  ['BOOKMARK','bookmark',{lucide:'bookmark',tabler:'bookmark',ph:'bookmark',ri:'bookmark-line',bi:'bookmark',ms:'bookmark-rounded'}],
  ['CHEVRON_RIGHT','chevron-right',{lucide:'chevron-right',tabler:'chevron-right',ph:'caret-right',ri:'arrow-right-s-line',bi:'chevron-right',ms:'chevron-right-rounded'}],
  ['COLLAPSE_ALL','angles-up',{lucide:'chevrons-up',tabler:'chevrons-up',ph:'caret-double-up',ri:'arrow-up-double-line',bi:'chevron-double-up',ms:'keyboard-double-arrow-up-rounded'}],
  ['EXPAND_ALL','angles-down',{lucide:'chevrons-down',tabler:'chevrons-down',ph:'caret-double-down',ri:'arrow-down-double-line',bi:'chevron-double-down',ms:'keyboard-double-arrow-down-rounded'}],
  ['SIDEBAR_HIDE','angles-left',{lucide:'chevrons-left',tabler:'chevrons-left',ph:'caret-double-left',ri:'arrow-left-double-line',bi:'chevron-double-left',ms:'keyboard-double-arrow-left-rounded'}],
  ['SIDEBAR_SHOW','angles-right',{lucide:'chevrons-right',tabler:'chevrons-right',ph:'caret-double-right',ri:'arrow-right-double-line',bi:'chevron-double-right',ms:'keyboard-double-arrow-right-rounded'}],
  ['RESTORE','rotate-left',{lucide:'rotate-ccw',tabler:'rotate',ph:'arrow-counter-clockwise',ri:'arrow-go-back-line',bi:'arrow-counterclockwise',ms:'settings-backup-restore-rounded'}],
  ['LIST_VIEW','list',{lucide:'list',tabler:'list',ph:'list',ri:'list-unordered',bi:'list-ul',ms:'view-list-rounded'}],
  ['GRID_VIEW','grip',{lucide:'grip',tabler:'grip-horizontal',ph:'dots-nine',ri:'apps-2-line',bi:'grid',ms:'apps-rounded'}],
  ['UNIQUE','check-double',{lucide:'check-check',tabler:'checks',ph:'checks',ri:'check-double-line',bi:'check2-all',ms:'done-all-rounded'}],
  ['KEEP','thumbtack',{lucide:'pin',tabler:'pinned',ph:'push-pin',ri:'pushpin-line',bi:'pin',ms:'keep-rounded'}],
]

// 线性套个别候选名兜底
const FALLBACK = {
  'lucide:circle-help': ['help-circle', 'badge-help'],
  'lucide:trash-2': ['trash-2', 'trash'],
  'ms:progress-activity-rounded': ['progress-activity', 'loading-spinner'],
  'ms:language-rounded': ['language', 'translate-rounded'],
  'ms:apps-rounded': ['apps', 'grid-view-rounded'],
}

// 彩色套候选名（按序取首个 200）
const C4 = {
  RESET: { noto: ['house'], fluent: ['house'], twemoji: ['house'], flat: ['home'] },
  FIT: { flat: ['expand', 'maximize', 'resize'] },
  RELAYOUT: { flat: ['grid', 'grid-2x2'] },
  SHUFFLE: { noto: ['twisted-rightwards-arrows'], fluent: ['twisted-rightwards-arrows'], twemoji: ['twisted-rightwards-arrows'], flat: ['shuffle', 'data-flow'] },
  CONFIRM_ON: { noto: ['bell'], fluent: ['bell'], twemoji: ['bell'], flat: ['alarm', 'bell'] },
  CONFIRM_OFF: { noto: ['bell-with-slash'], fluent: ['bell-slash', 'bell-with-slash'], twemoji: ['bell-with-slash'] },
  BROOM: { noto: ['broom'], fluent: ['broom'], twemoji: ['broom'] },
  CLONE: { noto: ['clipboard', 'bookmark-tabs'], fluent: ['clipboard', 'bookmark-tabs'], twemoji: ['clipboard', 'bookmark-tabs'], flat: ['copy'] },
  IMPORT: { noto: ['inbox-tray'], fluent: ['inbox-tray'], twemoji: ['inbox-tray'], flat: ['download'] },
  EXPORT: { noto: ['outbox-tray'], fluent: ['outbox-tray'], twemoji: ['outbox-tray'], flat: ['upload'] },
  TRASH: { noto: ['wastebasket'], fluent: ['wastebasket'], twemoji: ['wastebasket'], flat: ['waste', 'empty-trash', 'full-trash'] },
  CHECK_ALL: { noto: ['high-voltage'], fluent: ['high-voltage'], twemoji: ['high-voltage'], flat: ['flash', 'lightning'] },
  STATUS_PENDING: { noto: ['red-question-mark', 'question-mark'], fluent: ['question-mark', 'red-question-mark'], twemoji: ['red-question-mark', 'question-mark'], flat: ['question', 'about', 'info'] },
  STATUS_CHECKING: { noto: ['hourglass-not-done', 'hourglass-done'], fluent: ['hourglass-not-done'], twemoji: ['hourglass-not-done'], flat: ['timer', 'clock'] },
  STATUS_REACHABLE: { noto: ['check-mark-button'], fluent: ['check-mark-button'], twemoji: ['check-mark-button'], flat: ['ok', 'check'] },
  STATUS_UNREACHABLE: { noto: ['cross-mark-button'], fluent: ['cross-mark-button'], twemoji: ['cross-mark-button'], flat: ['cancel', 'delete-sign'] },
  STATUS_UNCERTAIN: { noto: ['shield'], fluent: ['shield'], twemoji: ['shield'], flat: ['security', 'safe', 'shield'] },
  STATUS_REDIRECT: { noto: ['link'], fluent: ['link'], twemoji: ['link'], flat: ['link', 'external'] },
  STATUS_REMAP: { noto: ['left-right-arrow'], fluent: ['left-right-arrow'], twemoji: ['left-right-arrow'], flat: ['arrows', 'left-right'] },
  EDIT: { noto: ['pencil'], fluent: ['pencil'], twemoji: ['pencil'], flat: ['pencil', 'edit-image', 'edit'] },
  DELETE: { noto: ['wastebasket'], fluent: ['wastebasket'], twemoji: ['wastebasket'], flat: ['waste', 'empty-trash'] },
  SAVE: { noto: ['check-mark'], fluent: ['check-mark'], twemoji: ['check-mark'], flat: ['ok'] },
  CANCEL: { noto: ['cross-mark'], fluent: ['cross-mark'], twemoji: ['cross-mark'], flat: ['cancel'] },
  THEME_LIGHT: { noto: ['sun'], fluent: ['sun'], twemoji: ['sun'], flat: ['sun', 'summer'] },
  THEME_DARK: { noto: ['crescent-moon'], fluent: ['crescent-moon'], twemoji: ['crescent-moon'] },
  LANGUAGE: { noto: ['globe-showing-americas'], fluent: ['globe-showing-americas'], twemoji: ['globe-showing-americas'], flat: ['globe', 'earth'] },
  SEARCH: { noto: ['magnifying-glass-tilted-left'], fluent: ['magnifying-glass-tilted-left'], twemoji: ['magnifying-glass-tilted-left'], flat: ['search', 'google-custom-search'] },
  FOLDER: { noto: ['file-folder'], fluent: ['file-folder'], twemoji: ['file-folder'], flat: ['opened-folder', 'folder'] },
  BOOKMARK: { noto: ['bookmark'], fluent: ['bookmark', 'bookmark-tabs'], twemoji: ['bookmark'], flat: ['bookmark'] },
  CHEVRON_RIGHT: { noto: ['right-arrow'], fluent: ['right-arrow'], twemoji: ['right-arrow'], flat: ['forward', 'arrow-right', 'next'] },
  COLLAPSE_ALL: { noto: ['fast-up-button'], fluent: ['fast-up-button'], twemoji: ['fast-up-button'] },
  EXPAND_ALL: { noto: ['fast-down-button'], fluent: ['fast-down-button'], twemoji: ['fast-down-button'] },
  SIDEBAR_HIDE: { noto: ['left-arrow'], fluent: ['left-arrow'], twemoji: ['left-arrow'], flat: ['previous', 'back'] },
  SIDEBAR_SHOW: { noto: ['right-arrow'], fluent: ['right-arrow'], twemoji: ['right-arrow'], flat: ['next', 'forward'] },
  RESTORE: { noto: ['counterclockwise-arrows-button'], fluent: ['counterclockwise-arrows-button'], twemoji: ['counterclockwise-arrows-button'], flat: ['undo'] },
  LIST_VIEW: { flat: ['list', 'survey'] },
  GRID_VIEW: { flat: ['grid', 'statistics'] },
  KEEP: { noto: ['pushpin'], fluent: ['pushpin'], twemoji: ['pushpin'], flat: ['pin'] },
}

const names = {} // theme -> key -> iconName
const bodies = {} // theme -> iconName -> {b,w,h}
const colorfulSvgs = {} // theme -> key -> full svg
const wrap = (body, w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 ${w ?? 24} ${h ?? 24}">${body}</svg>`

async function fetchMono(theme) {
  const prefix = SETS[theme]
  const map = {}
  for (const [key, , m] of ROWS) map[key] = m[theme]
  const res = await fetch(`https://api.iconify.design/${prefix}.json?icons=${[...new Set(Object.values(map))].join(',')}`)
  if (!res.ok) throw new Error(`${prefix}: HTTP ${res.status}`)
  const data = await res.json()
  const resolve = (n) => data.icons?.[n] ?? (data.aliases?.[n] ? data.icons?.[data.aliases[n].parent] : undefined)
  names[theme] = {}
  bodies[theme] = {}
  const missing = []
  for (const [key, iconName] of Object.entries(map)) {
    const icon = resolve(iconName)
    if (icon) {
      names[theme][key] = iconName
      bodies[theme][iconName] = { b: icon.body, w: icon.width ?? data.width ?? 24, h: icon.height ?? data.height ?? 24 }
    } else missing.push(key)
  }
  for (const key of missing) {
    const primary = map[key]
    for (const cand of [primary, ...(FALLBACK[`${theme}:${primary}`] ?? [])]) {
      try {
        const r2 = await fetch(`https://api.iconify.design/${prefix}/${cand}.svg`)
        const txt = r2.ok ? await r2.text() : ''
        if (txt.startsWith('<svg')) {
          const vb = txt.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)
          const inner = txt.slice(txt.indexOf('>') + 1, txt.lastIndexOf('</svg>'))
          names[theme][key] = cand
          bodies[theme][cand] = { b: inner, w: vb ? +vb[1] : 24, h: vb ? +vb[2] : 24 }
          console.log(`fallback: ${prefix}/${key} -> ${cand}`)
          break
        }
      } catch { /* 下一候选 */ }
    }
  }
  const ok = Object.keys(names[theme]).length
  console.log(`${theme}: ${ok}/${ROWS.length}`)
}

async function probeOne(prefix, cand) {
  for (let a = 1; a <= 3; a++) {
    try {
      const res = await fetch(`https://api.iconify.design/${prefix}/${cand}.svg`)
      if (res.ok) {
        const txt = await res.text()
        if (txt.startsWith('<svg')) return txt
      }
      if (res.status === 404) return null
    } catch { await new Promise((r) => setTimeout(r, 500 * a)) }
  }
  return null
}

async function fetchColorful(theme) {
  const prefix = SETS[theme]
  names[theme] = {}
  colorfulSvgs[theme] = {}
  let hit = 0
  const missed = []
  for (const [key] of ROWS) {
    const cands = C4[key]?.[theme] ?? []
    for (const cand of cands) {
      const svg = await probeOne(prefix, cand)
      if (svg) {
        names[theme][key] = cand
        colorfulSvgs[theme][key] = svg
        hit++
        break
      }
      await new Promise((r) => setTimeout(r, 120))
    }
    if (!names[theme][key] && cands.length) missed.push(key)
  }
  console.log(`${theme}: ${hit}/${ROWS.length} matched` + (missed.length ? `（未命中: ${missed.join(',')}）` : ''))
}

for (const theme of Object.keys(SETS)) {
  const fn = COLORFUL.has(theme) ? () => fetchColorful(theme) : () => fetchMono(theme)
  for (let attempt = 1; attempt <= 5; attempt++) {
    try { await fn(); break } catch (e) {
      console.log(`retry ${theme} (${attempt}): ${e.message}`)
      await new Promise((r) => setTimeout(r, 2000 * attempt))
    }
  }
}

const total = ROWS.length * Object.keys(SETS).length
const got = Object.values(names).reduce((n, m) => n + Object.keys(m).length, 0)
console.log(`total ${got}/${total}`)

const fmt = (o) => JSON.stringify(o, null, 0)
const ts = `/**
 * AUTO-GENERATED by .workbuddy/gen-icon-themes.mjs —— 请勿手改；重新生成：node .workbuddy/gen-icon-themes.mjs
 * 图标主题数据（来源 Iconify API，已内联，无运行时网络依赖）：
 * - THEME_ICON_NAMES: 主题 id -> 语义键 -> 图标名
 * - LINEAR_BODIES:    线性主题 id -> 图标名 -> { b: svg 内部标记, w, h }（currentColor 渲染）
 * - COLORFUL_SVGS:    彩色主题 id -> 语义键 -> 完整 SVG 字符串（自带配色）
 */
export interface LinearBody {
  b: string
  w: number
  h: number
}

export const THEME_ICON_NAMES: Record<string, Record<string, string>> = ${fmt(names)}

export const LINEAR_BODIES: Record<string, Record<string, LinearBody>> = ${fmt(bodies)}

export const COLORFUL_SVGS: Record<string, Record<string, string>> = ${fmt(colorfulSvgs)}
`
writeFileSync(OUT, ts, 'utf8')
console.log('written:', OUT, `(${(ts.length / 1024).toFixed(1)} KB)`)
