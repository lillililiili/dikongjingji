import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type Page, type Route } from '@playwright/test'

import { testApi } from './support/test-stack'
import type { CityDirectory } from '../src/shared/city/domain/city-directory'
import {
  BUYER,
  apiLogin,
  databaseAvailable,
  offerId,
  purgeBuyerOrders,
  submitOrderByApi,
  type Session,
} from './support/trade-fixtures'

// 全局搜索（计划 08 S5-1，画板 SearchPre、MallSearch、OrderSearch）。真实后端：GET /api/v1/search 读东营的开发种子
// （商品“行业测绘无人机 RTK 版”、四类专业服务里的测绘服务等）；无结果、纠错和“到商城里筛选”用接口桩建前置条件。
// 订单搜索用接口给 dev-customer 建一张商品订单，用例前后删掉。
const compareOutput = resolve(__dirname, '../../../.planning/style-compare/s5-search')
const KIT_FACTORY = offerId('101', '1')
const KIT_PRICE = 129900

async function openHome(page: Page): Promise<void> {
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-page')).toBeVisible()
  await expect(page.getByTestId('home-city')).toContainText('东营')
}

async function typeKeyword(page: Page, keyword: string): Promise<void> {
  const input = page.getByTestId('search-pre-input').locator('input')
  await input.fill(keyword)
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
}

function emptyGroups(scope: string) {
  const group = { total: 0, items: [] }
  const all = scope === 'ALL'
  return {
    products: all || scope === 'PRODUCT' ? group : null,
    services: all || scope === 'SERVICE' ? group : null,
    activities: all || scope === 'ACTIVITY' ? group : null,
    contents: all || scope === 'CONTENT' ? group : null,
    venues: all || scope === 'VENUE' ? group : null,
  }
}

// Answers every search with nothing found (and a correction for 巡简).
async function stubEmptySearch(page: Page): Promise<void> {
  await page.route('**/api/v1/search?**', async (route: Route) => {
    const url = new URL(route.request().url())
    const keyword = url.searchParams.get('keyword') ?? ''
    const scope = url.searchParams.get('scope') ?? 'ALL'
    await route.fulfill({
      json: {
        cityCode: url.searchParams.get('cityCode'),
        keyword,
        scope,
        correction: keyword === '巡简' ? { keyword: '巡检' } : null,
        ...emptyGroups(scope),
      },
    })
  })
}

