/**
 * 自定义右键菜单 store（N 域扩展，替代浏览器原生菜单）。
 * 方案 D「分区富信息菜单」：对象预览头（标题/URL/连通状态）+ 分区项列表
 * （打开 -> 新建/编辑与整理 -> 危险区），危险操作独立分区。
 *
 * 数据流：各对象（书签行 / 目录表格 / 画布空白 / 侧边栏树节点）在 contextmenu
 * 事件里组装 header + groups 后调 open()；CtxMenu.vue 单例组件读取并渲染。
 * 菜单项的 run 回调由挂接点闭包提供（store 不承担业务分发）。
 *
 * suppressNext：右键拖拽平移画布后需吞掉随之触发的 contextmenu（原
 * useCanvasTransform 内部逻辑，现各挂接点都要在开菜单前询问此标志，
 * 故上移到 store 统一管理；由 CanvasStage 的根 handler 在事件末尾消费重置）。
 */

import { defineStore } from 'pinia'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import type { ConnStatus } from '../lib/connectivity'
import i18n from '../i18n'
import { useBookmarksStore } from './bookmarks'
import { useToastStore } from './toast'

/** 菜单项（children 存在时渲染为子菜单宿主，点击不执行 run） */
export interface CtxMenuItem {
  id: string
  label: string
  /** 次要说明（子菜单项显示路径等），小字灰色 */
  subtitle?: string
  icon?: IconDefinition
  /** 危险操作：红色显示（独立危险区分组下使用） */
  danger?: boolean
  disabled?: boolean
  /** 子菜单项（如「移动到目录…」的目录列表） */
  children?: CtxMenuItem[]
  run?: () => void
}

/** 分区：label 为小字分区标题（VS Code / Raycast 风）；无 label 则匿名分组 */
export interface CtxMenuGroup {
  label?: string
  /** 危险区分区：顶部加粗分隔线强调视觉隔离 */
  danger?: boolean
  items: CtxMenuItem[]
}

/** 对象预览头：kind 决定左侧图标块；书签对象附连通状态点 */
export interface CtxMenuHeader {
  kind: 'bookmark' | 'dir' | 'canvas'
  title: string
  subtitle?: string
  status?: ConnStatus | null
}

export interface CtxMenuPayload {
  x: number
  y: number
  header: CtxMenuHeader | null
  groups: CtxMenuGroup[]
}

export const useCtxMenuStore = defineStore('ctxMenu', {
  state: () => ({
    /** 菜单可见性（字段名避开 action open()） */
    visible: false,
    /** 视口坐标（渲染后由组件测量 clamp 到窗口内） */
    x: 0,
    y: 0,
    header: null as CtxMenuHeader | null,
    groups: [] as CtxMenuGroup[],
    /** 右键拖拽平移后吞掉紧随的 contextmenu（见模块注释） */
    suppressNext: false,
  }),

  actions: {
    /** 打开（重复调用 = 替换内容并重定位） */
    open(payload: CtxMenuPayload) {
      this.x = payload.x
      this.y = payload.y
      this.header = payload.header
      this.groups = payload.groups
      this.visible = true
    },

    close() {
      this.visible = false
      this.header = null
      this.groups = []
    },

    /**
     * 「移动到目录…」子菜单项（画布书签行 / 侧边栏书签叶共用）：
     * 全部可写目录（排除当前父级与只读容器：根 / 受管目录），按路径排序；
     * 落点 = 目标目录末尾。注意书签栏/其他书签本身不可改名移动，但其内部可添加内容。
     */
    buildMoveTargets(bookmarkId: string, currentParentId: string): CtxMenuItem[] {
      const bookmarks = useBookmarksStore()
      return bookmarks.directoryIds
        .filter((did) => did !== currentParentId && !bookmarks.isUnwritableContainer(did))
        .map((did) => {
          const d = bookmarks.directory(did)
          return {
            id: `mv-${did}`,
            label: d?.title || i18n.global.t('common.untitled'),
            subtitle: d?.path || '',
            run: () => {
              void bookmarks.moveBookmark(bookmarkId, {
                parentId: did,
                index: (bookmarks.tree.childIds[did] ?? []).length,
              })
            },
          }
        })
        .sort(
          (a, b) =>
            (a.subtitle || '').localeCompare(b.subtitle || '') || a.label.localeCompare(b.label),
        )
    },

    /** 复制链接到剪贴板（成功 / 失败 toast） */
    async copyLink(url: string): Promise<void> {
      const toast = useToastStore()
      try {
        await navigator.clipboard.writeText(url)
        toast.show(i18n.global.t('ctx.copied'))
      } catch {
        toast.show(i18n.global.t('ctx.copyFailed'), 'error')
      }
    },
  },
})
