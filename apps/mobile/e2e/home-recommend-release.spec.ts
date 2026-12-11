import { expect, test } from '@playwright/test'
import { openLocalRelease, selectOpenCity } from './support/public-home'

test.use({ serviceWorkers: 'block' })
test.skip(process.env.E2E_PUBLIC_BUILD !== '1' || process.env.E2E_HOME_RECOMMEND_RELEASE !== '1',
  '需要启用商城、城市选择和引导页的公开 H5 和独立本机 API')

test('公开商城首页读取当前城市的商品，不加载旧活动、场馆和资讯聚合', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => requests.push(new URL(request.url()).pathname))
  await openLocalRelease(page, [])
  await selectOpenCity(page, '东营市')
  await expect(page.locator('[data-testid^="home-feed-product-"]').first()).toBeVisible()
  await expect(page.getByTestId('home-city-news')).toHaveCount(0)
  expect(requests).toContain('/api/v1/mall/products')
  expect(requests).not.toContain('/api/v1/content/feed')
  expect(requests).not.toContain('/api/v1/home/recommend')

  const preview = page.locator('[data-testid^="home-local-product-"]')
  await expect(preview).toHaveCount(4)
  await page.getByTestId('home-local-more').click()
  await expect(page.getByTestId('mall-local-title')).toHaveText('东营本地好物')
  await expect(page.locator('.mall-card').first()).toBeVisible()
  await page.getByTestId('mall-catalog-back').click()
  await expect(preview).toHaveCount(4)

  await page.getByTestId('home-search-input').click()
  await expect(page.getByTestId('search-scope-product')).toHaveAttribute('aria-selected', 'true')
  await page.getByTestId('search-pre-input').locator('input').fill('机器人')
  await page.getByTestId('search-pre-submit').click()
  await expect(page.getByTestId('mall-catalog-search').locator('input')).toHaveValue('机器人')
  await expect(page.locator('.mall-card').first()).toContainText('机器人')
})

test('推荐商品失败后可单独重试，本地好物仍可浏览', async ({ page }) => {
  let failFeed = true
  let localReads = 0
  await page.route('**/api/v1/mall/products?**', async route => {
    const shelf = new URL(route.request().url()).searchParams.get('shelf')
    if (shelf === 'LOCAL') localReads++
    if (shelf === 'CITY' && failFeed) {
      await route.fulfill({ status: 503, json: {} })
      return
    }
    await route.fallback()
  })
  await openLocalRelease(page, [])
  await selectOpenCity(page, '东营市')
  await expect(page.locator('[data-testid^="home-local-product-"]').first()).toBeVisible()
  await expect(page.getByTestId('home-feed-retry')).toBeVisible()
  const readsBeforeRetry = localReads
  failFeed = false
  await page.getByTestId('home-feed-retry').click()
  await expect(page.locator('[data-testid^="home-feed-product-"]').first()).toBeVisible()
  expect(localReads).toBe(readsBeforeRetry)
})
