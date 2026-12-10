import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { apiLogin, CITY, devPassword } from './support/trade-fixtures'
import { testAdmin, testApi, testMobile } from './support/test-stack'

test.use({ trace: 'off', viewport: { width: 1366, height: 900 } })

test('机构选定场馆入口后，客户可查看地址并用所选地图导航', async ({ page, browser, request }) => {
  const operator = await apiLogin(request, 'dev-organizer')
  expect(operator).toBeTruthy()
  const headers = operator!.headers
  const provider = testApi + '/api/v1/provider/venues'
  const venueName = '场馆选址验收 ' + randomUUID().slice(0, 8)
  const date = new Date(Date.now() + 2 * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
  const created = await request.post(provider, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: {
      name: venueName, cityCode: CITY, address: '原有文字地址', phone: '05460001234',
      coverUrl: 'https://media.dev.localhost/venue/cover.png', opensAt: '09:00', closesAt: '18:00',
      projects: [{
        project: { name: '到馆体验', durationMinutes: 30, priceAmountMinor: 0, capacity: 6, sortOrder: 1 },
        sessionPlans: [{ fromDate: date, toDate: date, weekdays: ['MONDAY', 'TUESDAY', 'WEDNESDAY',
          'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'], startTimes: ['13:00'] }],
      }],
    },
  })
  expect(created.status()).toBe(201)
  const { venueId } = await created.json()
  const resource = provider + '/' + venueId
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
  try {
    const editor = testAdmin + '/workbench/venues/' + venueId
    await page.goto(editor)
    await page.getByPlaceholder('请输入用户名').fill('dev-organizer')
    await page.getByPlaceholder('请输入密码').fill(devPassword())
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL(editor)
    const loadPlaces = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/provider/activity-map/search')
    await page.getByRole('button', { name: '地图选点' }).click()
    const result = await (await loadPlaces).json()
    const place = result.places[0]
    expect(place?.address).toBeTruthy()
    const picker = page.getByRole('dialog', { name: '选择导航点' })
    await picker.locator('.place-list button').first().click()
    await picker.getByRole('button', { name: '使用此导航点' }).click()
    const note = '请由东门进入一楼接待处'
    await page.getByLabel('到达说明', { exact: true }).fill(note)
    const save = async () => {
      await page.getByRole('button', { name: '保存资料', exact: true }).click()
      const result = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/' + venueId))
      await page.locator('.el-message-box:visible').getByRole('button', { name: '保存', exact: true }).click()
      const response = await result
      expect(response.ok()).toBe(true)
      return response.json()
    }
    const saved = await save()
    expect(saved).toMatchObject({
      name: venueName, address: place.address, locationName: place.name, arrivalNote: note,
      meetingPoint: { cityCode: CITY, longitude: place.point.longitude, latitude: place.point.latitude },
    })
    await page.reload()
    await expect(page.getByLabel('地点名称', { exact: true })).toHaveValue(place.name)
    expect((await request.post(resource + '/publish', { headers, data: { version: saved.version } })).ok()).toBe(true)
    const url = testMobile + '/#/pages/venue/detail?venueId=' + venueId + '&cityCode=' + CITY
    await phone.goto(url)
    const placeButton = phone.getByTestId('venue-detail-map')
    await expect(placeButton).toContainText(place.address)
    await expect(placeButton).toContainText(note)
    await expect(phone.getByTestId('venue-detail-call')).toBeVisible()
    await placeButton.click()
    await expect(phone.getByTestId('destination-details')).toContainText(place.name)

    // Stop at the hand-off to Baidu. Verify its GCJ-02 coordinates against the map pin, without opening a third-party service.
    const baidu = 'https://api.map.baidu.com/direction'
    await phone.route(baidu + '**', route => route.fulfill({ contentType: 'text/html', body: '<title>导航</title>' }))
    await phone.getByTestId('destination-details').getByText('导航', { exact: true }).click()
    await phone.getByText('百度地图', { exact: true }).click()
    await phone.waitForURL(baidu + '**')
    const query = new URL(phone.url()).searchParams
    expect(query.get('coord_type')).toBe('gcj02')
    const [coords, target] = query.get('destination')!.split('|name:')
    expect(target).toBe(place.name)
    const [lat, lng] = coords!.replace('latlng:', '').split(',').map(Number)
    expect(lat).toBeCloseTo(place.mapPoint.latitude, 5)
    expect(lng).toBeCloseTo(place.mapPoint.longitude, 5)

    await page.reload()
    await page.getByLabel('详细地址', { exact: true }).fill('新馆东门文字地址')
    expect((await save()).meetingPoint).toBeNull()
    await phone.goto(url)
    await expect(phone.getByTestId('venue-detail-map')).toContainText('新馆东门文字地址')
    await phone.getByTestId('venue-detail-navigate').click()
    await expect(phone.getByText('暂无精确位置', { exact: true })).toBeVisible()
    await expect(phone.getByText('复制地址', { exact: true })).toBeVisible()
  } finally {
    await phone.close()
    const current = await request.get(resource, { headers })
    expect(current.ok()).toBe(true)
    const { version } = await current.json()
    expect((await request.delete(resource + '?version=' + version, { headers })).status()).toBe(204)
  }
})
