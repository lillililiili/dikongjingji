import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import { promotionPreviewPath } from '../../../packages/home-carousel/destination'
import { swipeCarouselTo } from './support/home-carousel'

const image = '/api/v1/dev-media/images/home/hero-world.jpg'
const card = {
  id: 'artwork-card', layout: 'CARD', title: '编程机器人与配件精选', description: '探索搭建与编程',
  tag: '本周推荐', actionLabel: '查看商品', imageUrl: image, imageAlt: '可编程机器人',
  tone: 'MINT', focusX: 83, focusY: 24, targetType: 'CATEGORY', targetId: 'ROBOT',
}
const poster = { ...card, id: 'artwork-poster', layout: 'POSTER', imageAlt: '查看机器人分类和在售商品' }
const feed = '**/api/v1/home/carousel?*'
const home = '/#/pages/home/index'

test.use({ reducedMotion: 'reduce' })

test('图文自动换行，海报裁切保留焦点并能从整张图片进入分类', async ({ page }, testInfo) => {
  await page.route(feed, route => route.fulfill({ json: { items: [card, poster] } }))
  const output = resolve(testInfo.outputDir, 'layout')
  mkdirSync(output, { recursive: true })
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(home)
    await swipeCarouselTo(page, card.id)
    const artwork = page.getByTestId('home-carousel-slide-' + card.id)
    const headline = artwork.locator('.promotion-banner__title')
    const frame = await artwork.boundingBox()
    const titleBox = await headline.boundingBox()
    expect(frame!.width).toBeLessThanOrEqual(width)
    expect(titleBox!.height).toBeGreaterThan(28)
    expect(titleBox!.height).toBeLessThanOrEqual(56)
    await expect(artwork.locator('.promotion-banner__image')).toHaveCSS('background-position', '83% 24%')
    await artwork.screenshot({ path: resolve(output, 'card-' + width + '.png') })
    await swipeCarouselTo(page, poster.id)
    const fullImage = page.getByTestId('home-carousel-slide-' + poster.id)
    await expect(fullImage).toHaveAccessibleName(poster.imageAlt)
    expect(await fullImage.innerText()).toBe('')
    const imageBox = await fullImage.locator('.promotion-banner__image').boundingBox()
    expect(imageBox!.width).toBeCloseTo(frame!.width)
    expect(imageBox!.height).toBeCloseTo(frame!.height)
    await fullImage.screenshot({ path: resolve(output, 'poster-' + width + '.png') })
    await fullImage.click()
    await expect(page.getByTestId('mall-channel')).toBeVisible()
    await expect(page).toHaveURL(/category=ROBOT/)
    await page.goBack()
    await expect(page.getByTestId('home-city')).toContainText('东营')
  }
})

test('停留首页时原本为空的轮播按开始、结束时间自动展示和撤下', async ({ page }) => {
  let reads = 0
  await page.route(feed, route => {
    // Deliberately use a different year from the device clock.
    const serverTime = 2_208_988_799_000 + reads++ * 1_500
    return route.fulfill({ json: {
      serverTime: new Date(serverTime).toISOString(),
      nextChangeAt: reads < 3 ? new Date(serverTime + 1_500).toISOString() : null,
      items: reads === 2 ? [poster] : [],
    } })
  })
  await page.goto(home)
  await expect(page.getByTestId('home-carousel-slide-' + poster.id)).toBeVisible()
  await expect(page.getByTestId('home-carousel')).toHaveCount(0)
  expect(reads).toBe(3)
})

test('筹备城市试跳、筛选、刷新都使用全国配送货架，返回仍是该城市首页', async ({ page }) => {
  const preview = promotionPreviewPath('CATEGORY', 'ROBOT', '370100')
  const readShelf = (extra: Record<string, string> = {}) => page.waitForResponse(response => {
    const url = new URL(response.url())
    const query = { cityCode: '370100', shelf: 'NATIONWIDE', category: 'ROBOT', ...extra }
    return response.ok() && url.pathname === '/api/v1/mall/products'
      && Object.entries(query).every(([key, value]) => url.searchParams.get(key) === value)
  })
  const [first] = await Promise.all([readShelf(), page.goto('/#' + preview)])
  const result = await first.json()
  expect(result.items.map((item: { productId: string }) => item.productId)).not.toContain('c2000000-0000-4000-8000-000000000901')
  await expect(page.getByTestId('mall-channel')).toBeVisible()
  await expect(page).toHaveURL(/shelf=NATIONWIDE&cityCode=370100&category=ROBOT/)
  await Promise.all([readShelf({ sort: 'PRICE_ASC' }), page.getByTestId('mall-sort-price').click()])
  await page.getByTestId('mall-filter-open').click()
  await page.getByTestId('mall-filter-min-price').locator('input').fill('10')
  await Promise.all([readShelf({ minPriceMinor: '1000' }), page.getByTestId('mall-filter-apply').click()])
  await Promise.all([readShelf(), page.reload()])
  await page.getByTestId('mall-catalog-back').click()
  await expect(page.getByTestId('home-city')).toContainText('济南')
})

test('已开通城市从商城频道轮播进入本市货架', async ({ page }) => {
  const listing = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.ok() && url.pathname === '/api/v1/mall/products'
      && url.searchParams.get('cityCode') === '370500' && url.searchParams.get('shelf') === 'CITY'
  })
  await page.goto('/#' + promotionPreviewPath('CHANNEL', 'MALL', '370500'))
  await listing
  await expect(page.getByTestId('mall-channel')).toBeVisible()
  await expect(page).toHaveURL(/shelf=CITY&cityCode=370500/)
})

test('从后台试跳后刷新商城，浏览器后退只回城市首页一次', async ({ page }) => {
  await page.goto('/#' + promotionPreviewPath('CHANNEL', 'MALL', '370100'))
  await expect(page.getByTestId('mall-channel')).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('mall-channel')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/pages\/home\/index\?cityCode=370100$/)
  await expect(page.getByTestId('home-city')).toContainText('济南')
})

test('到期读取失败可重试，切回后台标签页后重新读取当前轮播', async ({ page }) => {
  let reads = 0
  await page.route(feed, route => {
    reads++
    if (reads === 2) return route.fulfill({ status: 503, json: { message: '暂时无法读取轮播' } })
    return route.fulfill({ json: {
      serverTime: '2040-01-01T00:00:00Z', nextChangeAt: reads === 1 ? '2040-01-01T00:00:02Z' : null,
      items: reads === 1 ? [card] : reads === 3 ? [] : [poster],
    } })
  })
  await page.goto(home)
  await expect(page.getByTestId('home-carousel-slide-' + card.id)).toBeVisible()
  await expect(page.getByTestId('carousel-retry')).toBeVisible()
  await expect(page.getByTestId('home-carousel')).toHaveCount(0)
  await page.getByTestId('carousel-retry').click()
  await expect(page.getByTestId('carousel-retry')).toHaveCount(0)
  await expect.poll(() => reads).toBe(3)
  for (const hidden of [true, false]) {
    await page.evaluate(hidden => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  }
  await expect(page.getByTestId('home-carousel-slide-' + poster.id)).toBeVisible()
  expect(reads).toBe(4)
})
