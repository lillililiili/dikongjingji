import { expect, test, type Page } from '@playwright/test'

import { markCityOpen } from './support/city-fixtures'
import { testApi } from './support/test-stack'

const city = '370500'
const pageSize = 5
type Service = { serviceId: string; name: string; providerName: string | null }

async function catalog(page: Page, pageNumber: number, cityCode = city): Promise<{ items: Service[]; hasMore: boolean }> {
  const response = await page.request.get(testApi + '/api/v1/inspection/services', {
    params: { cityCode, sort: 'COMPREHENSIVE', page: pageNumber, size: pageSize },
  })
  expect(response.ok()).toBe(true)
  return response.json()
}

async function enterInspection(page: Page) {
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-city')).toContainText('东营')
  await page.getByTestId('home-channel-service').click()
  return page.getByTestId('portal-service-list')
}

test.describe('专业服务频道的巡检目录', () => {
  test('打开服务详情并返回，保留本城的服务和服务商', async ({ page }) => {
    const { items } = await catalog(page, 1)
    const service = items[0]
    const list = await enterInspection(page)
    const card = list.getByTestId('catalog-service-' + service.serviceId)
    await expect(card).toContainText(service.name)
    if (service.providerName) await expect(card.getByTestId('inspection-service-provider')).toHaveText(service.providerName)
    await expect(page.getByTestId('inspection-portal').getByText('热门巡检服务', { exact: true })).toHaveCount(0)
    await expect(page.getByTestId('inspection-portal').getByText('服务流程', { exact: true })).toHaveCount(0)
    await card.click()
    await expect(page.getByTestId('inspection-detail')).toBeVisible()
    await expect(page).toHaveURL(new RegExp('/detail\\?serviceId=' + service.serviceId + '&cityCode=' + city + '$'))
    await page.getByTestId('inspection-detail-back').click()
    await expect(card).toBeVisible()
  })

  test('滚到页底追加目录下一页，返回巡检时保留已加载服务', async ({ page }) => {
    const first = await catalog(page, 1)
    expect(first.hasMore).toBe(true)
    const second = await catalog(page, 2)
    const requestedPages: string[] = []
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.pathname === '/api/v1/inspection/services') requestedPages.push(url.searchParams.get('page')!)
    })
    const list = await enterInspection(page)
    await expect(list.locator('.inspection-card__title')).toHaveText(first.items.map(item => item.name))
    await page.mouse.move(160, 530)
    await page.mouse.wheel(0, 2000)
    const expected = [...first.items, ...second.items].map(item => item.name)
    await expect(list.locator('.inspection-card__title')).toHaveText(expected)
    await page.getByTestId('service-type-maintenance').click()
    await page.getByTestId('service-type-inspection').click()
    await expect(list.locator('.inspection-card__title')).toHaveText(expected)
    expect(requestedPages).toEqual(['1', '2'])
    if (!second.hasMore) await expect(list).toContainText('没有更多服务了')
  })

  test('切城清除旧页，首屏和续页出错后可重试', async ({ page }) => {
    const jinan = '370100'
    await markCityOpen(page, jinan)
    const first = await catalog(page, 1, jinan)
    const second = await catalog(page, 2, jinan)
    expect(first.hasMore).toBe(true)
    const failOnce = new Set(['1', '2'])
    await page.route('**/api/v1/inspection/services?**', async route => {
      const params = new URL(route.request().url()).searchParams
      if (params.get('cityCode') === jinan && failOnce.delete(params.get('page')!)) {
        await route.fulfill({ status: 503, json: {} })
      } else {
        await route.continue()
      }
    })
    const list = await enterInspection(page)
    await expect(list.locator('.inspection-card')).toHaveCount(pageSize)
    await page.getByTestId('home-city').click()
    await page.locator('.city-sheet__city', { hasText: '济南市' }).first().click()
    await expect(list).toContainText('巡检服务加载失败')
    await expect(list.locator('.inspection-card')).toHaveCount(0)
    await list.getByText('重新加载', { exact: true }).click()
    await expect(list.locator('.inspection-card__title')).toHaveText(first.items.map(item => item.name))
    await page.mouse.move(160, 530)
    await page.mouse.wheel(0, 2000)
    await expect(list.getByTestId('portal-more-retry')).toBeVisible()
    await expect(list.locator('.inspection-card')).toHaveCount(first.items.length)
    await list.getByTestId('portal-more-retry').click()
    await expect(list.locator('.inspection-card__title')).toHaveText([...first.items, ...second.items].map(item => item.name))
  })
})
