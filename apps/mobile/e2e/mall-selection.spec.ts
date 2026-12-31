import { expect, test } from '@playwright/test'

test('场景选机与参数组合在服务端分页，翻页失败可原地重试，清空恢复推荐', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  const searches: URLSearchParams[] = []
  const details: string[] = []
  let failed = false
  const product = {
    category: 'DRONE', brand: '飞行教室', model: 'D1', scenes: ['教育实训'],
    productId: 'a2000000-0000-4000-8000-000000000001', name: '教室航拍机',
    specs: [{ label: '续航', value: '20', unit: '分钟' }], coverImage: null,
    saleMode: 'BUY', sellerCount: 1, price: { fromAmountMinor: 26000, multiplePrices: false, unit: 'ITEM' },
  }
  const facets = {
    brands: ['飞行教室'], scenes: ['教育实训'], fulfilledFrom: ['东营仓'],
    parameters: [{ label: '续航', values: ['20分钟'] }],
  }
  page.on('request', request => {
    if (new URL(request.url()).pathname.includes('/api/v1/mall/products/')) details.push(request.url())
  })
  await page.route('**/api/v1/mall/products?**', route => {
    const params = new URL(route.request().url()).searchParams
    if (params.has('includeFacets')) {
      return route.fulfill({ json: { page: 1, size: 1, total: 1, hasMore: false, items: [product], facets } })
    }
    if (!params.has('scene')) return route.continue()
    searches.push(params)
    const filtered = params.get('value') === '20分钟' && params.get('size') !== '1'
    const next = filtered && params.get('page') === '2'
    if (next && !failed) {
      failed = true
      return route.fulfill({ status: 503, json: {} })
    }
    const item = next ? { ...product, productId: 'a2000000-0000-4000-8000-000000000002', name: '室内实训机' } : product
    return route.fulfill({ json: { page: next ? 2 : 1, size: 1, total: filtered ? 2 : 1, hasMore: filtered && !next, items: [item] } })
  })

  await page.goto('/#/pages/shop/index')
  // Keep the last tab clear of the default floating message button even while scrolling.
  const courses = page.getByTestId('home-feed-tab-COURSE')
  const messages = page.getByTestId('floating-messages')
  await expect(courses).toBeVisible()
  await expect(messages).toBeVisible()
  const tab = (await courses.boundingBox())!
  expect(tab.x + tab.width).toBeLessThanOrEqual((await messages.boundingBox())!.x)
  await page.getByTestId('shop-scene').first().click()
  const feed = page.getByTestId('home-product-feed')
  await expect(feed).toContainText('教室航拍机')
  await page.getByTestId('shop-filter').click()
  for (const key of ['brand', 'fulfilledFrom', 'parameter', 'value']) {
    await page.getByTestId('facet-' + key).first().click()
  }
  await page.getByTestId('mall-filter-apply').click()
  await expect(page.getByTestId('mall-filter-sheet')).toHaveCount(0)
  await expect(feed).toContainText('续航 20分钟')
  const more = page.getByTestId('home-feed-more')
  await expect(more).toBeVisible()
  if (!failed) await more.click()
  await expect(more).toContainText('重试')
  await more.click()
  await expect(feed).toContainText('室内实训机')
  expect(details).toHaveLength(0)
  expect(Object.fromEntries(searches.at(-1)!)).toMatchObject({
    scene: '教育实训', brand: '飞行教室', fulfilledFrom: '东营仓', parameter: '续航', value: '20分钟', page: '2',
  })
  await page.getByTestId('shop-clear').click()
  await expect(page.getByTestId('shop-clear')).toHaveCount(0)
  await expect(feed).not.toContainText('室内实训机')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