test.describe('搜索前置页与结果页', () => {
  test('SRCH-001 推荐频道的搜索框进前置页；联想、搜索、结果分组、查看全部、最近搜索', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('search.recent-words'))
    await openHome(page)

    await page.getByTestId('home-search-input').click()
    await expect(page).toHaveURL(/pages\/search\/index\?scope=PRODUCT$/)
    await page.getByTestId('search-scope-all').click()
    await expect(page.getByTestId('search-scope-all')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('search-pre-city')).toHaveText('东营 · 结果按本城可用范围显示')
    await expect(page.getByTestId('search-recent-none')).toHaveText('还没有搜索记录')
    await expect(page.locator('[data-testid^="search-category-"]')).toHaveCount(8)

    // 联想：直达详情的几条，首行是“搜索“测绘””。
    await typeKeyword(page, '测绘')
    await expect(page.getByTestId('search-pre-go')).toContainText('搜索“测绘”')
    const suggestions = page.getByTestId('search-suggestions')
    await expect(suggestions).toContainText('行业测绘无人机')
    await expect(suggestions.locator('.search-highlight__hit').first()).toHaveText('测绘')

    if (process.env.SEARCH_VISUAL) {
      mkdirSync(compareOutput, { recursive: true })
      await page.screenshot({ path: resolve(compareOutput, 'search-pre-typing-390.png') })
    }

    await page.getByTestId('search-pre-submit').click()
    await expect(page).toHaveURL(/pages\/search\/results\?keyword=.*&scope=ALL/)
    await expect(page.getByTestId('search-results-keyword')).toHaveText('测绘')
    const products = page.getByTestId('search-group-product')
    await expect(products).toContainText('商品 ·')
    await expect(products).toContainText('行业测绘无人机')
    const services = page.getByTestId('search-group-service')
    await expect(services).toContainText('测绘')
    await expect(services.locator('[data-testid$="-demand"]').first()).toHaveText('提需求')
    await assertNoHorizontalOverflow(page)

    if (process.env.SEARCH_VISUAL) await page.screenshot({ path: resolve(compareOutput, 'search-results-390.png'), fullPage: true })

    // 查看全部 → 服务页签；其他组不再显示。
    const showAll = page.getByTestId('search-group-service-all')
    if (await showAll.count()) {
      await showAll.click()
    } else {
      await page.getByTestId('search-scope-service').click()
    }
    await expect(page.getByTestId('search-scope-service')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('search-group-product')).toHaveCount(0)
    await expect(page.getByTestId('search-group-service')).toBeVisible()
    await expect(page.getByTestId('search-results-end')).toBeVisible()

    // 点一条服务进它自己的详情页。
    await page.getByTestId('search-group-service').locator('[data-testid^="search-row-"]').first().click()
    await expect(page).toHaveURL(/pages\/(proservice|service\/inspection)\/detail\?serviceId=/)
    await page.goBack()

    // 返回到前置页，“测绘”记在最近搜索里；清空后显示“还没有搜索记录”。
    await page.getByTestId('search-results-back').click()
    await expect(page).toHaveURL(/pages\/search\/index/)
    await page.getByTestId('search-pre-clear').click()
    await expect(page.getByTestId('search-recent-word')).toHaveText(['测绘'])
    await page.getByTestId('search-recent-clear').click()
    await expect(page.getByTestId('search-recent-none')).toBeVisible()
  })

  test('SRCH-002 窄屏完整显示商品搜索提示，从推荐和赛事研学进入时选中对应范围', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 812 })
    await openHome(page)
    const entry = page.getByTestId('home-search-input')
    const homeHint = entry.locator('.home-header__entry-text')
    await expect(homeHint).toHaveText('搜索无人机、机器人、配件')
    expect(await homeHint.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)

    await entry.click()
    await expect(page).toHaveURL(/pages\/search\/index\?scope=PRODUCT/)
    await expect(page.getByTestId('search-scope-product')).toHaveAttribute('aria-selected', 'true')
    const hint = page.getByTestId('search-pre-input').locator('.uni-input-placeholder')
    await expect(hint).toHaveText('搜索无人机、机器人、配件')
    expect(await hint.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.getByTestId('search-pre-back').click()

    await page.getByTestId('home-channel-activity').click()
    await page.getByTestId('home-search-submit').click()
    await expect(page).toHaveURL(/pages\/search\/index\?scope=ACTIVITY/)
    await expect(page.getByTestId('search-scope-activity')).toHaveAttribute('aria-selected', 'true')
  })

  test('SRCH-007 五个专业服务子类共用服务搜索，取消后保留当前子类', async ({ page }) => {
    await openHome(page)
    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    for (const type of ['inspection', 'aerial', 'survey', 'maintenance', 'support']) {
      const tab = page.getByTestId(`service-type-${type}`)
      await tab.click()
      const entry = page.getByTestId('home-search-input')
      await expect(entry).toContainText('搜索无人机巡检、航拍或服务场景')
      await entry.click()
      await expect(page).toHaveURL(/pages\/search\/index\?scope=SERVICE$/)
      await expect(page.getByTestId('search-scope-service')).toHaveAttribute('aria-selected', 'true')
      await page.getByTestId('search-pre-back').click()
      await expect(page.getByTestId('home-channel-service')).toHaveClass(/home-header__channel--active/)
      await expect(tab).toHaveClass(/service-channel__type--active/)
    }
  })

  test('SRCH-008 济南已开通时从设备维护搜本市航拍服务，逐级返回保留搜索词和页签', async ({ page, request }) => {
    // 开发库已给济南上架航拍服务，城市站仍在筹备；只给本次浏览器设置已开通的城市目录。
    const response = await request.get(testApi + '/api/v1/platform/cities')
    expect(response.ok()).toBe(true)
    const directory: CityDirectory = await response.json()
    const cities = directory.provinces.flatMap((province) => province.cities)
    const jinan = cities.find((city) => city.code === '370100')
    if (!jinan) throw new Error('测试城市目录缺少济南')
    jinan.serviceStatus = 'OPEN'
    directory.openCities = cities.filter((city) => city.serviceStatus === 'OPEN')
    directory.preparingCities = cities.filter((city) => city.serviceStatus === 'PREPARING')
    directory.hotCities = directory.hotCities.map((city) => city.code === jinan.code ? jinan : city)
    await page.route('**/api/v1/platform/cities', route => route.fulfill({ json: directory }))
    await openHome(page)
    await page.getByTestId('home-city').click()
    await page.locator('.city-sheet__city', { hasText: '济南市' }).first().click()
    await expect(page.getByTestId('home-city')).toContainText('济南')
    await page.getByTestId('home-channel-service').click()
    await page.getByTestId('service-type-maintenance').click()
    await page.getByTestId('home-search-submit').click()
    await expect(page.getByTestId('search-pre-city')).toHaveText('济南 · 结果按本城可用范围显示')

    await typeKeyword(page, '航拍')
    await page.getByTestId('search-pre-submit').click()
    await expect(page).toHaveURL(/pages\/search\/results\?keyword=.*&scope=SERVICE$/)
    const services = page.getByTestId('search-group-service')
    const park = services.getByTestId('search-row-pro-f2100000-0000-4000-8000-000000000001')
    await expect(park).toContainText('园区与工程航拍')
    // 能源设施航拍只在东营上架。
    await expect(services).not.toContainText('能源设施航拍')
    await park.click()
    await expect(page).toHaveURL(/pages\/proservice\/detail\?serviceId=.*&cityCode=370100$/)
    await expect(page.getByTestId('pro-detail-title')).toHaveText('园区与工程航拍')

    await page.getByTestId('pro-detail-back').click()
    await expect(page.getByTestId('search-results-keyword')).toHaveText('航拍')
    await expect(park).toBeVisible()
    await page.getByTestId('search-results-back').click()
    await expect(page.getByTestId('search-pre-input').locator('input')).toHaveValue('航拍')
    await page.getByTestId('search-pre-back').click()
    await expect(page.getByTestId('home-channel-service')).toHaveClass(/home-header__channel--active/)
    await expect(page.getByTestId('service-type-maintenance')).toHaveClass(/service-channel__type--active/)
    await expect(page.getByTestId('home-city')).toContainText('济南')
  })

  test('SRCH-003 输入常见错字出现纠错，点它改成正确的词', async ({ page }) => {
    await stubEmptySearch(page)
    await page.goto('/#/pages/search/index')
    await typeKeyword(page, '巡简')
    await expect(page.getByTestId('search-pre-fix')).toContainText('你是不是要搜：巡检')
    await page.getByTestId('search-pre-fix').click()
    await expect(page.getByTestId('search-pre-input').locator('input')).toHaveValue('巡检')
    await expect(page.getByTestId('search-pre-go')).toContainText('搜索“巡检”')
  })

  test('SRCH-004 没有结果：综合给发布采购需求和联系客服，单一范围说没有相关场馆', async ({ page }) => {
    await stubEmptySearch(page)
    await page.goto(`/#/pages/search/results?keyword=${encodeURIComponent('激光雷达模块')}&scope=ALL`)
    const empty = page.getByTestId('search-results-empty')
    await expect(empty).toContainText('没有找到“激光雷达模块”')
    await expect(empty).toContainText('换个关键词试试，或者直接把需求发给平台，由商家报价。')
    await expect(page.getByTestId('search-results-demand')).toHaveText('发布采购需求')
    await expect(page.getByTestId('search-results-support')).toHaveText('联系客服')

    await page.getByTestId('search-scope-venue').click()
    await expect(page.getByTestId('search-results-scope-empty')).toHaveText('没有找到相关场馆')

    // 搜索失败可以重试。
    await page.unroute('**/api/v1/search?**')
    await page.route('**/api/v1/search?**', (route) => route.fulfill({ status: 503, json: { code: 'COMMON_UNAVAILABLE', message: 'down', traceId: 't' } }))
    await page.getByTestId('search-scope-content').click()
    await expect(page.getByTestId('search-results-error')).toBeVisible()
    await page.unroute('**/api/v1/search?**')
    await stubEmptySearch(page)
    await page.getByTestId('search-results-retry').click()
    await expect(page.getByTestId('search-results-scope-empty')).toHaveText('没有找到相关内容')
  })

  test('SRCH-005 推荐页提交商品关键词直接进入商城，可筛选、排序并返回原搜索', async ({ page }) => {
    await openHome(page)
    await page.getByTestId('home-search-input').click()
    const suggestions = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/api/v1/search' && url.searchParams.get('scope') === 'PRODUCT'
        && url.searchParams.get('keyword') === '无人机' && response.ok()
    })
    await typeKeyword(page, '无人机')
    await suggestions
    await page.getByTestId('search-pre-input').locator('input').press('Enter')
    await expect(page).toHaveURL(/pages\/mall\/index\?.*keyword=/)
    await expect(page.getByTestId('mall-chip-keyword')).toContainText('“无人机”')
    await expect(page.getByTestId('mall-filter-open')).toBeVisible()
    await page.getByTestId('mall-sort-price').click()
    await expect(page.getByTestId('mall-sort-price')).toHaveAttribute('data-sort', 'PRICE_ASC')
    await expect(page.locator('.mall-card').first()).toBeVisible()
    await page.getByTestId('mall-catalog-back').click()
    await expect(page.getByTestId('search-pre-input').locator('input')).toHaveValue('无人机')
  })

  test('SRCH-006 发现搜索只查内容，按发布者检索，切换类型并从视频或文章返回', async ({ page }) => {
    await page.goto('/#/pages/discover/index')
    await expect(page.getByTestId('content-discover')).toBeVisible()
    await page.getByTestId('discover-search').click()
    const tabs = page.getByRole('tablist', { name: '搜索范围' })
    await expect(tabs.getByRole('tab')).toHaveText(['全部', '视频', '资讯'])
    await expect(tabs.getByRole('tab', { selected: true })).toHaveText('全部')
    await expect(page.getByText('按类目找')).toHaveCount(0)
    const input = page.getByTestId('search-pre-input').locator('input')
    await expect(page.getByTestId('search-pre-input')).toContainText('搜索视频、资讯或发布者')
    await input.fill('示例机器人商家')
    await input.press('Enter')
    const rows = page.getByTestId('discover-search-result')
    await expect(rows).toHaveCount(2)
    await tabs.getByText('资讯').click()
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('给孩子选编程机器人')
    await rows.click()
    await expect(page.getByTestId('content-article-title')).toContainText('给孩子选编程机器人')
    await page.getByTestId('content-article-back').click()
    await expect(input).toHaveValue('示例机器人商家')
    await expect(tabs.getByRole('tab', { selected: true })).toHaveText('资讯')
    await tabs.getByText('视频').click()
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('3 分钟看懂编程机器人')
    await rows.click()
    await expect(page.getByTestId('content-video-feed')).toHaveAttribute('data-video', 'f3200000-0000-4000-8000-000000000001')
    await page.getByTestId('video-feed-search').click()
    await expect(tabs.getByRole('tab', { selected: true })).toHaveText('视频')
    await expect(page.getByTestId('search-recent-word')).toHaveText(['示例机器人商家'])
    await page.getByTestId('search-recent-clear').click()
    await expect(page.getByTestId('search-recent-none')).toBeVisible()
  })

  test('SRCH-009 视频和资讯入口沿用频道，按标题查找，返回原频道', async ({ page }) => {
    await page.goto('/#/pages/discover/index')
    for (const [channel, label] of [['video', '视频'], ['knowledge', '资讯']]) {
      const entry = page.getByTestId('discover-channel-' + channel)
      await entry.click()
      if (channel === 'video') {
        await page.getByTestId('video-feed-back').click()
        await expect(page.getByTestId('content-video-feed')).toHaveCount(0)
      }
      await page.getByTestId('discover-search').click()
      await expect(page.getByRole('tab', { name: label, selected: true })).toBeVisible()
      await typeKeyword(page, '3分钟看懂')
      await page.getByTestId('search-pre-submit').click()
      if (channel === 'video') {
        await expect(page.getByTestId('discover-search-result')).toContainText('3 分钟看懂编程机器人')
      } else {
        await expect(page.getByTestId('discover-search-empty')).toBeVisible()
      }
      await page.getByTestId('search-pre-back').click()
      await expect(entry).toHaveAttribute('aria-selected', 'true')
    }
  })

  test('SRCH-010 发现搜索重试、翻页、复用和清空记录，不影响首页记录', async ({ page }) => {
    await openHome(page)
    await page.getByTestId('home-search-input').click()
    await typeKeyword(page, '无人机')
    await page.getByTestId('search-pre-submit').click()
    await expect(page.getByTestId('mall-catalog-back')).toBeVisible()
    await page.goto('/#/pages/discover/index')
    await page.getByTestId('discover-search').click()
    await expect(page.getByTestId('search-recent-none')).toBeVisible()

    // Keep the connection down until the retry is visible. The real backend then returns one match per page.
    let offline = true
    const globalRequests: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/v1/search') globalRequests.push(request.url())
    })
    await page.route('**/api/v1/content/feed?**', async (route) => {
      const url = new URL(route.request().url())
      if (!url.searchParams.has('keyword')) return route.continue()
      if (offline) return route.abort()
      url.searchParams.set('size', '1')
      await route.continue({ url: url.toString() })
    })
    await typeKeyword(page, '示例机器人商家')
    await page.getByTestId('search-pre-submit').click()
    await expect(page.getByTestId('discover-search-retry')).toBeVisible()
    offline = false
    await page.getByTestId('discover-search-retry').click()
    const rows = page.getByTestId('discover-search-result')
    await expect(rows).toHaveCount(1)
    await page.getByText('加载更多', { exact: true }).click()
    await expect(rows).toHaveCount(2)
    await page.getByTestId('search-pre-clear').click()
    await page.getByTestId('search-recent-word').click()
    await expect(rows).toHaveCount(1)
    await page.getByTestId('search-pre-clear').click()
    await page.getByTestId('search-recent-clear').click()
    await expect(page.getByTestId('search-recent-none')).toBeVisible()
    expect(globalRequests).toEqual([])
    await openHome(page)
    await page.getByTestId('home-search-input').click()
    await expect(page.getByTestId('search-recent-word')).toHaveText(['无人机'])
  })

  for (const width of [320, 375, 430]) {
    test(`SRCH-011 发现搜索 ${width} 宽，输入前和结果列表无横向溢出`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 812 })
      await page.goto('/#/pages/discover/index')
      await page.getByTestId('discover-search').click()
      await expect(page.getByTestId('search-recent-none')).toBeVisible()
      await assertNoHorizontalOverflow(page)
      if (process.env.DISCOVER_SEARCH_VISUAL) {
        await page.screenshot({ path: testInfo.outputPath(`discover-search-${width}.png`) })
      }
      await typeKeyword(page, '机器人')
      await expect(page.getByTestId('discover-search-result').first()).toBeVisible()
      await assertNoHorizontalOverflow(page)
      if (process.env.DISCOVER_SEARCH_VISUAL) {
        await page.screenshot({ path: testInfo.outputPath(`discover-results-${width}.png`) })
      }
    })
  }
})

