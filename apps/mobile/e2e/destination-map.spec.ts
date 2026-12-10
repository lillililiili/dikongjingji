import { expect, test } from '@playwright/test'
import { s53Enrollment } from '../src/features/activity/tests/result-change-fixtures'
import { venueBooking } from '../src/features/experience/tests/venue-booking-fixtures'

const preview = '**/api/v1/platform/map/preview?**'
const mapPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a06kAAAAASUVORK5CYII=', 'base64')
const venue = '/#/pages/venue/detail?venueId=b2000000-0000-4000-8000-000000000001&cityCode=370500'
const activity = '/#/pages/activity/detail?activityId=a2000000-0000-4000-8000-000000000001&cityCode=370500'

test('场馆位置在第三方网络错误时保留地址与导航，可重新加载', async ({ page }) => {
  await page.route(preview, route => route.abort('failed'))
  await page.goto(venue)
  const address = await page.getByTestId('venue-detail-address').innerText()
  await page.getByTestId('venue-detail-map').click()
  await expect(page.getByTestId('destination-error')).toHaveText('地图加载失败')
  await expect(page.getByTestId('destination-page')).toContainText(address)
  await page.getByTestId('destination-navigate').click()
  for (const providerName of ['高德地图', '百度地图', '腾讯地图']) {
    await expect(page.getByText(providerName, { exact: true })).toBeVisible()
  }
  await page.getByText(/^(取消|Cancel)$/).click()
  await page.unroute(preview)
  await page.route(preview, route => route.fulfill({ contentType: 'image/png', body: mapPng }))
  await page.getByTestId('destination-retry').click()
  const raster = page.getByAltText('高德地图底图')
  await expect(raster).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(page.getByTestId('destination-details').getByRole('button')).toHaveText(['导航', '复制地址'])
  await page.getByRole('button', { name: '放大地图' }).click()
  await expect(raster).toHaveAttribute('src', /zoom=17/)
  const original = await raster.getAttribute('src')
  const box = (await raster.boundingBox())!
  await page.mouse.move(box.x + 80, box.y + 100)
  await page.mouse.down()
  await page.mouse.move(box.x + 140, box.y + 120, { steps: 4 })
  await page.mouse.up()
  await expect(raster).not.toHaveAttribute('src', original!)
})

test('活动导航将对应活动的目的地交给用户选择的地图', async ({ page }) => {
  const endpoint = 'https://api.map.baidu.com/direction'
  await page.route(endpoint + '**', route => route.fulfill({ contentType: 'text/html', body: '<title>test route provider</title>' }))
  await page.goto(activity)
  await page.getByTestId('activity-detail-navigate').click()
  await page.getByText('百度地图', { exact: true }).click()
  await page.waitForURL(endpoint + '**')
  const query = new URL(page.url()).searchParams
  expect(query.get('destination')).toMatch(/^latlng:[\d.]+,[\d.]+\|name:.+$/)
  expect(query.get('coord_type')).toBe('gcj02')
})

test('手动定位切换地图中心并保留导航目的地，定位失败可重试', async ({ page, context }) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ longitude: 119.12, latitude: 36.09 })
  await page.addInitScript(() => {
    const acquire = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation)
    navigator.geolocation.getCurrentPosition = (...args) => {
      document.documentElement.dataset.locationRequests = '1'
      acquire(...args)
    }
  })
  await page.route(preview, route => route.fulfill({ contentType: 'image/png', body: mapPng }))
  await page.goto(venue)
  const address = await page.getByTestId('venue-detail-address').innerText()
  await page.getByTestId('venue-detail-map').click()
  const raster = page.getByAltText('高德地图底图')
  await expect(raster).toBeVisible()
  expect(await page.locator('html').getAttribute('data-location-requests')).toBeNull()
  const originalMap = await raster.getAttribute('src')
  await page.getByTestId('destination-locate').click()
  await expect(page.getByRole('img', { name: '我的位置', exact: true })).toBeVisible()
  await expect(raster).not.toHaveAttribute('src', originalMap!)
  await expect(page.getByTestId('destination-page')).toContainText(address)
  await page.getByTestId('destination-locate').click()
  await expect(raster).toHaveAttribute('src', originalMap!)
  await page.evaluate(() => {
    navigator.geolocation.getCurrentPosition = (_, failure) => failure?.({
      code: 1, message: 'permission denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3,
    })
  })
  await page.getByTestId('destination-locate').click()
  await expect(page.getByTestId('destination-location-message')).toContainText('无法获取当前位置')
  await expect(page.getByTestId('destination-locate')).toBeEnabled()
})

