/**
 * 最小 background service worker（O1）：
 * 只负责全局快捷键 -> 打开画布页。不承载网络请求/长任务——
 * 连通性检测等在扩展页面内直接执行（MV3 SW 长请求会被 Chrome 终止导致挂起，
 * 见 stores/connectivity.ts 顶部说明）。
 */

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'open-canvas') return
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/canvas.html') })
})