test('ORDS-002 搜索读到第 1001 笔历史订单，进入空搜索时不加载历史', async ({ page }) => {
  const requested: number[] = []
  let failLastPage = true
  await page.addInitScript(() => localStorage.setItem('inspection.accessToken', 'order-search-test'))
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname !== '/api/v1/inspection/reservations') {
      await route.fulfill({ json: { items: [], total: 0, hasMore: false } })
      return
    }
    const number = Number(url.searchParams.get('page'))
    const size = Number(url.searchParams.get('size'))
    requested.push(number)
    const offset = (number - 1) * size
    if (offset === 1000 && failLastPage) {
      await route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } })
      return
    }
    const items = Array.from({ length: Math.min(size, 1001 - offset) }, (_, index) => ({
      reservationId: `res-${offset + index}`, reservationNo: `IR-${offset + index}`,
      serviceId: 'service-1', serviceTitle: offset + index === 1000 ? '旧单巡检' : '日常巡检',
      cityCode: '370500', locationSummary: '东营', preferredServiceDate: '2026-11-25',
      submittedAt: '2026-11-17T01:00:00Z', stage: 'AWAITING_PLAN', reservationStatus: 'SUBMITTED', currency: 'CNY',
    }))
    await route.fulfill({ json: { items, total: 1001, hasMore: offset + items.length < 1001 } })
  })
  await page.goto('/#/pages/mine/order-search')
  await expect(page.getByTestId('order-search-recent-none')).toBeVisible()
  expect(requested).toEqual([])
  await page.getByTestId('order-search-input').locator('input').fill('旧单巡检')
  await expect(page.getByTestId('order-search-error')).toBeVisible()
  await expect(page.getByTestId('order-search-empty')).toHaveCount(0)
  failLastPage = false
  await page.getByTestId('order-search-retry').click()
  await expect(page.getByTestId('order-search-hit-inspection-res-1000')).toContainText('旧单巡检')
  expect(requested.filter((number) => number === 21)).toHaveLength(2)
})

