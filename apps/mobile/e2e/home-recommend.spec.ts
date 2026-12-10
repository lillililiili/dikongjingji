import { expect, test, type Page } from '@playwright/test'

interface CatalogPage {
  items: { productId: string; name: string }[]
  total: number
  hasMore: boolean
}

function listResponse(page: Page, shelf: string, category: string | null = null, city = '370500', number = 1) {
  return page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/mall/products' && url.searchParams.get('shelf') === shelf
      && url.searchParams.get('cityCode') === city && url.searchParams.get('category') === category
      && Number(url.searchParams.get('page') || 1) === number && response.ok()
  })
}

test.describe('首页推荐商品', () => {
  test('HOME-R01 本地好物和双列商品读取各自的真实货架，详情返回保留列表', async ({ page }) => {
    const local = listResponse(page, 'LOCAL')
    const feed = listResponse(page, 'CITY')
    await page.goto('/#/pages/home/index')
    const nearby: CatalogPage = await (await local).json()
    const products: CatalogPage = await (await feed).json()
    expect(nearby.items.length).toBeGreaterThan(0)
    const nearbyCard = page.getByTestId('home-local-product-' + nearby.items[0].productId)
    await expect(nearbyCard).toBeVisible()
    expect(nearby.hasMore).toBe(true)
    const nextLocal = listResponse(page, 'LOCAL', null, '370500', 2)
    await page.getByTestId('home-local-more').click()
    const localPageTwo: CatalogPage = await (await nextLocal).json()
    await expect(page.locator('[data-testid^="home-local-product-"]')).toHaveCount(nearby.items.length + localPageTwo.items.length)
    const cards = page.locator('[data-testid^="home-feed-product-"]')
    await expect(cards).toHaveCount(products.items.length)
    const first = products.items[0]
    await expect(cards.first()).toContainText(first.name)
    await cards.first().click()
    await expect(page.getByTestId('mall-product-name')).toHaveText(first.name)
    await page.getByTestId('mall-product-back').click()
    await expect(cards.first()).toContainText(first.name)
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
