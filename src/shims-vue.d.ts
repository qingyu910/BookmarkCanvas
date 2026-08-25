/**
 * Vue SFC 模块类型声明（fork-ts-checker 需要）。
 * 注意：本文件是全局脚本（无顶层 import/export），追加声明时勿引入顶层
 * import，否则通配模块声明失效。
 */
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<object, object, unknown>
  export default component
}

/** 全局注册的 FontAwesome 图标组件（见 pages/canvas/main.ts） */
declare module 'vue' {
  interface GlobalComponents {
    FontAwesomeIcon: typeof import('@fortawesome/vue-fontawesome')['FontAwesomeIcon']
  }
}
