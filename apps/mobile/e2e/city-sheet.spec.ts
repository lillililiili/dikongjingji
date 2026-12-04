import { expect, test, type Page } from '@playwright/test'
import { markCityOpen } from './support/city-fixtures'
import { testApi, testMobile } from './support/test-stack'

// S3-1：城市面板照原型 CitySheet 分“已开通城市 / 筹备中”两组，开通状态来自平台城市目录（openapi-platform-city.yaml 1.1.0，
// 运营端维护）。依赖开发种子 R__dev_platform_city_service_status.sql：已开通东营；筹备中济南、青岛、潍坊；其余未开通。
// 后端要换成带 S3-1 的 jar 并重启（种子随启动执行），否则目录里没有这两组。

const yantai = { name: '烟台市', code: '370600', province: '山东省', longitude: 121.4479, latitude: 37.4638 }
const dalian = { name: '大连市', code: '210200', province: '辽宁省', longitude: 121.6147, latitude: 38.9140 }
const jinan = { name: '济南市', code: '370100', province: '山东省', longitude: 117.1201, latitude: 36.6512 }

async function grantDeviceLocation(page: Page, city: typeof yantai) {
  await page.context().grantPermissions(['geolocation'], { origin: testMobile })
  await page.context().setGeolocation({ longitude: city.longitude, latitude: city.latitude })
  const reads: Array<{ method: string; longitude: string | null; latitude: string | null }> = []
  let available = true
  await page.route('**/api/v1/platform/map/regeo?**', route => {
    const query = new URL(route.request().url()).searchParams
    reads.push({ method: route.request().method(), longitude: query.get('longitude'), latitude: query.get('latitude') })
    return available ? route.fulfill({ json: {
      formattedAddress: city.name, cityCode: city.code, province: city.province,
      city: city.name, district: '', street: '',
    } }) : route.fulfill({ status: 503, json: { code: 'MAP_PROVIDER_UNAVAILABLE' } })
  })
  return {
    failNext: () => { available = false },
    async expectReads(count: number) {
      await expect.poll(() => reads.length).toBe(count)
      for (const read of reads) {
        expect(read.method).toBe('GET')
        expect(Number(read.longitude)).toBeCloseTo(city.longitude, 5)
        expect(Number(read.latitude)).toBeCloseTo(city.latitude, 5)
      }
    },
  }
}

async function beginOnboarding(page: Page, mode: 'manual-city' | 'locate') {
  await page.goto('/#/pages/onboarding/index')
  await page.getByTestId('onboarding-agree').click()
  await page.getByTestId('onboarding-' + mode).click()
}

