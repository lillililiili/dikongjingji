import { expect, test, type Page, type Response } from '@playwright/test'

function apiResponse(
  path: string,
  params: Record<string, string> = {},
): (response: Response) => boolean {
  return (response) => {
    const url = new URL(response.url())

    return (
      url.pathname === path &&
      Object.entries(params).every(
        ([key, value]) => url.searchParams.get(key) === value,
      )
    )
  }
}

async function enterPortal(page: Page): Promise<void> {
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-page')).toBeVisible()

  const nativeServiceTab = page
    .locator('uni-tabbar .uni-tabbar__item')
    .nth(1)
  await nativeServiceTab.click()
  await expect(page.getByTestId('service-page')).toBeVisible()

  const portalResponse = page.waitForResponse(
    apiResponse('/api/v1/inspection/portal', {
      cityCode: '370500',
    }),
  )
  await page.getByTestId('inspection-entry').click()
  await portalResponse
  await expect(page.getByTestId('inspection-portal')).toBeVisible()
}

async function openAllServices(page: Page): Promise<Response> {
  const servicesResponse = page.waitForResponse(
    apiResponse('/api/v1/inspection/services', {
      cityCode: '370500',
      sort: 'COMPREHENSIVE',
      page: '1',
    }),
  )
  await page.getByTestId('portal-view-all').click()
  const response = await servicesResponse
  await expect(page.getByTestId('inspection-catalog')).toBeVisible()
  return response
}