test.describe('订单搜索', () => {
  test.describe.configure({ mode: 'serial' })

  let buyer: Session

  test.beforeEach(async ({ request }) => {
    const signedIn = await apiLogin(request, BUYER)
    test.skip(!signedIn, '本地后端没有开发账号（不是 dev 配置）')
    test.skip(!databaseAvailable(), '没有本地开发数据库容器，无法清理测试数据')
    buyer = signedIn as Session
    purgeBuyerOrders()
  })

  test.afterAll(() => {
    if (databaseAvailable()) purgeBuyerOrders()
  })

  test('ORDS-001 我的订单的搜索图标进订单搜索；按商品名、订单号后几位搜；搜不到时给出口', async ({ page, request }) => {
    const order = await submitOrderByApi(request, buyer, { offer: KIT_FACTORY, mode: 'PICKUP', payableMinor: KIT_PRICE })
    await page.addInitScript((token) => {
      localStorage.setItem('inspection.accessToken', token)
      localStorage.removeItem('orders.recent-search-words')
    }, buyer.token)

    await page.goto('/#/pages/mine/orders')
    await expect(page.getByTestId('my-orders-head')).toContainText('我的订单')
    await page.getByTestId('my-orders-search').click()
    await expect(page).toHaveURL(/pages\/mine\/order-search$/)
    await expect(page.getByTestId('order-search-recent-none')).toHaveText('还没有搜索记录')
    await expect(page.getByTestId('order-search')).toContainText('可以这样搜')

    const input = page.getByTestId('order-search-input').locator('input')
    await input.fill('编程机器人')
    await expect(page.getByTestId('order-search-count')).toContainText('“编程机器人” · 找到')
    const hit = page.getByTestId(`order-search-hit-goods-${order.orderId}`)
    await expect(hit).toContainText('编程机器人探索套装')
    // The card's first line (the seller) is a highlight too, with nothing matched; look at the title.
    await expect(hit.locator('.order-search__title .search-highlight__hit')).toHaveText('编程机器人')
    await page.getByTestId('order-search-submit').click()

    // 订单号不分大小写，可只输后几位。
    const orderNo = (await hit.locator('.order-search__no').innerText()).replace('订单号', '').trim()
    await input.fill(orderNo.slice(-6).toLowerCase())
    await expect(hit).toBeVisible()

    await input.fill('激光雷达模块')
    await expect(page.getByTestId('order-search-empty')).toContainText('没有找到“激光雷达模块”')
    await expect(page.getByTestId('order-search-all')).toHaveText('查看全部订单')

    await page.getByTestId('order-search-clear').click()
    await expect(page.getByTestId('order-search-recent-word')).toHaveText(['编程机器人'])

    await page.getByTestId('order-search-recent-word').click()
    await hit.click()
    await expect(page).toHaveURL(new RegExp(`pages/mine/goods-order\\?orderId=${order.orderId}`))
  })
})
