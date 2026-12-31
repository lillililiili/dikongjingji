import type { Component } from 'vue'
import type { RouteRecordRaw } from 'vue-router'

import type { AdminRole } from '@/core/auth/roles'

/**
 * 菜单分组：按平台运营（OPS_*）与入驻商家/服务商工作台（WB_*）的真实业务模块划分。
 * 同一组里按 order 从小到大排；空分组自动隐藏。
 */
export type MenuGroupKey =
  | 'OPS_HOME'
  | 'OPS_ORDER_USER'
  | 'OPS_MALL'
  | 'OPS_SERVICE'
  | 'OPS_VENUE'
  | 'OPS_CONTENT'
  | 'OPS_MERCHANT'
  | 'OPS_SYSTEM'
  | 'WB_MALL'
  | 'WB_SERVICE'
  | 'WB_ENGAGE'
  | 'WB_PROFILE'

export const MENU_GROUPS: ReadonlyArray<{ key: MenuGroupKey, title: string }> = [
  { key: 'OPS_HOME', title: '首页运营' },
  { key: 'OPS_MALL', title: '商城' },
  { key: 'OPS_SERVICE', title: '专业服务' },
  { key: 'OPS_VENUE', title: '赛事研学' },
  { key: 'OPS_CONTENT', title: '发现' },
  { key: 'OPS_ORDER_USER', title: '订单与用户' },
  { key: 'OPS_MERCHANT', title: '机构与财务' },
  { key: 'OPS_SYSTEM', title: '系统设置' },
  { key: 'WB_MALL', title: '商家业务' },
  { key: 'WB_SERVICE', title: '服务商业务' },
  { key: 'WB_ENGAGE', title: '赛事研学' },
  { key: 'WB_PROFILE', title: '机构与账户' },
]

export interface AdminMenuItem {
  /** 菜单指向的路由路径（以 / 开头，和 routes 里的某个 path 一致）。 */
  path: string
  title: string
  icon: Component
  group: MenuGroupKey
  /** 能看到这个菜单的角色（任一即可）；要和对应路由 meta.roles 一致，测试会检查。 */
  roles: readonly AdminRole[]
  order: number
}

/**
 * 一块运营功能（一个 feature 目录）对外交出来的东西：菜单项和路由。新增一块功能只要写一个 AdminModule，
 * 再在 src/modules.ts 里登记，不用改布局、守卫和菜单代码。路由都挂在登录后的布局下，path 用绝对路径。
 */
export interface AdminModule {
  key: string
  menu: readonly AdminMenuItem[]
  routes: readonly RouteRecordRaw[]
}

export interface MenuGroupView {
  key: MenuGroupKey
  title: string
  items: AdminMenuItem[]
}

export interface MatchedMenuEntry {
  group: MenuGroupView
  item: AdminMenuItem
}

export interface BreadcrumbItem {
  title: string
  to?: string
}

/** 按账号角色出菜单：只留看得见的项，空的分组不显示。 */
export function buildMenu(modules: readonly AdminModule[], accountRoles: readonly string[]): MenuGroupView[] {
  const visible = modules.flatMap((module) => module.menu)
    .filter((item) => item.roles.some((role) => accountRoles.includes(role)))
  return MENU_GROUPS
    .map((group) => ({
      key: group.key,
      title: group.title,
      items: visible.filter((item) => item.group === group.key).sort((a, b) => a.order - b.order),
    }))
    .filter((group) => group.items.length > 0)
}

/**
 * 在全部可见分组里按最长路径前缀匹配当前路由所属的菜单项及其分组。
 * 例如 `/content/agreements`（系统设置 · 平台协议）不能被排在前面的 `/content`（发现 · 资讯与视频）截胡。
 */
export function matchMenuEntry(
  groups: readonly MenuGroupView[],
  routePath: string,
): MatchedMenuEntry | undefined {
  let best: MatchedMenuEntry | undefined
  for (const group of groups) {
    for (const item of group.items) {
      if (routePath === item.path || routePath.startsWith(`${item.path}/`)) {
        if (!best || item.path.length > best.item.path.length) {
          best = { group, item }
        }
      }
    }
  }
  return best
}

/** 生成顶栏面包屑（不含固定首项“首页”）。 */
export function buildBreadcrumbs(
  groups: readonly MenuGroupView[],
  routePath: string,
  routeTitle?: string,
): BreadcrumbItem[] {
  const items: BreadcrumbItem[] = []
  if (routePath === '/') return items
  const matched = matchMenuEntry(groups, routePath)
  if (matched) {
    items.push({ title: matched.group.title })
    if (matched.item.path !== routePath) {
      items.push({ title: matched.item.title, to: matched.item.path })
    }
  }
  if (routeTitle) {
    items.push({ title: routeTitle })
  }
  return items
}