test.describe('巡检服务真实入口', () => {
  test('E2E-001/003/006 服务 Tab → 场景 → 目录 → 返回', async ({
    page,
  }) => {
    await enterPortal(page)

    const servicesResponse = page.waitForResponse(
      apiResponse('/api/v1/inspection/services', {
        cityCode: '370500',
        categoryCode: 'POWER',
      }),
    )
    await page.getByTestId('portal-category-power').click()
    expect((await servicesResponse).status()).toBe(200)

    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
    await expect(
      page.locator('[data-testid^="catalog-service-"]'),
    ).toHaveCount(1)

    await page.getByTestId('catalog-back').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
  })

  test('E2E-002/009 搜索只提交最后关键词并可清空', async ({ page }) => {
    await enterPortal(page)

    const input = page
      .getByTestId('portal-search-input')
      .locator('input')
    await input.fill(' 电力 ')

    const searchResponse = page.waitForResponse(
      apiResponse('/api/v1/inspection/services', {
        cityCode: '370500',
        keyword: '电力',
        page: '1',
      }),
    )
    await input.press('Enter')
    expect((await searchResponse).status()).toBe(200)

    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
    await expect(
      page.getByTestId('catalog-search-input').locator('input'),
    ).toHaveValue('电力')

    const clearResponse = page.waitForResponse(
      apiResponse('/api/v1/inspection/services', {
        cityCode: '370500',
        sort: 'COMPREHENSIVE',
        page: '1',
      }),
    )
    await page.getByTestId('catalog-search-clear').click()
    expect((await clearResponse).status()).toBe(200)
  })

  test('E2E-004/005 更多打开筛选，查看全部进入全部分类', async ({
    page,
  }) => {
    await enterPortal(page)

    await page.getByTestId('portal-category-more').click()
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
    await expect(page.getByTestId('catalog-filter-close')).toBeVisible()
    await page.getByTestId('catalog-filter-close').click()

    await page.getByTestId('catalog-back').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    expect((await openAllServices(page)).status()).toBe(200)
    await expect(
      page.locator('[data-testid^="catalog-service-"]'),
    ).toHaveCount(5)
  })

  test('E2E-011/013/016 排序、组合筛选、分页去重', async ({ page }) => {
    await enterPortal(page)
    await openAllServices(page)

    const pageTwoResponse = page.waitForResponse(
      apiResponse('/api/v1/inspection/services', {
        cityCode: '370500',
        page: '2',
      }),
    )
    await page.getByTestId('catalog-load-more').dispatchEvent('click')
    expect((await pageTwoResponse).status()).toBe(200)

    const serviceIds = await page
      .locator('[data-testid^="catalog-service-"]')
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('data-testid')),
      )
    expect(serviceIds).toHaveLength(8)
    expect(new Set(serviceIds).size).toBe(8)

    for (const sort of ['PRICE_ASC', 'PRICE_DESC']) {
      const sortResponse = page.waitForResponse(
        apiResponse('/api/v1/inspection/services', {
          cityCode: '370500',
          sort,
          page: '1',
        }),
      )
      await page.getByTestId('catalog-sort-price').click()
      expect((await sortResponse).status()).toBe(200)
    }

    await page.getByTestId('catalog-filter-open').click()
    await page.getByTestId('catalog-filter-method-custom').click()
    await page.getByTestId('catalog-filter-availability-available').click()
    await page.getByTestId('catalog-filter-price-project_quote').click()
    await page.getByTestId('catalog-filter-report').click()

    const filterResponse = page.waitForResponse(
      apiResponse('/api/v1/inspection/services', {
        cityCode: '370500',
        serviceMethods: 'CUSTOM',
        availability: 'AVAILABLE',
        priceModes: 'PROJECT_QUOTE',
        includesReport: 'true',
        page: '1',
      }),
    )
    await page.getByTestId('catalog-filter-apply').click()
    expect((await filterResponse).status()).toBe(200)
    await expect(page.getByTestId('catalog-empty-action')).toBeVisible()
  })

  test('E2E-008/014 切换未开通城市后同步城市并显示可恢复状态', async ({
    page,
  }) => {
    await enterPortal(page)
    await openAllServices(page)

    await page.getByTestId('catalog-city-select').click()
    const closedCityResponse = page.waitForResponse(
      apiResponse('/api/v1/inspection/services', {
        cityCode: '370100',
      }),
    )
    await page
      .locator('.uni-actionsheet__menu .uni-actionsheet__cell')
      .nth(1)
      .click()
    expect((await closedCityResponse).status()).toBe(404)

    await expect(page.getByTestId('catalog-city-select')).toContainText(
      '济南',
    )
    await expect(page.getByTestId('catalog-retry')).toBeVisible()
  })

  test('E2E-012/015/020 断网失败、恢复重试与定位拒绝降级', async ({
    page,
  }) => {
    await enterPortal(page)
    let servicesOffline = true
    await page.route('**/api/v1/inspection/services?**', async (route) => {
      if (servicesOffline) {
        await route.abort('internetdisconnected')
        return
      }
      await route.continue()
    })
    await page.getByTestId('portal-category-power').click()
    await expect(page.getByTestId('catalog-retry')).toBeVisible()

    servicesOffline = false
    const recoveryResponse = page.waitForResponse(
      apiResponse('/api/v1/inspection/services', {
        cityCode: '370500',
        categoryCode: 'POWER',
      }),
    )
    await page.getByTestId('catalog-retry').click()
    expect((await recoveryResponse).status()).toBe(200)
    await expect(
      page.locator('[data-testid^="catalog-service-"]'),
    ).toHaveCount(1)

    await page.context().grantPermissions([], {
      origin: 'http://127.0.0.1:5182',
    })
    const fallbackResponse = page.waitForResponse(
      apiResponse('/api/v1/inspection/services', {
        cityCode: '370500',
        categoryCode: 'POWER',
        sort: 'COMPREHENSIVE',
      }),
    )
    await page.getByTestId('catalog-sort-distance').click()
    expect((await fallbackResponse).status()).toBe(200)
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
  })

  test('E2E-007 深链进入目录后返回 M01', async ({ page }) => {
    await page.goto(
      '/#/pages/service/inspection/catalog?cityCode=370500&categoryCode=POWER',
    )
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
    await page.getByTestId('catalog-back').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
  })

  test('E2E-015 首次 Portal 请求失败后可重试', async ({ page }) => {
    let portalOffline = true
    await page.route('**/api/v1/inspection/portal?**', async (route) => {
      if (portalOffline) {
        await route.abort('internetdisconnected')
        return
      }
      await route.continue()
    })

    await page.goto('/#/pages/home/index')
    await page.locator('uni-tabbar .uni-tabbar__item').nth(1).click()
    await page.getByTestId('inspection-entry').click()
    await expect(page.getByTestId('portal-retry')).toBeVisible()

    portalOffline = false
    const recoveryResponse = page.waitForResponse(
      apiResponse('/api/v1/inspection/portal', {
        cityCode: '370500',
      }),
    )
    await page.getByTestId('portal-retry').click()
    expect((await recoveryResponse).status()).toBe(200)
    await expect(page.getByTestId('portal-category-power')).toBeVisible()
  })

  test('E2E-017/018 热门为空时隐藏且 Banner 图片失败可降级', async ({
    page,
  }) => {
    await page.route('**/api/v1/inspection/portal?**', async (route) => {
      const response = await route.fetch()
      const payload = await response.json()
      payload.hotServices = []
      payload.hero.image = {
        url: 'https://127.0.0.1:9/missing-inspection-hero.png',
      }
      await route.fulfill({ response, json: payload })
    })

    await enterPortal(page)
    await expect(page.getByTestId('portal-view-all')).toHaveCount(0)
    await expect(page.getByTestId('portal-hero')).toBeVisible()
    await expect(page.getByTestId('portal-hero-image')).toHaveCount(0)
  })

  test('E2E-019 超范围动作有明确提示且不产生死链', async ({
    page,
  }) => {
    await enterPortal(page)
    const portalUrl = page.url()
    await page.getByTestId('portal-request-action').click()
    await expect(page.locator('.uni-sample-toast')).toContainText(
      '下一阶段接入',
    )
    expect(page.url()).toBe(portalUrl)

    await openAllServices(page)
    const catalogUrl = page.url()
    await page
      .locator('[data-testid^="catalog-service-"]')
      .first()
      .click()
    await expect(page.locator('.uni-sample-toast')).toContainText(
      '下一阶段接入',
    )
    expect(page.url()).toBe(catalogUrl)
  })
})
