import { chromium } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(here, '../../dist/chromium')

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: false,
  args: [`--disable-extensions-except=${distDir}`, `--load-extension=${distDir}`],
})
let sw = context.serviceWorkers()[0]
if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 })
const extId = sw.url().split('/')[2]

await sw.evaluate(async () => {
  await chrome.bookmarks.create({ parentId: '1', title: 'diag', url: 'https://example.com' })
})

const page = await context.newPage()
page.on('console', (m) => console.log('[console]', m.type(), m.text()))
page.on('pageerror', (e) => {
  console.log('[pageerror]', e.message)
  const lines = (e.stack || '').split('\n').slice(0, 15)
  console.log('[stack]', lines.join(' | '))
})
await page.goto(`chrome-extension://${extId}/pages/canvas.html`)
await page.waitForTimeout(4000)
console.log('body', (await page.locator('body').innerText()).slice(0, 300))
console.log('tables', await page.locator('.fb-table').count())
await page.screenshot({ path: path.resolve(here, '../../diag.png') })
await context.close()
