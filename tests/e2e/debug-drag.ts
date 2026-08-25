/**
 * 一次性诊断脚本：模拟拖拽，检查幽灵/落点高亮/插入线是否出现。
 * 用法：npx tsx tests/e2e/debug-drag.ts（需先 npm run build）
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-drag-'))
  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: 'D:\\_Programs\\scoop\\apps\\googlechrome\\151.0.7922.174\\chrome.exe',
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
    if (!extId) {
      // 诊断：列出 Preferences 里已注册的扩展路径
      const prefsPath = path.join(userDataDir, 'Default', 'Preferences')
      if (fs.existsSync(prefsPath)) {
        const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'))
        const settings = prefs?.extensions?.settings ?? {}
        console.log('已注册扩展:')
        for (const [id, info] of Object.entries(settings) as Array<[string, { path?: string; state?: string }]>) {
          console.log(' ', id, info?.path, info?.state)
        }
      } else {
        console.log('Preferences 文件不存在')
      }
      throw new Error('在 Preferences 中找不到扩展 id')
    }
    const page = await context.newPage()
    await page.goto(`chrome-extension://${extId}/pages/canvas.html`)
    await page.locator('.fb-table').first().waitFor({ timeout: 10000 })

    // 保证有可拖拽的书签行：若无，则在「书签栏」下造几条
    const rowCount = await page.locator('.fb-table .row').count()
    if (rowCount === 0) {
      const parentId = await page.evaluate(async () => {
        const tree = await chrome.bookmarks.getTree()
        const bar = tree[0].children?.find((n) => n.title === '书签栏')
        const pid = bar?.id ?? tree[0].id
        for (let i = 0; i < 5; i++) {
          await chrome.bookmarks.create({ parentId: pid, title: `测试书签${i}`, url: `https://test-${i}.example/` })
        }
        return pid
      })
      await page.reload()
      await page.locator('.fb-table .row').first().waitFor({ timeout: 10000 })
      void parentId
    }

    const tables = page.locator('.fb-table')
    const tableCount = await tables.count()
    const row = page.locator('.fb-table .row').first()
    const box = (await row.boundingBox())!
    const srcTable = (await page.locator('.fb-table').first().getAttribute('data-dir-id'))!
    // 目标表：选一个不是源表的
    let targetId: string | null = null
    for (let i = 0; i < tableCount; i++) {
      const id = await tables.nth(i).getAttribute('data-dir-id')
      if (id !== srcTable) { targetId = id; break }
    }

    const report: Record<string, unknown> = { tableCount, srcTable, targetId }

    if (!targetId) {
      report.note = '只有一张表，无法测跨表落点，改为测同表'
    }

    // 模拟行拖拽：按下 -> 越过阈值 -> 移到目标区域
    const tgt = targetId
      ? page.locator(`.fb-table[data-dir-id="${targetId}"]`)
      : page.locator('.fb-table').first()
    const tb = (await tgt.boundingBox())!

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + 30, box.y + 40, { steps: 5 }) // 越过 4px 阈值
    await page.mouse.move(tb.x + tb.width / 2, tb.y + 20, { steps: 15 })

    report.ghostVisible = await page.locator('.ghost').isVisible().catch(() => false)
    report.dropTargetCount = await page.locator('.fb-table.drop-target').count()
    report.dropLineCount = await page.locator('.drop-line').count()
    report.beingDraggedCount = await page.locator('.fb-table .row.being-dragged').count()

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
