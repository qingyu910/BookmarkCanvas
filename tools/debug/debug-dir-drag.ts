/**
 * 一次性诊断脚本：模拟拖拽子目录行（文件夹行，C6），检查幽灵/落点高亮/插入线/源行淡化是否出现。
 * 用法：npx tsx tools/debug/debug-dir-drag.ts（需先 npm run build）
 */
import { chromium } from '@playwright/test'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(here, '../../dist/chromium')

/** 从 Chrome Preferences 反查扩展 id（无 key 的未打包扩展 id 与安装路径对应） */
function findExtensionId(userDataDir: string): string | null {
  const prefsPath = path.join(userDataDir, 'Default', 'Preferences')
  if (!fs.existsSync(prefsPath)) return null
  const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'))
  const settings = prefs?.extensions?.settings
  if (!settings) return null
  for (const [id, info] of Object.entries(settings) as Array<[string, { path?: string }]>) {
    if (info?.path && path.resolve(info.path) === distDir) return id
  }
  return null
}

async function main() {
  if (!fs.existsSync(distDir)) throw new Error('dist/chromium 不存在，先 npm run build')
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-dirdrag-'))
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false, // MV3 service worker 需 headed 模式才初始化
    args: [`--disable-extensions-except=${distDir}`, `--load-extension=${distDir}`],
  })
  try {
    // 等 Chrome 把扩展信息写进 Preferences（轮询最长 15s）
    let extId: string | null = null
    for (let i = 0; i < 30; i++) {
      extId = findExtensionId(userDataDir)
      if (extId) break
      await new Promise((r) => setTimeout(r, 500))
    }
    if (!extId) throw new Error('在 Preferences 中找不到扩展 id')
    const page = await context.newPage()
    page.on('console', (msg) => console.log('[page]', msg.text()))
    page.on('pageerror', (e) => console.log('[pageerror]', String(e)))
    await page.goto(`chrome-extension://${extId}/pages/canvas.html`)
    await page.locator('.fb-table').first().waitFor({ timeout: 10000 })

    // 保证有可拖拽的子目录行：若无，在书签栏下造几个子目录
    let subdirCount = await page.locator('.fb-table .subdir').count()
    if (subdirCount === 0) {
      await page.evaluate(async () => {
        const tree = await chrome.bookmarks.getTree()
        const bar = tree[0].children?.find((n) => n.title === '书签栏') ?? tree[0].children?.[0]
        const pid = bar?.id ?? tree[0].id
        for (let i = 0; i < 3; i++) {
          await chrome.bookmarks.create({ parentId: pid, title: `测试目录${i}` })
        }
      })
      await page.reload()
      await page.locator('.fb-table').first().waitFor({ timeout: 10000 })
      subdirCount = await page.locator('.fb-table .subdir').count()
    }

    const tables = page.locator('.fb-table')
    const tableCount = await tables.count()
    const subdir = page.locator('.fb-table .subdir').first()
    const box = (await subdir.boundingBox())!
    // 源表：子目录行所在表
    const srcTable = await subdir.locator('xpath=ancestor::div[contains(@class,"fb-table")][1]').getAttribute('data-dir-id')
    // 目标表：不是源表的
    let targetId: string | null = null
    for (let i = 0; i < tableCount; i++) {
      const id = await tables.nth(i).getAttribute('data-dir-id')
      if (id !== srcTable) { targetId = id; break }
    }

    const report: Record<string, unknown> = { tableCount, subdirCount, srcTable, targetId }
    if (!targetId) report.note = '只有一张表，无法测跨表落点'

    // 模拟子目录行拖拽：按下 -> 越过阈值 -> 移到目标表
    const tgt = targetId
      ? page.locator(`.fb-table[data-dir-id="${targetId}"]`)
      : page.locator('.fb-table').first()
    const tb = (await tgt.boundingBox())!

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + 30, box.y + 40, { steps: 5 }) // 越过 4px 阈值
    await page.mouse.move(tb.x + tb.width / 2, tb.y + 20, { steps: 15 })

    await page.waitForTimeout(200)
    report.ghostVisible = await page.locator('.ghost').isVisible().catch(() => false)
    report.dropTargetCount = await page.locator('.fb-table.drop-target').count()
    report.dropLineCount = await page.locator('.drop-line').count()
    report.subdirBeingDragged = await page.locator('.fb-table .subdir.being-dragged').count()

    await page.mouse.up()
    report.ghostAfterUp = await page.locator('.ghost').count()
    console.log(JSON.stringify(report, null, 2))
  } finally {
    await context.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
