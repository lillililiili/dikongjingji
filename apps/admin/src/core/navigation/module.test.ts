import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { ALL_BUSINESSES } from '@/core/auth/business'
import { ADMIN_ROLES } from '@/core/auth/roles'
import { ADMIN_MODULES } from '@/modules'

import { buildBreadcrumbs, buildMenu, matchMenuEntry, MENU_GROUPS } from './module'
import { adminRoutes } from './router'

describe('菜单', () => {
  it('平台运营按 8 个业务分组看到全部运营菜单、订单用户与客服，看不到仅限专职客服的举报与反馈', () => {
    const groups = buildMenu(ADMIN_MODULES, ['PLATFORM_OPERATOR'])

    expect(groups.map((group) => group.title)).toEqual([
      '首页运营',
      '商城',
      '专业服务',
      '赛事研学',
      '发现',
      '订单与用户',
      '机构与财务',
      '系统设置',
    ])
    expect(groups[0]!.items.map(item => item.path)).toEqual(['/home-carousel'])
    expect(groups.find(g => g.key === 'OPS_ORDER_USER')!.items.map((item) => item.path)).toEqual([
      '/lookup/orders',
      '/lookup/users',
      '/online-duration',
      '/lookup/rental-records',
      '/support/conversations',
    ])
    expect(groups.flatMap((group) => group.items.map((item) => item.title))).toEqual([
      '轮播排期',
      '商品管理', '课程管理',
      '巡检服务', '航拍等服务',
      '场馆管理', '活动管理',
      'AI 选稿', '资讯与视频', '飞行圈管理', '资讯投稿', '内容审核', '评论与举报',
      '订单查询', '用户查询', '在线时长看板', '租赁交接与归还', '在线客服',
      '机构管理', '学会管理', '入驻及身份审核', '合作申请', '合作资源', '商家店铺审核', '服务商主页审核', '收款商户号', '财务对账',
      '开通城市', '常用地点', '系统公告', '平台协议', '客服账号', '批量导入',
    ])
  })

  it('平台客服看到订单查询、用户查询、在线客服、举报与反馈，没有财务对账或在线时长看板；客户没有菜单', () => {
    expect(buildMenu(ADMIN_MODULES, ['PLATFORM_SUPPORT']).flatMap((group) => group.items.map((item) => item.title)))
      .toEqual(['订单查询', '用户查询', '在线客服', '举报与反馈'])
    expect(buildMenu(ADMIN_MODULES, ['CUSTOMER'])).toEqual([])
  })

  it('机构普通操作员看到全部日常业务菜单但不含员工账号管理和团队在线时长；机构管理员额外看到这两项', () => {
    const grants = ['PROVIDER_OPERATOR', 'MERCHANT', 'SERVICE_PROVIDER', 'ACTIVITY_ORGANIZER', 'VENUE_OPERATOR']
    const operator = buildMenu(ADMIN_MODULES, grants)
    expect(operator.map((group) => group.key)).toEqual(['WB_MALL', 'WB_SERVICE', 'WB_ENGAGE', 'WB_PROFILE'])
    expect(operator.map((group) => group.title)).toEqual(['商家业务', '服务商业务', '赛事研学', '机构与账户'])
    expect(operator.flatMap((group) => group.items.map((item) => item.title))).toEqual([
      '商品管理', '课程管理', '商品订单', '售后管理', '商品询价', '租赁订单', '租赁询价', '店铺资料',
      '巡检服务', '巡检预约', '航拍等服务', '服务订单', '需求报价', '飞手管理', '服务商资料',
      '场馆管理', '场馆预约', '活动管理', '活动报名', '活动成绩',
      '客户咨询', '主体与资质', '收款账户',
    ])
    expect(operator.flatMap((group) => group.items).every((item) => item.path.startsWith('/workbench/'))).toBe(true)

    const admin = buildMenu(ADMIN_MODULES, [...grants, 'PROVIDER_ADMIN'])
    const profileItems = admin.find((group) => group.key === 'WB_PROFILE')!.items.map((item) => item.title)
    expect(profileItems).toEqual(['客户咨询', '主体与资质', '收款账户', '员工账号管理', '团队在线时长'])

    const merchantHost = buildMenu(ADMIN_MODULES, [...grants, 'LIVE_HOST'])
    expect(merchantHost).toEqual(operator)
    expect(buildMenu(ADMIN_MODULES, ['LIVE_HOST'])).toEqual([])
  })

  it('平台角色看不到机构工作台分组', () => {
    for (const role of ['PLATFORM_OPERATOR', 'PLATFORM_SUPPORT']) {
      for (const key of buildMenu(ADMIN_MODULES, [role]).map((group) => group.key)) {
        expect(key.startsWith('OPS_')).toBe(true)
      }
    }
  })

  it('两个平台角色都有时按分组顺序排', () => {
    expect(buildMenu(ADMIN_MODULES, ['PLATFORM_SUPPORT', 'PLATFORM_OPERATOR']).map((group) => group.key))
      .toEqual([
        'OPS_HOME',
        'OPS_MALL',
        'OPS_SERVICE',
        'OPS_VENUE',
        'OPS_CONTENT',
        'OPS_ORDER_USER',
        'OPS_MERCHANT',
        'OPS_SYSTEM',
      ])
  })
})

