import { test, expect, chromium } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs'

/**
 * 烟囱用例（最低要求）：加载扩展 -> 打开画布 -> 至少见到一张目录表格。
 * 前置：已执行 `npm run build`，产物在 dist/。
 */

const distDir = path.resolve(__dirname, '../../dist/chromium')

test('打开画布见到表格', async () => {
  test.skip(!fs.existsSync(distDir), 'dist/ 不存在：请先 npm run build')

  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: false, // MV3 service worker 需要 headed 模式
    args: [
      `--disable-extensions-except=${distDir}`,
      `--load-extension=${distDir}`,
    ],
  })

  try {
    // 等 service worker 注册，取扩展 id
    let serviceWorker = context.serviceWorkers()[0]
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 10_000 })
    }
    const extId = serviceWorker.url().split('/')[2]

    // 预置一条书签到「书签栏」(id=1)，保证全新 profile 也有可渲染内容
    await serviceWorker.evaluate(async () => {
      await chrome.bookmarks.create({
        parentId: '1',
        title: 'BookmarkCanvas e2e',
        url: 'https://example.com',
      })
    })

    const page = await context.newPage()
    await page.goto(`chrome-extension://${extId}/pages/canvas.html`)

    // 至少一张目录表格渲染出来
    const table = page.locator('.fb-table').first()
    await expect(table).toBeVisible({ timeout: 10_000 })
    await expect(table.locator('.fb-table-header')).toBeVisible()
  } finally {
    await context.close()
  }
})
