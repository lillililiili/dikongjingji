import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { psql } from './support/trade-fixtures'
import { testAdmin, testApi, testDatabase, testMobile } from './support/test-stack'

test.use({ trace: 'off', screenshot: 'off', video: 'off', serviceWorkers: 'block' })
test.skip(process.env.E2E_PUBLIC_BUILD !== '1' || process.env.E2E_OPS_CONTENT_TEST !== '1'
  || !process.env.DEV_OPERATOR_PASSWORD, '需要正式发布版 H5 和独立的本机巡检测试栈')

// A release artifact may have its HTTPS API origin baked in. Serve its unmodified JS under that
// origin inside this browser context, forwarding every request to loopback before it leaves Chrome.
async function openLocalRelease(page: Page, forwarded: string[]) {
  const origin = new URL(process.env.E2E_PUBLIC_ARTIFACT_ORIGIN || testMobile).origin
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin && url.origin !== testApi && url.origin !== testMobile) {
      await route.abort('blockedbyclient')
      return
    }
    const api = url.pathname.startsWith('/api/')
    const target = new URL(api ? testApi : testMobile)
    target.pathname = url.pathname
    target.search = url.search
    const response = await route.fetch({ url: target.href, maxRedirects: 0,
      headers: { ...route.request().headers(), host: target.host, origin: target.origin },
    })
    if (url.pathname === '/api/v1/inspection/portal') forwarded.push(response.status() + ' ' + target.href)
    await route.fulfill({ response })
  })
  await page.goto(origin + '/#/pages/onboarding/index')
  await page.getByTestId('onboarding-agree').click()
  await page.getByTestId('onboarding-manual-city').click()
}

async function selectOpenCity(page: Page, name: string) {
  const sheet = page.locator('.city-sheet__open')
  await sheet.locator('.city-sheet__city').filter({ hasText: name }).click()
  await expect(page.getByTestId('home-city')).toContainText(name.replace(/市$/, ''))
}

async function changeListing(page: Page, id: string, publish: boolean) {
  const button = publish ? '上架' : '下架'
  await page.getByRole('button', { name: button, exact: true }).click()
  const confirmed = page.waitForResponse(r => r.request().method() === 'POST'
    && new URL(r.url()).pathname.endsWith('/inspection/services/' + id + (publish ? '/publish' : '/offline')))
  await page.locator('.el-message-box').getByRole('button', { name: button, exact: true }).click()
  const response = await confirmed
  expect(response.status(), await response.text()).toBe(200)
  await expect(page.locator('.status')).toHaveText(publish ? '已上架' : '未上架')
}

