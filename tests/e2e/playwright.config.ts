import { defineConfig } from '@playwright/test'

/**
 * e2e 烟囱：加载已构建的扩展（先 npm run build），打开画布页断言表格可见。
 * 需要系统安装 Chromium；扩展模式必须用持久化上下文（见 smoke.spec.ts）。
 */
export default defineConfig({
  testDir: '.',
  timeout: 30_000,
})
