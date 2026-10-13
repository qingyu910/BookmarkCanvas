import { createApp } from 'vue'
import { createPinia } from 'pinia'
import i18n from '../../src/i18n'
import FbIcon from '../../src/components/FbIcon'
import App from './App.vue'
import './styles.css'

const app = createApp(App)
app.use(createPinia())
app.use(i18n)
// 全局图标组件：沿用 FontAwesomeIcon 注册名（调用点零改动），内部按 iconTheme 设置渲染
// FA 现行 / Lucide / Tabler / Phosphor / Remix / Bootstrap / Material Symbols / Noto / Fluent / Twemoji / Flat Color
app.component('FontAwesomeIcon', FbIcon)
app.mount('#app')
