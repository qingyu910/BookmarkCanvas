/**
 * 全局注册组件的类型声明（见 pages/canvas/main.ts 的 app.component）。
 * 末尾的 export {} 不可删：有它本文件才是模块，declare module 'vue' 才是
 * 「增强」；否则它变成环境模块声明，会整体替换 vue 的类型（ref/computed 等全部消失）。
 */
declare module 'vue' {
  interface GlobalComponents {
    FontAwesomeIcon: typeof import('@fortawesome/vue-fontawesome')['FontAwesomeIcon']
  }
}

export {}
