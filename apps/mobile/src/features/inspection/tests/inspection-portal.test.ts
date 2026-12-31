import { describe, expect, it } from 'vitest'
import { parse } from '@vue/compiler-sfc'
import { createSSRApp, nextTick, ref, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import categoryGridSource from '../presentation/portal/components/InspectionCategoryGrid.vue?raw'
import guaranteeSource from '../presentation/portal/components/InspectionGuaranteeStrip.vue?raw'
import portalPageSource from '../presentation/portal/pages/InspectionPortalPage.vue?raw'
import platformHomePageSource from '../presentation/platform/home/PlatformHomePage.vue?raw'

import {
  buildPortalCategoryUrl,
  buildPortalServiceUrl,
  buildPortalSearchUrl,
  buildPortalViewAllUrl,
} from '../application/portal/build-portal-navigation'
import {
  EMPTY_PORTAL_CONTENT,
  createInspectionPortalContentLoader,
} from '../application/portal/resolve-portal-content'
import { DEVELOPMENT_PORTAL_CONTENT } from '../data/fixtures/inspection-portal.fixture'
import type { InspectionPortalContent } from '../domain/inspection-portal-content'

const fixtureContent: InspectionPortalContent = {
  hero: {
    title: '专业巡检',
    accent: '隐患早发现',
    description: '智能巡检机器人与专业设备，为您提供安全高效的巡检服务',
    highlights: ['专业团队', '安全合规', '报告清晰'],
    imageUrl: '/static/images/inspection/inspection-hero-v1.png',
  },
  categories: [
    {
      code: 'POWER',
      name: '电力巡检',
      subtitle: '线路·杆塔·变电站',
      imageUrl: '/static/images/inspection/category-power.webp',
    },
  ],
  guarantees: [],
  hotServices: [],
  processSteps: [],
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((accept, decline) => {
    resolve = accept
    reject = decline
  })
  return { promise, resolve, reject }
}

function portalContent(title: string): InspectionPortalContent {
  return {
    ...fixtureContent,
    hero: {
      ...fixtureContent.hero!,
      title,
    },
  }
}

describe('inspection portal city refresh', () => {
  it('reloads portal content when the shared current city code changes', async () => {
    const cityCode = ref<string | undefined>('370500')
    const requestedCities: string[] = []
    const loader = createInspectionPortalContentLoader(async (code) => {
      requestedCities.push(code)
      return portalContent(code)
    })

    await loader.load(cityCode.value!)
    const stopWatching = watch(cityCode, (code) => {
      if (code) void loader.load(code)
    })
    cityCode.value = '370100'
    await nextTick()
    await Promise.resolve()
    stopWatching()

    expect(requestedCities).toEqual(['370500', '370100'])
    expect(portalPageSource).toContain(
      'createInspectionPortalContentLoader(',
    )
    expect(portalPageSource).toMatch(
      /watch\(\s*\(\) => currentCity\.value\?\.code/,
    )
  })

  it('does not let a slow old-city response replace the new-city portal', async () => {
    const cityCode = ref<string | undefined>('370500')
    const oldCity = deferred<InspectionPortalContent>()
    const newCity = deferred<InspectionPortalContent>()
    const loader = createInspectionPortalContentLoader(
      (code) => code === '370500' ? oldCity.promise : newCity.promise,
    )

    const oldRequest = loader.load('370500')
    cityCode.value = '370100'
    const newRequest = loader.load(cityCode.value)
    newCity.resolve(portalContent('济南巡检'))
    const newResult = await newRequest
    expect(newResult).toMatchObject({
      kind: 'loaded',
      content: { hero: { title: '济南巡检' } },
    })

    oldCity.resolve(portalContent('东营巡检'))
    await expect(oldRequest).resolves.toEqual({ kind: 'stale' })
  })

  it.each(['success', 'failure'] as const)(
    'keeps cleared-city page state unchanged when an old request finishes with %s',
    async (outcome) => {
      const pendingCity = deferred<InspectionPortalContent>()
      const loader = createInspectionPortalContentLoader(
        () => pendingCity.promise,
      )
      const oldRequest = loader.load('370500')

      const pageState = {
        content: portalContent('城市已清空'),
        error: '城市已清空',
        loading: false,
      }
      const clearedState = { ...pageState }
      loader.invalidate()
      if (outcome === 'success') {
        pendingCity.resolve(portalContent('东营巡检'))
      } else {
        pendingCity.reject(new Error('old city failed'))
      }

      const result = await oldRequest
      if (result.kind === 'loaded') {
        pageState.content = result.content
        pageState.error = ''
        pageState.loading = false
      } else if (result.kind === 'error') {
        pageState.content = EMPTY_PORTAL_CONTENT
        pageState.error = '巡检入口加载失败，请稍后重试'
        pageState.loading = false
      }

      expect(result).toEqual({ kind: 'stale' })
      expect(pageState).toEqual(clearedState)
      expect(portalPageSource).toMatch(
        /if \(!cityCode\) \{\s*portalContentLoader\.invalidate\(\)/,
      )
    },
  )
})

describe('inspection portal navigation', () => {
  it('trims and limits a portal search keyword before opening the catalog', () => {
    const keyword = `  ${'巡'.repeat(55)}  `

    expect(buildPortalSearchUrl('370500', keyword)).toBe(
      `/pages/service/inspection/catalog?cityCode=370500&keyword=${encodeURIComponent(
        '巡'.repeat(50),
      )}&source=SEARCH`,
    )
  })

  it('opens a normal category with its stable category code', () => {
    expect(buildPortalCategoryUrl('370500', 'POWER')).toBe(
      '/pages/service/inspection/catalog?cityCode=370500&categoryCode=POWER&source=CATEGORY',
    )
  })

  it('opens the filter sheet instead of treating MORE as a business category', () => {
    expect(buildPortalCategoryUrl('370500', 'MORE')).toBe(
      '/pages/service/inspection/catalog?cityCode=370500&openFilter=true&source=CATEGORY',
    )
  })

  it('opens a catalog card in M03 with only its id and city', () => {
    expect(buildPortalServiceUrl('370500', 'service-1')).toBe(
      '/pages/service/inspection/detail?serviceId=service-1&cityCode=370500',
    )
  })

  it('keeps view-all navigation inside the catalog scope', () => {
    expect(buildPortalViewAllUrl('370500')).toBe(
      '/pages/service/inspection/catalog?cityCode=370500&source=VIEW_ALL',
    )
  })
})

describe('inspection portal development content boundary', () => {
  it('renders an empty API result without adding fixture services or categories', async () => {
    const loader = createInspectionPortalContentLoader(async () => EMPTY_PORTAL_CONTENT)
    expect(await loader.load('370500')).toEqual({ kind: 'loaded', content: EMPTY_PORTAL_CONTENT })
    expect(portalPageSource).not.toContain('data/preview')
  })

  it('uses approved image assets for every portal category', () => {
    expect(DEVELOPMENT_PORTAL_CONTENT.categories).toHaveLength(8)
    expect(
      DEVELOPMENT_PORTAL_CONTENT.categories.every(
        (category) =>
          'imageUrl' in category &&
          typeof category.imageUrl === 'string' &&
          category.imageUrl.startsWith('/static/images/inspection/category-'),
      ),
    ).toBe(true)
  })

  it('provides complete decision data for four hot-service cards', () => {
    expect(DEVELOPMENT_PORTAL_CONTENT.hotServices).toHaveLength(4)
    expect(
      DEVELOPMENT_PORTAL_CONTENT.hotServices.every(
        (service) =>
          service.imageUrl?.startsWith(
            '/static/images/inspection/service-',
          ) &&
          typeof service.rating === 'number' &&
          Boolean(service.servedCountLabel),
      ),
    ).toBe(true)
  })
})

describe('inspection portal layout from the 2026-11-14 prototype (HomeSvc)', () => {
  it('names the selected city when the listing is empty, and only offers enabled actions', async () => {
    const template = parse(portalPageSource).descriptor.template!.content
    async function renderState(name: string, showRequestAction: boolean, listStatus = 'ready') {
      const app = createSSRApp({
        template,
        setup: () => ({
          props: { showRequestAction }, currentCity: { name }, content: EMPTY_PORTAL_CONTENT,
          isLoading: false, loadError: '', loadPortalContent: () => {},
          serviceList: { status: listStatus, items: [], hasMore: false }, reloadServices: () => {},
        }),
      })
      app.config.compilerOptions.isCustomElement = () => true
      return renderToString(app)
    }
    const enabled = await renderState('东营市', true)
    expect(enabled).toContain('东营市暂未上架巡检服务')
    expect(enabled).toContain('发布巡检需求')
    expect(enabled).not.toContain('重新加载')
    const disabled = await renderState('济南市', false)
    expect(disabled).toContain('济南市暂未上架巡检服务')
    expect(disabled).not.toContain('发布巡检需求')
    const failed = await renderState('东营市', true, 'error')
    expect(failed).toContain('巡检服务加载失败，请稍后重试')
    expect(failed).toContain('重新加载')
    expect(failed).not.toContain('暂未上架')
  })

  it('shows the city catalog below the demand action, including services without completed orders', () => {
    const order = ['<InspectionGuaranteeStrip', '<InspectionCategoryGrid', 'portal-request', '<InspectionServiceCard']
      .map((marker) => portalPageSource.indexOf(marker))

    expect(order.every((index) => index > 0)).toBe(true)
    expect([...order].sort((left, right) => left - right)).toEqual(order)
    expect(portalPageSource).not.toContain('content.hotServices')
    expect(portalPageSource).not.toContain('content.processSteps')
    expect(portalPageSource).toContain('inspectionCatalogApi.searchServices')
    expect(portalPageSource).not.toContain('content.hero')
    expect(portalPageSource).not.toContain('portal-skeleton__hero')
    expect(portalPageSource).not.toContain('PlatformHeroBanner')
    // The home page uses HomeCarousel exclusively rather than falling back to PlatformHeroBanner.
    expect(platformHomePageSource).toContain('<HomeCarousel')
    expect(platformHomePageSource).not.toContain('<PlatformHeroBanner')
  })

  // Publishing a demand (F1) opens in preview builds only; the service channel decides and handles the tap.
  it('shows the request bar only where the host offers publishing a demand', () => {
    expect(portalPageSource).toContain('v-if="props.showRequestAction" class="portal-request"')
    expect(portalPageSource).toContain("{ showRequestAction: false }")
    expect(portalPageSource).toContain("@click=\"emit('publishDemand')\"")
    expect(portalPageSource).not.toContain('下一阶段接入')
  })

  it('uses the board sizes for scenes and guarantees', () => {
    expect(categoryGridSource).toContain('grid-template-columns: repeat(4, minmax(0, 1fr))')
    expect(categoryGridSource).toContain('width: 44px')
    expect(categoryGridSource).toContain('font-size: 13px')
    expect(categoryGridSource).toContain('v-if="category.subtitle"')
    expect(categoryGridSource).toContain('{{ compactSubtitle(category.subtitle) }}')
    expect(categoryGridSource).toContain(':title="category.subtitle"')
    expect(categoryGridSource).toContain('`${category.name}，${category.subtitle}`')
    expect(guaranteeSource).toContain('background: #eefaf3')
    expect(guaranteeSource).toContain('font-size: 12px')
  })
})

describe('inspection portal inside the home channel', () => {
  it('leaves city, search and the root bar to the home shell', () => {
    expect(portalPageSource).not.toContain('PortalServiceHeader')
    expect(portalPageSource).not.toContain('RootAppTabBar')
    expect(portalPageSource).not.toContain('submitSearch')
    expect(portalPageSource).not.toContain('min-height: 100vh')
  })
})
