/**
 * FbIcon：全局图标组件（以 FontAwesomeIcon 的名字注册，全部调用点零改动即可切换主题）。
 * - fa 主题：原样委托 @fortawesome/vue-fontawesome 渲染（现行行为）
 * - 线性主题：FA iconName -> 语义键 -> 主题图标名 -> 内联 SVG（currentColor，随明暗主题）
 * - 彩色主题：语义键 -> 完整 SVG（自带配色）；gradient id 加前缀防多实例冲突
 * - 任何缺数据的情况都逐个回退 FA 渲染，UI 永远完整
 */
import { computed, defineComponent, h, type PropType } from 'vue'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import { useSettingsStore } from '../stores/settings'
import { FA_NAME_TO_KEY } from '../lib/icons'
import { THEME_ICON_NAMES, LINEAR_BODIES, COLORFUL_SVGS } from '../lib/iconThemeData'

export default defineComponent({
  name: 'FbIcon',
  props: {
    icon: { type: Object as PropType<IconDefinition>, required: true },
  },
  setup(props) {
    const settings = useSettingsStore()
    const theme = computed(() => settings.iconTheme)

    return () => {
      const t = theme.value
      if (t === 'fa') return h(FontAwesomeIcon, { icon: props.icon })

      const key = FA_NAME_TO_KEY[props.icon.iconName]
      if (!key) return h(FontAwesomeIcon, { icon: props.icon })

      // 彩色主题：完整 SVG，保留原生配色；gradient id 按实例作用域化
      const colorfulSvg = COLORFUL_SVGS[t]?.[key]
      if (colorfulSvg) {
        const uid = `fb-${t}-${key}`
        const scoped = colorfulSvg
          .replace(/\bid="/g, `id="${uid}-`)
          .replace(/url\(#/g, `url(#${uid}-`)
          .replace(/xlink:href="#/g, `xlink:href="#${uid}-`)
        return h('span', { class: 'fb-icon', innerHTML: scoped })
      }

      // 线性主题：currentColor 内联 SVG
      const name = THEME_ICON_NAMES[t]?.[key]
      const body = name ? LINEAR_BODIES[t]?.[name] : undefined
      if (!body) return h(FontAwesomeIcon, { icon: props.icon })
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        width: '1em',
        height: '1em',
        viewBox: `0 0 ${body.w} ${body.h}`,
        innerHTML: body.b,
        'aria-hidden': 'true',
      })
    }
  },
})