test('到馆预约凭证展示和导航使用同一组地点，下线后仍可查看、复制预约地址', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('inspection.accessToken', 'map-test-fixture'))
  const booking = venueBooking({ bookingId: 'map-test' })
  const current = {
    venueId: booking.venue.venueId, name: booking.venue.name, locationName: '科技园北门', address: '北一路 124 号',
    latitude: 37.426, longitude: 118.671, arrivalNote: '请从北门进入', operator: { name: '科技园' },
    projects: [], infoItems: [], deviceCount: 0,
  }
  const venueUrl = `**/api/v1/venues/${booking.venue.venueId}?**`
  await page.route(venueUrl, route => route.fulfill({ json: current }))
  await page.route('**/api/v1/venue-bookings/map-test', route => route.fulfill({ json: booking }))
  await page.route('**/api/v1/trade/**', route => route.fulfill({ status: 404, json: {} }))
  await page.goto('/#/pages/venue/booking?bookingId=map-test')
  const place = page.getByTestId('venue-booking-map')
  await expect(place).toContainText(current.locationName)
  await expect(place).toContainText(current.address)
  await expect(place).toContainText(current.arrivalNote)
  await page.getByTestId('venue-booking-navigate').click()
  await expect(page.getByText('腾讯地图', { exact: true })).toBeVisible()
  await page.getByText(/^(取消|Cancel)$/).click()
  await place.click()
  await expect(page.getByTestId('destination-details')).toContainText(current.locationName)
  await expect(page.getByTestId('destination-details')).toContainText(current.address)
  await page.route(venueUrl, route => route.fulfill({ status: 404, json: {} }))
  await page.goto('/#/pages/venue/booking?bookingId=map-test')
  await place.click()
  await expect(page.getByTestId('destination-error')).toHaveText('暂无精确位置')
  await expect(page.getByTestId('destination-page')).toContainText(booking.venue.address)
  await expect(page.getByTestId('destination-details').getByText('复制地址')).toBeVisible()
})

test('报名凭证支持缺坐标的地址与已选地点导航', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('inspection.accessToken', 'map-test-fixture'))
  const enrollment = s53Enrollment()
  await page.route('**/api/v1/activity-enrollments/map-test', route => route.fulfill({ json: enrollment }))
  await page.goto('/#/pages/activity/ticket?enrollmentId=map-test')
  await page.getByTestId('ticket-navigate').click()
  await expect(page.getByText('暂无精确位置', { exact: true })).toBeVisible()
  await page.locator('uni-modal').getByText(/^(取消|Cancel)$/).click()
  await page.getByTestId('ticket-map').click()
  await expect(page.getByTestId('destination-error')).toHaveText('暂无精确位置')
  await expect(page.getByTestId('destination-page')).toContainText(enrollment.location.address)
  await expect(page.locator('iframe')).toHaveCount(0)

  enrollment.location.latitude = 36.65
  enrollment.location.longitude = 117.08
  await page.route(preview, route => route.fulfill({ contentType: 'image/png', body: mapPng }))
  await page.goto('/#/pages/activity/ticket?enrollmentId=map-test')
  await page.getByTestId('ticket-map').click()
  await expect(page.getByAltText('高德地图底图')).toBeVisible()
  const details = page.getByTestId('destination-details')
  await expect(details.getByRole('button')).toHaveText(['导航', '复制地址'])
  await expect(details).toContainText(enrollment.location.name)
  await expect(details).toContainText(enrollment.location.address)
  await details.getByText('导航', { exact: true }).click()
  await expect(page.getByText('高德地图', { exact: true })).toBeVisible()
})
