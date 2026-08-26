import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import i18n from '../../src/i18n'
import App from './App.vue'
import './styles.css'

const app = createApp(App)
app.use(createPinia())
app.use(i18n)
// 全局图标组件：配合 src/lib/icons.ts 的 ICONS 常量表（IconDefinition）
app.component('FontAwesomeIcon', FontAwesomeIcon)
app.mount('#app')
