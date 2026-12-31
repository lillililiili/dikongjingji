import { expect, test } from '@playwright/test'
import { openLocalRelease, selectOpenCity } from './support/public-home'
import { apiLogin, BUYER } from './support/trade-fixtures'
import { testApi, testDatabase, testMobile } from './support/test-stack'

test.use({ serviceWorkers: 'block', trace: 'off', video: 'off' })
test.skip(process.env.E2E_PUBLIC_BUILD !== '1' || process.env.E2E_OPS_CONTENT_TEST !== '1'
  || !process.env.DEV_OPERATOR_PASSWORD, '需要已开通需求与专业服务的公开 H5、独立测试库和本机运营账号')

test('专业服务五个标签区分当地未上架和加载失败，切换到有服务的城市可进目录和发布需求', async ({ page, request }, testInfo) => {
  test.setTimeout(120_000)
  expect(testDatabase).toMatch(/^inspection_e2e_home_[a-z0-9_]+$/)
  for (const url of [testApi, testMobile]) {
    expect(new URL(url).hostname).toMatch(/^(127\.0\.0\.1|localhost|\[::1\])$/)
  }
  const login = await request.post(testApi + '/api/v1/auth/login', {
    data: { loginName: 'dev-operator', password: process.env.DEV_OPERATOR_PASSWORD },
  })
  expect(login.status()).toBe(200)
  const headers = { Authorization: 'Bearer ' + (await login.json()).accessToken }
  const cityName = '淄博市'
  const cityCode = '370300'
  const cities = testApi + '/api/v1/ops/cities'
  const lookup = await request.get(cities, { headers, params: { keyword: cityName, page: 1, size: 10 } })
  expect(lookup.status()).toBe(200)
  const city = (await lookup.json()).items.find((row: { cityCode: string }) => row.cityCode === cityCode)
  expect(city).toBeDefined()
  const changeCity = (serviceStatus: string, version: number) => request.put(cities + '/' + cityCode + '/service-status', {
    headers, data: { serviceStatus, version, note: '独立库专业服务频道验收' },
  })
  const tabs = [
    { id: 'maintenance', type: 'MAINTENANCE', label: '设备维护' },
    { id: 'support', type: 'TECH_SUPPORT', label: '技术支持' },
    { id: 'survey', type: 'SURVEY', label: '测绘' },
    { id: 'aerial', type: 'AERIAL', label: '航拍' },
  ]
  const forwarded: string[] = []
  let openVersion: number | undefined
  try {
    if (city.serviceStatus !== 'OPEN') {
      const opened = await changeCity('OPEN', city.version)
      expect(opened.status()).toBe(200)
      openVersion = (await opened.json()).version
    }
    await openLocalRelease(page, forwarded)
    await selectOpenCity(page, cityName)
    await expect(page.getByTestId('home-product-feed')).toBeVisible()
    const channel = page.getByTestId('service-channel')
    const temporaryFailure = { status: 503, contentType: 'application/json', body: '{}' }
    await page.route(url => url.pathname === '/api/v1/inspection/portal'
      && !url.searchParams.has('homeFeatured'), route => route.fulfill(temporaryFailure), { times: 1 })
    await page.getByTestId('home-channel-service').click()
    await expect(channel.getByTestId('portal-retry')).toBeVisible()
    await expect(channel.getByText(cityName + '暂未上架巡检服务', { exact: true })).toBeHidden()
    await channel.getByTestId('portal-retry').click()
    await expect(channel.getByText(cityName + '暂未上架巡检服务', { exact: true })).toBeVisible()

    for (const tab of tabs) {
      await page.route(url => url.pathname === '/api/v1/pro-services' && url.searchParams.get('type') === tab.type,
        route => route.fulfill(temporaryFailure), { times: 1 })
      await page.getByTestId('service-type-' + tab.id).click()
      const empty = channel.getByText(cityName + '暂未上架' + tab.label + '服务', { exact: true })
      await expect(channel.getByTestId('service-entry-error')).toBeVisible()
      await expect(empty).toBeHidden()
      await channel.getByTestId('service-entry-retry').click()
      await expect(empty).toBeVisible()
      await expect(channel.getByTestId('service-entry-error')).toBeHidden()
      await expect(channel).not.toContainText('服务商开通后报价')
      expect(forwarded.some(line => line.startsWith('200 ') && line.includes('cityCode=' + cityCode)
        && line.includes('type=' + tab.type))).toBe(true)
    }
    await expect(channel.getByTestId('service-entry-all')).toHaveCount(0)
    await expect(channel.getByTestId('service-entry-publish')).toHaveText('发布航拍需求')
    // An existing link may still target the catalog of a city with no listings.
    await page.goto(new URL('/#/pages/proservice/catalog?type=AERIAL&cityCode=' + cityCode, page.url()).href)
    await expect(page.getByTestId('pro-catalog')).toBeVisible()
    await expect(page.getByTestId('pro-catalog')).toContainText(cityName + '暂未上架航拍服务')
    await page.goBack()
    await expect(channel).toBeVisible()
    await page.getByTestId('home-city').click()
    await selectOpenCity(page, '东营市')
    for (const tab of tabs) {
      await page.getByTestId('service-type-' + tab.id).click()
      await expect(channel.getByTestId('service-entry-list').locator('.pro-card__title').first()).toBeVisible()
      await expect(channel).not.toContainText(cityName + '暂未上架')
      expect(forwarded.some(line => line.startsWith('200 ') && line.includes('cityCode=370500')
        && line.includes('type=' + tab.type))).toBe(true)
    }
    await page.getByTestId('service-type-inspection').click()
    await expect(channel.getByTestId('portal-category-more')).toBeVisible()
    await expect(channel.getByTestId('portal-hero')).toHaveCount(0)
    await page.getByTestId('home-channel-recommend').click()
    await page.getByTestId('home-channel-service').click()
    await expect(channel.getByTestId('portal-category-more')).toBeVisible()
    await expect(channel.getByTestId('portal-hero')).toHaveCount(0)
    await page.getByTestId('service-type-maintenance').click()
    const buyer = await apiLogin(request, BUYER)
    if (!buyer) throw new Error('独立库客户登录失败')
    await page.evaluate(token => localStorage.setItem('inspection.accessToken', token), buyer.token)
    await channel.getByTestId('service-entry-publish').click()
    await expect(page).toHaveURL(/demand\/publish\?type=MAINTENANCE/)
    await expect(page.getByTestId('demand-type-value')).toHaveText('设备维护')
  } finally {
    if (openVersion !== undefined) expect((await changeCity(city.serviceStatus, openVersion)).status()).toBe(200)
    await page.goto('about:blank')
    await page.context().unrouteAll({ behavior: 'wait' })
    await testInfo.attach('专业服务本机接口', { contentType: 'application/json', body: JSON.stringify({ testDatabase, forwarded }) })
  }
})
