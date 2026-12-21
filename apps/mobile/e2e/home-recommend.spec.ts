import { expect, test, type Page } from '@playwright/test'

interface CatalogPage {
  items: { productId: string; name: string; saleMode: string }[]
  total: number
  hasMore: boolean
}

function listResponse(page: Page, shelf: string, category: string | null = null, city = '370500', number = 1) {
  return page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/mall/products' && url.searchParams.get('shelf') === shelf
      && url.searchParams.get('cityCode') === city && url.searchParams.get('category') === category
      && url.searchParams.get('size') !== '1' // The filter sheet requests one item for its count preview.
      && Number(url.searchParams.get('page') || 1) === number && response.ok()
  })
}

test.describe('首页推荐商品', () => {
  test('HOME-R01 本地好物最多四件，更多进入本市完整列表，详情和目录能返回', async ({ page }) => {
    const local = listResponse(page, 'LOCAL')
    const feed = listResponse(page, 'CITY')
    await page.goto('/#/pages/home/index')
    const nearby: CatalogPage = await (await local).json()
    const products: CatalogPage = await (await feed).json()
    expect(nearby.total).toBeGreaterThan(4)
    expect(nearby.items).toHaveLength(4)
    const preview = page.locator('[data-testid^="home-local-product-"]')
    await expect(preview).toHaveCount(4)
    const localList = listResponse(page, 'LOCAL')
    await page.getByTestId('home-local-more').click()
    const catalog: CatalogPage = await (await localList).json()
    await expect(page.getByTestId('mall-channel')).toBeVisible()
    const params = new URLSearchParams(new URL(page.url()).hash.split('?')[1])
    expect(params.get('shelf')).toBe('LOCAL')
    expect(params.get('cityCode')).toBe('370500')
    expect(catalog.total).toBe(nearby.total)
    expect(catalog.items.slice(0, 4).map(p => p.productId)).toEqual(nearby.items.map(p => p.productId))
    const all = [...catalog.items]
    if (catalog.hasMore) {
      const second = listResponse(page, 'LOCAL', null, '370500', 2)
      await page.getByTestId('mall-list-more').scrollIntoViewIfNeeded()
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      const next: CatalogPage = await (await second).json()
      all.push(...next.items)
    }
    await expect(page.locator('.mall-card')).toHaveCount(all.length)
    expect(new Set(all.map(p => p.productId)).size).toBe(all.length)
    const last = all[all.length - 1]
    await page.getByTestId('mall-product-' + last.productId).click()
    await expect(page.getByTestId('mall-product-name')).toHaveText(last.name)
    await page.getByTestId('mall-product-back').click()
    await expect(page.getByTestId('mall-product-' + last.productId)).toBeVisible()
    await page.getByTestId('mall-catalog-back').click()
    await expect(preview).toHaveCount(4)
    const cards = page.locator('[data-testid^="home-feed-product-"]')
    await expect(cards).toHaveCount(products.items.length)
    const first = products.items[0]
    await expect(cards.first()).toContainText(first.name)
    await cards.first().click()
    await expect(page.getByTestId('mall-product-name')).toHaveText(first.name)
    await page.getByTestId('mall-product-back').click()
    await expect(cards.first()).toContainText(first.name)
  })

  test('HOME-R06 本地列表排序、筛选和切换类目保留本地范围', async ({ page, request }) => {
    const local = listResponse(page, 'LOCAL')
    const outside: string[] = []
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.pathname === '/api/v1/mall/products' && url.searchParams.get('shelf') !== 'LOCAL') {
        outside.push(url.search)
      }
    })
    await page.goto('/#/pages/mall/index?shelf=LOCAL&cityCode=370500')
    const initial = await local
    const allUrl = new URL(initial.url())
    allUrl.searchParams.set('size', '50')
    const allLocal: CatalogPage = await (await request.get(allUrl.toString())).json()
    const allowed = allLocal.items.map(item => item.productId)
    allUrl.searchParams.set('shelf', 'CITY')
    const city: CatalogPage = await (await request.get(allUrl.toString())).json()
    expect(city.items.some(item => !allowed.includes(item.productId))).toBe(true)
    const sorted = listResponse(page, 'LOCAL')
    await page.getByTestId('mall-sort-price').click()
    const prices = await sorted
    expect(new URL(prices.url()).searchParams.get('sort')).toBe('PRICE_ASC')
    const sortedCards: CatalogPage = await prices.json()
    expect(sortedCards.items.every(item => allowed.includes(item.productId))).toBe(true)
    await page.getByTestId('mall-filter-open').click()
    await page.getByTestId('mall-filter-buy').click()
    const buying = listResponse(page, 'LOCAL')
    await page.getByTestId('mall-filter-apply').click()
    const applied = await buying
    expect(new URL(applied.url()).searchParams.get('saleModes')).toBe('BUY')
    const filtered: CatalogPage = await applied.json()
    expect(filtered.items.length).toBeGreaterThan(0)
    expect(filtered.items.every(item => allowed.includes(item.productId) && item.saleMode === 'BUY')).toBe(true)
    await expect(page.locator('.mall-card')).toHaveCount(filtered.items.length)
    const byCategory = listResponse(page, 'LOCAL', 'ROBOT')
    await page.getByTestId('mall-category-robot').click()
    const robots: CatalogPage = await (await byCategory).json()
    expect(robots.items.length).toBeGreaterThan(0)
    expect(robots.items.every(item => allowed.includes(item.productId))).toBe(true)
    await expect(page.locator('.mall-card')).toHaveCount(robots.items.length)
    const courses = listResponse(page, 'LOCAL', 'COURSE')
    await page.getByTestId('mall-category-course').click()
    const courseGoods: CatalogPage = await (await courses).json()
    await expect(page.locator('.mall-card')).toHaveCount(courseGoods.items.length)
    expect(outside).toEqual([])
  })

  test('HOME-R07 首页按本市实际件数展示，非空时都能进入完整本地商品列表', async ({ page }) => {
    const local = listResponse(page, 'LOCAL')
    await page.goto('/#/pages/home/index')
    const catalog: CatalogPage = await (await local).json()
    const preview = page.locator('[data-testid^="home-local-product-"]')
    await expect(preview).toHaveCount(Math.min(4, catalog.total))
    if (!catalog.total) {
      await expect(page.getByTestId('home-local-goods')).toHaveCount(0)
      await expect(page.getByTestId('home-local-more')).toHaveCount(0)
      return
    }
    const refreshed = listResponse(page, 'LOCAL')
    await page.getByTestId('home-local-more').click()
    const list: CatalogPage = await (await refreshed).json()
    expect(list.total).toBe(catalog.total)
    await expect(page.locator('.mall-card')).toHaveCount(list.items.length)
  })

  test('HOME-R02 切换类目和加载下一页均按城市查询，列表没有重复卡片', async ({ page }) => {
    const firstPage = listResponse(page, 'CITY')
    await page.goto('/#/pages/home/index')
    const first: CatalogPage = await (await firstPage).json()
    expect(first.hasMore).toBe(true)
    const nextPage = listResponse(page, 'CITY', null, '370500', 2)
    await page.getByTestId('home-feed-more').click()
    const next: CatalogPage = await (await nextPage).json()
    const cards = page.locator('[data-testid^="home-feed-product-"]')
    await expect(cards).toHaveCount(first.items.length + next.items.length)
    for (const product of next.items) {
      await expect(page.getByTestId('home-feed-product-' + product.productId)).toHaveCount(1)
    }
    const robots = listResponse(page, 'CITY', 'ROBOT')
    await page.getByTestId('home-feed-tab-ROBOT').click()
    const filtered: CatalogPage = await (await robots).json()
    await expect(cards).toHaveCount(filtered.items.length)
    await expect(cards.first()).toContainText(filtered.items[0].name)
  })

  test('HOME-R08 推荐页课程使用课程目录，切回商品时恢复商品查询', async ({ page }) => {
    const feed = listResponse(page, 'CITY')
    await page.goto('/#/pages/home/index')
    await feed
    const mallCourses: string[] = []
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.pathname === '/api/v1/mall/products' && url.searchParams.get('category') === 'COURSE') {
        mallCourses.push(request.url())
      }
    })
    const courses = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/api/v1/courses' && url.searchParams.get('cityCode') === '370500' && response.ok()
    })
    await page.getByTestId('home-feed-tab-COURSE').click()
    await courses
    await expect(page.getByTestId('course-list')).toBeVisible()
    await expect(page.getByTestId('home-feed-tab-COURSE')).toHaveAttribute('aria-selected', 'true')
    const robots = listResponse(page, 'CITY', 'ROBOT')
    await page.getByTestId('home-feed-tab-ROBOT').click()
    await robots
    await expect(page.getByTestId('course-list')).toHaveCount(0)
    expect(mallCourses).toEqual([])
  })

  test('HOME-R03 没有本地好物时隐藏该区，无商品的类目显示空状态', async ({ page }) => {
    await page.route('**/api/v1/mall/products?**', route => {
      return route.fulfill({ json: { items: [], total: 0, hasMore: false, page: 1, size: 10 } })
    })
    await page.goto('/#/pages/home/index')
    await expect(page.getByTestId('home-feed-empty')).toBeVisible()
    await expect(page.getByTestId('home-local-goods')).toHaveCount(0)
    await expect(page.locator('[data-testid^="home-feed-product-"]')).toHaveCount(0)
    await expect(page.getByTestId('home-feed-retry')).toHaveCount(0)
  })

  test('HOME-R04 推荐列表失败后可重试，重新读取真实商品', async ({ page }) => {
    let unavailable = true
    await page.route('**/api/v1/mall/products?**', route =>
      unavailable && new URL(route.request().url()).searchParams.get('shelf') === 'CITY'
        ? route.fulfill({ status: 503, json: {} })
        : route.continue())
    await page.goto('/#/pages/home/index')
    await expect(page.getByTestId('home-feed-retry')).toBeVisible()
    unavailable = false
    const reload = listResponse(page, 'CITY')
    await page.getByTestId('home-feed-retry').click()
    const result: CatalogPage = await (await reload).json()
    await expect(page.getByTestId('home-feed-product-' + result.items[0].productId)).toBeVisible()
  })

  test('HOME-R05 切换到筹备城市后推荐展示全国配送商品', async ({ page }) => {
    await page.goto('/#/pages/home/index')
    await expect(page.getByTestId('home-city')).toContainText('东营')
    await page.getByTestId('home-city').click()
    const nationwide = listResponse(page, 'NATIONWIDE', null, '370700')
    await page.locator('.city-sheet__city', { hasText: '潍坊市' }).first().click()
    const result: CatalogPage = await (await nationwide).json()
    await expect(page.getByTestId('home-city')).toContainText('潍坊')
    await expect(page.getByTestId('home-local-goods')).toHaveCount(0)
    await expect(page.locator('[data-testid^="home-feed-product-"]')).toHaveCount(result.items.length)
  })
})