test('公开首页在新开城市展示后台刚上架的首项巡检服务，下架后恢复巡检空状态', async ({ page, browser, request }, testInfo) => {
  test.setTimeout(120_000)
  expect(testDatabase).toMatch(/^inspection_e2e_home_[a-z0-9_]+$/)
  for (const origin of [testApi, testAdmin, testMobile]) {
    expect(new URL(origin).hostname).toMatch(/^(127\.0\.0\.1|localhost|\[::1\])$/)
  }
  const city = '370300'
  const cityName = '淄博市'
  const otherCity = '东营市'
  const ops = testApi + '/api/v1/ops'
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto(testAdmin + '/inspection-services')
  await page.locator('input[autocomplete=username]').fill('dev-operator')
  await page.locator('input[autocomplete=current-password]').fill(process.env.DEV_OPERATOR_PASSWORD!)
  const login = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login'))
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  const signedIn = await login
  expect(signedIn.status()).toBe(200)
  const headers = { Authorization: 'Bearer ' + (await signedIn.json()).accessToken }

  const cities = await request.get(ops + '/cities', { headers, params: { keyword: cityName, page: 1, size: 10 } })
  expect(cities.status()).toBe(200)
  const originalCity = (await cities.json()).items.find((row: { cityCode: string }) => row.cityCode === city)
  expect(originalCity).toBeDefined()
  const changeCity = (serviceStatus: string, version: number) => request.put(ops + '/cities/' + city + '/service-status', {
    headers, data: { serviceStatus, version, note: '独立库首页冷启动验收' },
  })
  const sample = await request.get(ops + '/inspection/services/33333333-3333-3333-3333-333333333333', { headers })
  expect(sample.status()).toBe(200)
  const sampleData = await sample.json()
  const { categoryCode, providerId } = sampleData
  const coverUrl = new URL(sampleData.coverUrl, process.env.E2E_PUBLIC_ARTIFACT_ORIGIN || 'https://media.example.test').href
  const items = [{ title: '设备巡检' }]
  async function createDraft() {
    const title = '本市巡检验收' + randomUUID().slice(0, 8)
    const draft = await request.post(ops + '/inspection/services', { headers, data: {
      title, summary: '仅覆盖新开城市', categoryCode, providerId, cityCodes: [city], coverUrl,
      priceMode: 'PROJECT_QUOTE', availability: 'RESERVABLE', primaryAction: 'RESERVE',
      includesReport: true, serviceMethods: ['UAV'], bookingItems: items, processSteps: items, deliverables: items,
    } })
    expect(draft.status(), await draft.text()).toBe(201)
    const { serviceId, status } = await draft.json()
    expect(status).toBe('DISABLED')
    expect(serviceId).toMatch(/^[0-9a-f-]{36}$/)
    expect(psql("SELECT status FROM inspection_service WHERE id='" + serviceId + "'")).toBe('DISABLED')
    return { serviceId: String(serviceId), title }
  }
  const first = await createDraft()
  const second = await createDraft()
  const { serviceId, title } = first
  const app = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
  const forwarded: string[] = []
  let openVersion: number | undefined
  try {
    if (originalCity.serviceStatus !== 'OPEN') {
      const opened = await changeCity('OPEN', originalCity.version)
      expect(opened.status()).toBe(200)
      openVersion = (await opened.json()).version
    }
    await openLocalRelease(app, forwarded)
    await selectOpenCity(app, cityName)
    const empty = app.getByTestId('home-inspection-empty')
    const card = app.getByTestId('home-featured-' + serviceId)
    await expect(empty.getByText(cityName + '暂未上架巡检服务', { exact: true })).toBeVisible()
    await expect(app.getByTestId('home-channel-mall')).toBeVisible()
    await expect(app.getByTestId('home-scan')).toHaveCount(0)
    await expect(card).toHaveCount(0)

    await page.goto(testAdmin + '/inspection-services/' + serviceId)
    await changeListing(page, serviceId, true)
    await app.reload()
    await expect(app.getByTestId('home-featured-inspections')).toContainText('精选服务')
    await expect(card).toContainText(title)
    await expect(empty).toHaveCount(0)
    await card.click()
    await expect(app).toHaveURL(url => {
      const detail = new URL(url.hash.slice(1), url.origin)
      return detail.pathname === '/pages/service/inspection/detail'
        && detail.searchParams.get('serviceId') === serviceId && detail.searchParams.get('cityCode') === city
    })
    await expect(app.getByTestId('inspection-detail')).toContainText(title)
    await app.reload()
    await expect(app.getByTestId('inspection-detail')).toContainText(title)
    await app.goBack()
    await expect(card).toBeVisible()
    await app.getByTestId('home-city').click()
    await selectOpenCity(app, otherCity)
    await expect(app.getByTestId('home-featured-inspections')).toBeVisible()
    await expect(card).toHaveCount(0)
    await app.getByTestId('home-city').click()
    await selectOpenCity(app, cityName)
    await expect(card).toContainText(title)
    await page.goto(testAdmin + '/inspection-services/' + second.serviceId)
    await changeListing(page, second.serviceId, true)
    const names = app.locator('.platform-home__featured-title')
    await app.reload()
    await expect(names).toHaveText([second.title, first.title])

    await page.goto(testAdmin + '/inspection-services/' + first.serviceId)
    await changeListing(page, first.serviceId, false)
    await app.reload()
    await expect(names).toHaveText([second.title])
    await changeListing(page, first.serviceId, true)
    await app.reload()
    await expect(names).toHaveText([first.title, second.title])
    await changeListing(page, serviceId, false)
    await page.goto(testAdmin + '/inspection-services/' + second.serviceId)
    await changeListing(page, second.serviceId, false)
    await app.reload()
    await expect(empty.getByText(cityName + '暂未上架巡检服务', { exact: true })).toBeVisible()
    await expect(card).toHaveCount(0)
    expect(psql("SELECT status FROM inspection_service WHERE id='" + serviceId + "'")).toBe('DISABLED')
    expect(forwarded.some(row => row.startsWith('200 ') && row.includes('cityCode=' + city)
      && row.includes('homeFeatured=true'))).toBe(true)
  } finally {
    await testInfo.attach('本机首页接口与独立数据库', { contentType: 'application/json',
      body: JSON.stringify({ testDatabase, first, second, forwarded }, null, 2) })
    await app.goto('about:blank')
    await app.context().unrouteAll({ behavior: 'wait' })
    await app.close()
    for (const item of [first, second]) {
      const itemUrl = ops + '/inspection/services/' + item.serviceId
      const current = await request.get(itemUrl, { headers })
      expect(current.status()).toBe(200)
      const listing = await current.json()
      if (listing.status === 'ACTIVE') {
        expect((await request.post(itemUrl + '/offline', { headers, data: { version: listing.version } })).status()).toBe(200)
      }
    }
    if (openVersion !== undefined) expect((await changeCity(originalCity.serviceStatus, openVersion)).status()).toBe(200)
  }
})
