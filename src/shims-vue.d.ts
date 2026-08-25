/**
 * Vue SFC 模块类型声明（fork-ts-checker 需要）。
 */
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<object, object, unknown>
  export default component
}