test.describe('城市面板（CitySheet）', () => {
  test('新手引导选择手动选城后直接选城市，重开保留城市和定位选择', async ({ page }) => {
    let locationRequests = 0
    await page.exposeFunction('recordLocationAttempt', () => { locationRequests++ })
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (_, fail) => {
        void (window as unknown as { recordLocationAttempt(): void }).recordLocationAttempt()
        fail?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 })
      }
    })
    await beginOnboarding(page, 'manual-city')
    const sheet = page.locator('.city-sheet')
    await expect(sheet).toBeVisible()
    await sheet.locator('.city-sheet__preparing .city-sheet__city').filter({ hasText: '济南' }).click()
    await expect(page.getByTestId('home-city')).toContainText('济南')
    await page.reload()
    await expect(page.getByTestId('home-city')).toContainText('济南')
    await expect(sheet).toBeHidden()
    expect(locationRequests).toBe(0)
  })

  test('CITY-301 没有定位时只在已开通列表选中东营，未开通的城市可搜索', async ({ page }, testInfo) => {
    const session = await page.context().newCDPSession(page)
    await session.send('Browser.setPermission', { permission: { name: 'geolocation' }, setting: 'denied', origin: testMobile })
    await session.detach()
    await beginOnboarding(page, 'locate')
    await expect(page.getByTestId('home-city')).toContainText('东营')
    await page.getByTestId('home-city').click()
    const sheet = page.locator('.city-sheet')
    await expect(sheet).toBeVisible()

    await expect(sheet.locator('.city-sheet__current-name')).toContainText('暂未定位')
    await expect(sheet).toContainText('已开通城市')
    await expect(sheet.locator('.city-sheet__open .city-sheet__city')).toHaveText(['东营市 ✓'])
    expect((await sheet.innerText()).match(/东营市/g)).toHaveLength(1)
    await expect(sheet).toContainText('筹备中（可先浏览全国商品与线上体验）')
    const preparing = sheet.locator('.city-sheet__preparing .city-sheet__city')
    await expect(preparing).toHaveText(['济南市筹备', '青岛市筹备', '潍坊市筹备'])
    // 画板没有的分组不再出现。
    await expect(sheet).not.toContainText('热门城市')
    await expect(sheet).not.toContainText('更多城市')
    await expect(sheet).not.toContainText('最近使用')
    await expect(sheet).toContainText('账号、订单、参与人和收藏不变，跨城通用')

    await testInfo.attach('未定位时的城市选择', { body: await page.screenshot(), contentType: 'image/png' })

    // 未开通的城市（烟台）只在搜索结果里，名字后面标“未开通”。
    await expect(sheet.locator('.city-sheet__city', { hasText: '烟台市' })).toHaveCount(0)
    await sheet.getByLabel('搜索城市').locator('input').fill('烟台')
    await expect(sheet.locator('.city-sheet__search-results .city-sheet__city')).toHaveText(['烟台市未开通'])
  })

  test('CITY-302 选筹备中的城市也会切换过去', async ({ page }) => {
    await beginOnboarding(page, 'manual-city')
    await expect(page.locator('.city-sheet')).toBeVisible()

    await page.locator('.city-sheet__preparing .city-sheet__city', { hasText: '潍坊市' }).click()

    await expect(page.locator('.city-sheet')).toHaveCount(0)
    await expect(page.getByTestId('home-city')).toContainText('潍坊')
    await page.getByTestId('home-city').click()
    await expect(page.locator('.city-sheet__current-name')).toHaveText('暂未定位')
    await expect(page.locator('.city-sheet__preparing .city-sheet__city', { hasText: '潍坊市' }))
      .toHaveText('潍坊市 ✓筹备')
  })

  test('首次定位到未开通的烟台仍浏览东营，后续手选济南保留设备定位，重试失败清除旧结果', async ({ page }, testInfo) => {
    const location = await grantDeviceLocation(page, yantai)
    await beginOnboarding(page, 'locate')
    await location.expectReads(1)
    const heading = page.getByTestId('home-city')
    await expect(heading).toContainText('东营')
    await heading.click()
    const sheet = page.locator('.city-sheet')
    const current = sheet.locator('.city-sheet__current-name')
    await expect(current).toContainText('烟台市')
    await expect(current).toContainText('未开通')
    await sheet.locator('.city-sheet__preparing .city-sheet__city').filter({ hasText: '济南市' }).click()
    await expect(heading).toContainText('济南')
    await heading.click()
    await expect(current).toContainText('烟台市')
    await expect(sheet.locator('.city-sheet__preparing .city-sheet__city').filter({ hasText: '济南市' })).toContainText('✓')
    await testInfo.attach('浏览济南、定位在烟台', { body: await page.screenshot(), contentType: 'image/png' })
    location.failNext()
    await sheet.locator('.city-sheet__relocate').click()
    await location.expectReads(2)
    await expect(sheet.locator('.city-sheet__relocate')).toBeEnabled()
    await expect(current).toHaveText('暂未定位')
    await expect(heading).toContainText('济南')
  })

  test('目录外的大连在定位区显示实际城市，保持当前浏览的东营', async ({ page }) => {
    const location = await grantDeviceLocation(page, dalian)
    const response = await page.request.get(testApi + '/api/v1/platform/cities')
    expect(response.status()).toBe(200)
    const directory = await response.json()
    const omitDalian = (cities: { code: string }[]) => cities.filter(city => city.code !== dalian.code)
    for (const group of ['hotCities', 'openCities', 'preparingCities']) directory[group] = omitDalian(directory[group])
    for (const province of directory.provinces) province.cities = omitDalian(province.cities)
    await page.route('**/api/v1/platform/cities', route => route.fulfill({ json: directory }))
    await beginOnboarding(page, 'manual-city')
    const sheet = page.locator('.city-sheet')
    await sheet.locator('.city-sheet__open .city-sheet__city').filter({ hasText: '东营市' }).click()
    const heading = page.getByTestId('home-city')
    await heading.click()
    await sheet.locator('.city-sheet__relocate').click()
    await location.expectReads(1)
    const current = sheet.locator('.city-sheet__current-name')
    await expect(current).toContainText('大连市')
    await expect(current).not.toContainText('已开通')
    await expect(sheet.locator('.city-sheet__open .city-sheet__city')).toHaveText(['东营市 ✓'])
    await expect(heading).toContainText('东营')
  })

  test('开启定位后将已开通的设备城市选为首次浏览城市', async ({ page }) => {
    await markCityOpen(page, jinan.code)
    const location = await grantDeviceLocation(page, jinan)
    await beginOnboarding(page, 'locate')
    await location.expectReads(1)
    const heading = page.getByTestId('home-city')
    await expect(heading).toContainText('济南')
    await heading.click()
    await expect(page.locator('.city-sheet__current-name')).toContainText('济南市')
    await expect(page.locator('.city-sheet__open .city-sheet__city').filter({ hasText: '济南市' })).toContainText('✓')
  })

  test('手选东营后重新定位到已开通的济南，点定位城市才切换浏览', async ({ page }) => {
    await markCityOpen(page, jinan.code)
    const location = await grantDeviceLocation(page, jinan)
    await beginOnboarding(page, 'manual-city')
    const sheet = page.locator('.city-sheet')
    await sheet.locator('.city-sheet__open .city-sheet__city').filter({ hasText: '东营市' }).click()
    const heading = page.getByTestId('home-city')
    await heading.click()
    await sheet.locator('.city-sheet__relocate').click()
    await location.expectReads(1)
    const deviceCity = sheet.locator('.city-sheet__current-city')
    await expect(deviceCity).toContainText('济南市 · 已开通')
    await expect(heading).toContainText('东营')
    await deviceCity.click()
    await expect(sheet).toBeHidden()
    await expect(heading).toContainText('济南')
  })
})
