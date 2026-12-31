import { expect, test } from '@playwright/test'

test('首页、独立商城、旧目录和详情共用同类对比，列表不逐卡补详情', async ({ page }) => {
  const details: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (/^\/api\/v1\/mall\/products\/[a-f0-9-]+$/.test(path)) details.push(path)
  })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/#/pages/home/index')
  await page.getByTestId('feed-compare').click()
  const picker = page.getByTestId('shop-compare-picker')
  const options = picker.locator('.option')
  await expect(options.nth(1)).toBeVisible()
  await options.first().click()
  await options.nth(1).click()
  const first = (await options.first().getAttribute('data-testid'))!.replace('picker-product-', '')
  expect(details).toHaveLength(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.getByTestId('compare-picker-start').click()
  await expect(page.getByTestId('mall-compare-count')).toHaveText('2 / 3')
  expect(details).toHaveLength(2)
  await page.getByTestId('mall-compare-only-different').click()
  await expect(page.getByTestId('mall-compare-row-invoice')).toHaveCount(0)
  await page.getByTestId('mall-compare-open-' + first).click()
  await expect(page.getByTestId('product-compare')).toHaveAttribute('aria-label', /已选/)
  await page.getByTestId('product-compare').click()
  await expect(picker.locator('.option[aria-pressed=true]')).toHaveCount(2)
  await page.getByTestId('compare-picker-close').click()
  await page.goto('/?tab=shop#/pages/shop/index')
  await expect(page.getByTestId('feed-compare')).toContainText('(2)')
  await page.getByTestId('home-feed-tab-DRONE').click()
  const card = page.getByTestId('home-feed-product-' + first)
  await expect(card.getByTestId('feed-add-compare')).toHaveAttribute('aria-pressed', 'true')
  await card.locator('.goods-card__picture').click()
  await expect(page).toHaveURL(new RegExp('pages/mall/product\\?productId=' + first))
  await page.goto('/?tab=catalog#/pages/mall/index?category=DRONE&cityCode=370500')
  await expect(page.getByTestId('mall-product-' + first).getByTestId('compare-check')).toHaveAttribute('data-checked', 'true')
})

test('跨类链接和本城失效的商品都不能组成对比表', async ({ page }) => {
  const robot = 'c2000000-0000-4000-8000-000000000101'
  const drone = 'c2000000-0000-4000-8000-000000000201'
  await page.goto('/#/pages/mall/compare?ids=' + robot + ',' + drone + '&cityCode=370500')
  await expect(page.getByTestId('mall-compare-too-few')).toBeVisible()
  await page.route('**/api/v1/mall/products/' + robot + '?**', route => route.fulfill({ status: 404, json: {} }))
  await page.goto('/?retry=1#/pages/mall/compare?ids=' + robot + ',' + drone + '&cityCode=370500')
  await expect(page.getByTestId('mall-compare-too-few')).toBeVisible()
})

test('对比面板按页加载，失败重试保留已选，限制选择第四款', async ({ page }) => {
  let requests = 0
  await page.route('**/api/v1/mall/products?**', route => {
    const params = new URL(route.request().url()).searchParams
    if (params.get('category') !== 'DRONE') return route.continue()
    const pageNo = Number(params.get('page'))
    requests++
    if (requests === 2) return route.fulfill({ status: 503, json: {} })
    const items = (pageNo === 1 ? [1, 2] : [3, 4]).map(index => ({
      productId: 'a146bdf0-80ef-4907-89af-35e169c41d3' + index,
      category: 'DRONE', name: '测试机型' + index, coverImage: null, saleMode: 'BUY', sellerCount: 1,
      price: { fromAmountMinor: 345600, unit: 'ITEM', multiplePrices: false }, experienceBadge: null,
    }))
    return route.fulfill({ json: { total: 4, page: pageNo, size: 2, items, hasMore: pageNo === 1 } })
  })
  await page.goto('/#/pages/home/index')
  await page.getByTestId('feed-compare').click()
  const picker = page.getByTestId('shop-compare-picker')
  const rows = picker.locator('.option')
  await rows.first().click()
  expect(requests).toBe(1)
  await picker.getByText('加载更多商品').click()
  await picker.getByText('加载失败，点此重试').click()
  await expect(rows).toHaveCount(4)
  await expect(rows.first()).toHaveAttribute('aria-pressed', 'true')
  for (const index of [1, 2, 3]) await rows.nth(index).click()
  await expect(picker.locator('.option[aria-pressed=true]')).toHaveCount(3)
  await expect(rows.nth(3)).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('compare-picker-start')).toContainText('3/3')
})
