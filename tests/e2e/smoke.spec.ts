import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * 烟囱与关键路径用例：加载扩展 → 打开画布。
 * 前置：已执行 `pnpm run build`，产物在 dist/chromium。
 * 注意：MV3 service worker 必须 headed 模式；每次用独立临时 profile。
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(here, '../../dist/chromium')

async function launchWithSeed(): Promise<{ context: BrowserContext; page: Page }> {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: false,
    args: [`--disable-extensions-except=${distDir}`, `--load-extension=${distDir}`],
  })
  let sw = context.serviceWorkers()[0]
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 10_000 })
  const extId = sw.url().split('/')[2]

  // 预置书签到「书签栏」(id=1)，保证全新 profile 也有可渲染内容
  await sw.evaluate(async () => {
    await chrome.bookmarks.create({
      parentId: '1',
      title: 'BookmarkCanvas e2e',
      url: 'https://example.com',
    })
  })
  const page = await context.newPage()
  await page.goto(`chrome-extension://${extId}/pages/canvas.html`)
  return { context, page }
}

test('打开画布见到表格', async () => {
  test.skip(!fs.existsSync(distDir), 'dist/ 不存在：请先 pnpm run build')
  const { context, page } = await launchWithSeed()
  try {
    const table = page.locator('.fb-table').first()
    await expect(table).toBeVisible({ timeout: 10_000 })
    await expect(table.locator('.fb-table-header')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('搜索可定位书签并显示匹配计数', async () => {
  test.skip(!fs.existsSync(distDir), 'dist/ 不存在：请先 pnpm run build')
  const { context, page } = await launchWithSeed()
  try {
    await expect(page.locator('.fb-table').first()).toBeVisible({ timeout: 10_000 })
    await page.keyboard.press('Control+f')
    const input = page.locator('.fb-search input.input')
    await expect(input).toBeVisible()
    await input.fill('BookmarkCanvas')
    // 计数器形如「1/1」，至少应出现匹配总数 1
    await expect(page.locator('.fb-search .counter')).toContainText('1', { timeout: 5000 })
  } finally {
    await context.close()
  }
})

test('书签栏表头不提供改名/删除按钮（固定文件夹保护）', async () => {
  test.skip(!fs.existsSync(distDir), 'dist/ 不存在：请先 pnpm run build')
  const { context, page } = await launchWithSeed()
  try {
    await expect(page.locator('.fb-table').first()).toBeVisible({ timeout: 10_000 })
    const header = page.locator('.fb-table[data-dir-id="1"] .fb-table-header')
    await expect(header).toBeVisible()
    // 中文/英文界面下 delete 按钮 title 分别含「删除」/「Delete」
    await expect(header.locator('button[title*="删除"], button[title*="Delete"]')).toHaveCount(0)
  } finally {
    await context.close()
  }
})
