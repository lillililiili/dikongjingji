import { expect, test, type Page } from '@playwright/test'

import { wgs84ToGcj02 } from '../src/shared/map/map-coordinate'

const position = { latitude: 36.68, longitude: 117.09 }
const province = { code: '370000', name: '山东省', pinyin: 'shandong', initials: 'sd' }
const cities = [
  { code: '370500', name: '东营市', pinyin: 'dongying', initials: 'dy' },
  { code: '370100', name: '济南市', pinyin: 'jinan', initials: 'jn' },
].map(city => ({ ...city, provinceCode: province.code, provinceName: province.name, serviceStatus: 'OPEN' }))
const saved = {
  addressId: 'saved', recipientName: '测试', phone: '13800000000', isDefault: true, detail: '原收货路 2 号',
  region: { provinceCode: province.code, provinceName: province.name, cityCode: '370500', cityName: '东营市' },
}
const place = { name: '东营测试园', address: '东营区示例路', point: { latitude: 37.43, longitude: 118.67 } }
const regeo = '**/api/v1/platform/map/regeo?**'
const detail = (page: Page) => page.getByTestId('address-detail').locator('input')

test.use({ geolocation: position, viewport: { width: 375, height: 812 } })

async function openBook(page: Page, granted = true) {
  const previews: URLSearchParams[] = []
  const origin = test.info().project.use.baseURL
  await page.context().grantPermissions(granted ? ['geolocation'] : [])
  await page.addInitScript(() => {
    localStorage.setItem('inspection.accessToken', 'address-test-fixture')
    const locate = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation)
    navigator.geolocation.getCurrentPosition = (...args) => {
      const data = document.documentElement.dataset
      data.locations = String(Number(data.locations ?? 0) + 1)
      locate(...args)
    }
  })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    switch (url.pathname) {
      case '/api/v1/account/addresses':
        return route.fulfill({ json: { items: [saved] } })
      case '/api/v1/platform/cities':
        return route.fulfill({ json: { hotCities: cities, provinces: [{ ...province, cities }] } })
      case '/api/v1/platform/map/search':
        return route.fulfill({ json: { places: [place], mapAvailable: true } })
      case '/api/v1/platform/map/preview':
        previews.push(url.searchParams)
        return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"/>' })
      case '/api/v1/platform/map/regeo':
        if (Math.abs(Number(url.searchParams.get('latitude')) - position.latitude) > 0.00001 ||
            Math.abs(Number(url.searchParams.get('longitude')) - position.longitude) > 0.00001) return route.fulfill({ status: 204 })
        return route.fulfill({ json: { cityCode: '370100', formattedAddress: '山东省济南市历下区测试路' } })
      default:
        if (url.pathname.startsWith('/api/') || url.origin !== origin) return route.abort()
        return route.continue()
    }
  })
  await page.goto('/#/pages/mine/addresses')
  await expect(page.getByTestId('address-add')).toBeVisible()
  expect(await page.locator('html').getAttribute('data-locations')).toBeNull()
  return previews
}

test('新增收货地址自动定位一次，地图和表单从首页城市切到设备所在城市', async ({ page }) => {
  const previews = await openBook(page)
  await page.getByTestId('address-add').click()
  await expect(detail(page)).toHaveValue('历下区测试路')
  await expect(page.getByTestId('address-map-city')).toHaveText('济南市')
  await expect(page.getByTestId('address-region')).toContainText('山东省 济南市')
  const center = wgs84ToGcj02(position)
  expect(previews.at(-1)?.get('latitude')).toBe(center.latitude.toFixed(6))
  expect(previews.at(-1)?.get('longitude')).toBe(center.longitude.toFixed(6))
  await expect(page.locator('html')).toHaveAttribute('data-locations', '1')
})

test('编辑没有标点的旧地址也不请求定位', async ({ page }) => {
  await openBook(page)
  await page.getByTestId('address-edit-saved').click()
  await expect(page.getByText(place.name, { exact: true })).toBeVisible()
  await expect(detail(page)).toHaveValue(saved.detail)
  await expect(page.getByTestId('address-region')).toContainText('东营市')
  expect(await page.locator('html').getAttribute('data-locations')).toBeNull()
})

test('拒绝定位后可以手填，允许后可以点定位按钮重试', async ({ page, context }) => {
  await openBook(page, false)
  await page.getByTestId('address-add').click()
  await expect(page.getByTestId('address-map-card')).toContainText('定位失败')
  await detail(page).fill('手填路')
  await expect(detail(page)).toHaveValue('手填路')
  await detail(page).clear()
  await context.grantPermissions(['geolocation'])
  await page.getByTestId('address-map-locate').click()
  await expect(detail(page)).toHaveValue('历下区测试路')
})

test('地址解析晚于手动输入时，保留手填地址', async ({ page }) => {
  await openBook(page)
  await page.route(regeo, async route => {
    await detail(page).fill('手填路')
    await route.fallback()
  })
  const resolved = page.waitForResponse(regeo)
  await page.getByTestId('address-add').click()
  await (await resolved).finished()
  await expect(page.getByTestId('address-map-pin')).not.toContainText('正在识别')
  await expect(detail(page)).toHaveValue('手填路')
})

test('定位晚于手选地点时，保留手选标点和地址', async ({ page }) => {
  await openBook(page)
  await page.evaluate(() => {
    const locate = navigator.geolocation.getCurrentPosition
    navigator.geolocation.getCurrentPosition = (success, ...rest) => {
      document.addEventListener('release-location', () => locate(point => {
        success(point)
        document.documentElement.dataset.delivered = 'yes'
      }, ...rest), { once: true })
    }
  })
  await page.getByTestId('address-add').click()
  await page.getByText(place.name, { exact: true }).click()
  await page.evaluate(() => document.dispatchEvent(new Event('release-location')))
  await expect(page.locator('html')).toHaveAttribute('data-delivered', 'yes')
  await expect(page.getByTestId('address-map-pin')).toContainText(place.name)
  await expect(detail(page)).toHaveValue(/东营测试园/)
})
