import { expect, test } from '@playwright/test'
import { openLocalRelease, selectOpenCity } from './support/public-home'

test.use({ serviceWorkers: 'block' })
test.skip(process.env.E2E_PUBLIC_BUILD !== '1' || process.env.E2E_HOME_RECOMMEND_RELEASE !== '1',
  '需要开放内容及业务频道的公开 H5 和独立本机 API')

test('公开首页展示全国知识，资讯单独重试时不重复获取商城、活动和场馆', async ({ page }) => {
  let catalogReads = 0
  let newsAvailable = false
  const national = {
    articleId: '2bbbd779-7daa-4199-8587-000000000001', kind: 'KNOWLEDGE', title: '全国机器人入门',
    author: { kind: 'PLATFORM', name: '平台编辑部', organizationId: null }, cityCode: null, sample: false,
    sponsored: false, video: null, coverImage: null, publishedAt: '2026-01-01T00:00:00Z',
  }
  await page.route('**/api/v1/home/recommend?**', route => {
    catalogReads++
    return route.fulfill({ json: { today: null, activities: [], products: [], venues: [] } })
  })
  await page.route('**/api/v1/content/feed?**', route => newsAvailable
    ? route.fulfill({ json: { items: [{ ...national, articleId: 'sample', sample: true, title: '开发资料' }, national],
      topics: [], total: 2, hasMore: false } })
    : route.fulfill({ status: 503, json: {} }))

  await openLocalRelease(page, [])
  await selectOpenCity(page, '东营市')
  await expect(page.getByText('资讯加载失败', { exact: true })).toBeVisible()
  await expect.poll(() => catalogReads).toBeGreaterThan(0)
  const readsBeforeRetry = catalogReads
  newsAvailable = true
  await page.getByText('重新加载资讯', { exact: true }).click()
  const section = page.getByTestId('home-city-news')
  await expect(section).toContainText('平台知识')
  await expect(section).toContainText('全国 · 平台编辑部')
  await expect(section).toContainText(national.title)
  await expect(section).not.toContainText('开发资料')
  for (const name of ['home-products', 'home-activities', 'home-venues', 'home-today']) {
    await expect(page.getByTestId(name)).toHaveCount(0)
  }
  expect(catalogReads).toBe(readsBeforeRetry)
})
