import { expect, test } from '@playwright/test'

import { testApi } from './support/test-stack'

const city = '370500'
const product = 'c2000000-0000-4000-8000-000000000202'
const video = 'f3200000-0000-4000-8000-000000000003'
const original = 'f3000000-0000-4000-8000-000000000004'
const content = testApi + '/api/v1/content'

test('行业聚焦不重复，分类只向服务端请求一页，加载失败可重试并返回全部', async ({ page, request }) => {
  const response = await request.get(content + '/feed', { params: {
    cityCode: city, channel: 'KNOWLEDGE', spotlight: 'PREVIEW', size: 20,
  } })
  expect(response.ok()).toBe(true)
  const { items, total } = await response.json()
  expect(total).toBeLessThanOrEqual(6)
  expect(new Set(items.map((item: { articleId: string }) => item.articleId)).size).toBe(total)
  for (const row of items) {
    expect(row.kind).not.toBe('VIDEO')
    expect(row.sponsored).toBe(false)
    expect([null, city]).toContain(row.cityCode)
  }
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-news-headline')).toBeVisible()
  expect(await page.getByTestId('home-news-brief').count()).toBeLessThanOrEqual(5)
  await page.getByTestId('home-news-more').click()
  await expect(page.getByTestId('discover-channel-knowledge')).toHaveText('资讯')
  const filters = page.locator('[data-testid^="news-category-"]')
  await expect(filters).toHaveText(['全部', '行业', '新品', '政策', '测评', '技术'])
  let attempts = 0
  await page.route(url => url.pathname === '/api/v1/content/feed' && url.searchParams.get('newsCategory') === 'POLICY', async route => {
    const params = new URL(route.request().url()).searchParams
    expect(params.get('page')).toBe('1')
    expect(params.get('leadArticleId')).toBeNull()
    attempts++
    if (attempts === 1) return route.fulfill({ status: 503, json: {} })
    return route.fulfill({ json: { items: [], total: 0, hasMore: false } })
  })
  await page.getByTestId('news-category-POLICY').click()
  await page.getByTestId('discover-retry').click()
  await expect(page.getByTestId('discover-empty')).toContainText('暂时没有这类资讯')
  expect(attempts).toBe(2)
  await page.getByText('查看全部资讯').click()
  await expect(page.getByTestId('discover-article-' + original)).toBeVisible()
})

test('旧图文链接进入设备，关联作品可单独重试，返回仍在原商品和文章', async ({ page }) => {
  await page.goto('/#/pages/content/article?articleId=' + original + '&cityCode=' + city)
  await expect(page.getByTestId('content-article-title')).toBeVisible()
  await page.route(url => url.pathname === '/api/v1/content/related' && url.searchParams.get('includeVideos') === 'true',
    route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.getByTestId('content-ref-' + product).click()
  await page.getByTestId('related-retry').click()
  await page.getByTestId('content-related-' + video).click()
  await expect(page.getByTestId('content-video-title')).toBeVisible()
  await expect(page.getByTestId('content-video-refs').getByTestId('content-ref-' + product)).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('content-related-' + video)).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('content-article-title')).toBeVisible()
})