// 新增功能块时最容易漏的：菜单指向的路由不存在、路由忘了写角色、菜单和路由的角色不一致。
describe('功能块登记', () => {
  const routes = ADMIN_MODULES.flatMap((module) => module.routes)

  it('推荐页管理的收藏链接转到同一城市的轮播排期', async () => {
    const old = routes.find(route => route.path === '/content/features')!
    const current = routes.find(route => route.path === '/home-carousel')!
    const router = createRouter({ history: createMemoryHistory(), routes: [
      old, { path: current.path, name: current.name, meta: current.meta, component: {} },
    ] })
    await router.push('/content/features?cityCode=370500&state=LIVE')
    expect(router.currentRoute.value.fullPath).toBe('/home-carousel?cityCode=370500&state=LIVE')
    expect(router.currentRoute.value.meta.roles).toEqual(['PLATFORM_OPERATOR'])
  })

  it('地点、协议、线上体验和发现内容的管理入口仅向平台运营开放', () => {
    for (const path of ['/content/features', '/home-carousel', '/cities/map-places', '/content/agreements', '/venues/online-experiences', '/content/desk', '/content/social', '/content/circle', '/news-reviews', '/content']) {
      expect(routes.find(route => route.path === path)?.meta?.roles, path).toEqual(['PLATFORM_OPERATOR'])
    }
  })

  it('每个功能块的 key 和路由名不重复', () => {
    const keys = ADMIN_MODULES.map((module) => module.key)
    expect(new Set(keys).size).toBe(keys.length)
    const names = routes.map((route) => route.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('每个路由都写了标题和角色，角色都是运营端认的', () => {
    for (const route of routes) {
      expect(route.path, String(route.name)).toMatch(/^\//)
      expect(route.meta?.title, route.path).toBeTruthy()
      expect(route.meta?.roles?.length, route.path).toBeGreaterThan(0)
      for (const role of route.meta?.roles ?? []) {
        expect([...ADMIN_ROLES, ...ALL_BUSINESSES]).toContain(role)
      }
    }
  })

  it('每个菜单项都指向一个路由，角色和路由一致', () => {
    for (const item of ADMIN_MODULES.flatMap((module) => module.menu)) {
      const route = routes.find((candidate) => candidate.path === item.path)
      expect(route, item.path).toBeDefined()
      expect([...(route?.meta?.roles ?? [])].sort()).toEqual([...item.roles].sort())
    }
  })

  it('登录页公开，其余都挂在登录后的布局下', () => {
    const all = adminRoutes(ADMIN_MODULES)
    expect(all.find((route) => route.path === '/login')?.meta?.public).toBe(true)
    const layout = all.find((route) => route.path === '/')
    expect(layout?.children?.map((child) => child.path)).toEqual(expect.arrayContaining(
      ['', '/cities', '/organizations', '/organizations/:organizationId', '/feedback', 'forbidden']))
  })
})

describe('面包屑与菜单定位', () => {
  const groups = buildMenu(ADMIN_MODULES, ['PLATFORM_OPERATOR'])

  it('平台协议按最长路径归属“系统设置 / 平台协议”，不被“发现内容 / 资讯与视频”前缀截胡', () => {
    const matched = matchMenuEntry(groups, '/content/agreements')
    expect(matched?.group.key).toBe('OPS_SYSTEM')
    expect(matched?.group.title).toBe('系统设置')
    expect(matched?.item.path).toBe('/content/agreements')

    expect(buildBreadcrumbs(groups, '/content/agreements', '平台协议')).toEqual([
      { title: '系统设置' },
      { title: '平台协议' },
    ])
  })

  it('评论与举报归属独立的发现运营入口', () => {
    expect(buildBreadcrumbs(groups, '/content/social', '评论与举报')).toEqual([
      { title: '发现' }, { title: '评论与举报' },
    ])
  })

  it('AI 选稿归属独立入口，保留资讯与视频入口', () => {
    expect(buildBreadcrumbs(groups, '/content/desk', 'AI 选稿')).toEqual([
      { title: '发现' }, { title: 'AI 选稿' },
    ])
  })

  it('资讯与视频列表及下级编辑页仍归属“发现内容 / 资讯与视频”', () => {
    expect(buildBreadcrumbs(groups, '/content', '资讯与视频')).toEqual([
      { title: '发现' },
      { title: '资讯与视频' },
    ])
    expect(buildBreadcrumbs(groups, '/content/articles/new', '新建资讯')).toEqual([
      { title: '发现' },
      { title: '资讯与视频', to: '/content' },
      { title: '新建资讯' },
    ])
  })

  it('所有菜单入口路由都精确落到自身声明的分组和二级面包屑', () => {
    const groupTitleByKey = new Map(MENU_GROUPS.map((group) => [group.key, group.title]))
    for (const item of ADMIN_MODULES.flatMap((module) => module.menu)) {
      const visibleGroups = buildMenu(ADMIN_MODULES, item.roles)
      const matched = matchMenuEntry(visibleGroups, item.path)
      expect(matched?.group.key, item.path).toBe(item.group)
      expect(matched?.item.path, item.path).toBe(item.path)
      expect(buildBreadcrumbs(visibleGroups, item.path, item.title), item.path).toEqual([
        { title: groupTitleByKey.get(item.group) },
        { title: item.title },
      ])
    }
  })
})
