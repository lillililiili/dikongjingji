import { parse } from '@vue/compiler-sfc'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import homeRouteSource from '../../../pages/home/index.vue?raw'
import homePageSource from '../presentation/platform/home/PlatformHomePage.vue?raw'
import {
  resolvePlatformHomeState,
  type PlatformHomeContent,
} from '../presentation/platform/home/platform-home'
import * as homeModel from '../presentation/platform/home/platform-home'
import { DEVELOPMENT_PORTAL_CONTENT } from '../data/fixtures/inspection-portal.fixture'

const content = (): PlatformHomeContent => ({
  hero: {
    imageUrl: '/static/images/inspection/platform/home-hero.png',
    title: '低空服务',
    highlight: '触手可及',
    description: '无人机 · 机器人，让生活更美好',
    highlights: ['多元服务', '专业保障', '便捷响应'],
    actionLabel: '浏览精选服务',
  },
  featuredServices: [{
    id: 'inspection-1',
    title: '热力巡检',
    subtitle: '红外检测',
    imageUrl: '/static/images/inspection/platform/industrial-inspection-robot.png',
    availability: 'AVAILABLE',
    quoteLabel: '¥699起',
    rating: 4.9,
    soldCountText: '已售8560+',
  }],
  activities: [],
  enterpriseSolution: {
    title: '企业解决方案',
    description: '降本增效 · 安全可靠 · 定制服务',
    imageUrl: '/static/images/inspection/platform/enterprise-solution.png',
    availability: 'UNAVAILABLE',
    benefits: [
      { title: '行业解决方案', description: '多行业覆盖', iconType: 'map-filled', color: '#4e8cff' },
      { title: '数据智能分析', description: '洞察更精准', iconType: 'list', color: '#23b26f' },
      { title: '一站式服务', description: '省心更高效', iconType: 'wallet-filled', color: '#ff8a1f' },
    ],
  },
})

describe('platform home presentation state', () => {
  it('returns only inspection portal content supplied by the city', () => {
    const empty = homeModel.createPlatformHomeContentFromPortal({
      ...DEVELOPMENT_PORTAL_CONTENT, hotServices: [], hero: null,
    })
    expect(empty).toEqual({ featuredServices: [], activities: [] })
    expect(homeRouteSource).not.toContain('createPlatformHomeContentFromPortal(portal)')
  })

  it('resolves the city through the shared rule that protects a hand-picked city', () => {
    expect(homeRouteSource).toContain('await locateCurrentCityName(6000)')
    expect(homeRouteSource).toContain('currentCityStore.finishLocation(request, name)')
    expect(homeRouteSource).toContain('platformCityApi.load()')
    expect(homeRouteSource).toContain('resolveCurrentCity({')
    expect(homeRouteSource).not.toContain('loadCurrentByCityName')
  })

  it('keeps the home usable when native location lookup fails', () => {
    expect(homeRouteSource).toContain('restoreHomeCity(previousCode, defaultCity(), () => platformCityApi.load())')
    expect(homeRouteSource).not.toContain('isNativeAppRuntime')
    expect(homeRouteSource).not.toContain('无法获取当前位置，请开启定位权限后重试')
    expect(homeRouteSource).toContain('城市信息暂时无法加载')
  })

  it('never reaches M01 or the catalog without a city', () => {
    expect(homeRouteSource).toContain('v-if="serviceChannelOpened && browseCity"')
    expect(homeRouteSource).toContain('city?.code !== requestedHomeCity.value ? null : city')
    expect(homeRouteSource).toMatch(
      /if \(!cityCode\) \{\s*void citySheet\.open\(\)/,
    )
  })

  it('supports loading, ready, empty and error without fixtures', () => {
    expect(resolvePlatformHomeState({ status: 'loading' })).toEqual({ kind: 'loading' })
    expect(resolvePlatformHomeState({ status: 'ready', content: content() }).kind).toBe('ready')
    expect(resolvePlatformHomeState({
      status: 'ready',
      content: {
        featuredServices: [],
        activities: [],
      },
    })).toEqual({ kind: 'empty' })
    expect(resolvePlatformHomeState({ status: 'error', message: '网络连接失败' })).toEqual({
      kind: 'error',
      message: '网络连接失败',
    })
  })

  it('keeps visible public metrics and unavailable entries explicit', () => {
    const state = resolvePlatformHomeState({ status: 'ready', content: content() })
    expect(state.kind).toBe('ready')
    if (state.kind !== 'ready') return

    expect(state.content.featuredServices[0]).toMatchObject({
      quoteLabel: '¥699起',
      rating: 4.9,
      soldCountText: '已售8560+',
    })
    expect(state.content.enterpriseSolution?.availability).toBe('UNAVAILABLE')
  })
})

describe('shopping home', () => {
  async function renderHome(shopping: boolean, carouselError = false, slides: unknown[] = []) {
    const template = parse(homePageSource).descriptor.template!.content
    const app = createSSRApp({
      template,
      setup: () => ({
        MALL_PREVIEW_ENABLED: shopping, CONTENT_PREVIEW_ENABLED: shopping, carouselSlides: slides, carouselError, carouselActive: true,
        cityName: '东营市', cityCode: '370500', showLocal: true, shelves: null,
      }),
    })
    app.config.compilerOptions.isCustomElement = () => true
    return renderToString(app)
  }

  it('keeps the product feed available when banners are missing or fail', async () => {
    expect(await renderHome(true)).toContain('HomeProductShelves')
    const failed = await renderHome(true, true)
    expect(failed).toContain('重新加载轮播')
    expect(failed).toContain('HomeProductShelves')
    expect(failed).not.toContain('巡检服务')
  })

  it('places shortcuts and industry news between the managed carousel and merchandise', async () => {
    const html = await renderHome(true, false, [{ id: 'a' }])
    expect(html).toContain('HomeCarousel')
    expect(html.indexOf('HomeCarousel')).toBeLessThan(html.indexOf('HomeProductShelves'))
    expect(html).toContain('HomeShortcuts')
    expect(html).toContain('IndustryNews')
    expect(html.indexOf('HomeCarousel')).toBeLessThan(html.indexOf('HomeShortcuts'))
    expect(html.indexOf('HomeShortcuts')).toBeLessThan(html.indexOf('IndustryNews'))
    expect(html.indexOf('IndustryNews')).toBeLessThan(html.indexOf('HomeProductShelves'))
    expect(homeRouteSource).not.toContain('<HomeRecommendBlocks')
    expect(homePageSource).toContain('var(--app-page-horizontal-gutter)')
    expect(homeRouteSource).toContain('var(--app-root-tabbar-content-offset)')
  })

  it('offers the service channel when a build has neither a mall nor a published banner', async () => {
    const html = await renderHome(false)
    expect(html).not.toContain('HomeProductShelves')
    expect(html).toContain('浏览专业服务')
  })
})
