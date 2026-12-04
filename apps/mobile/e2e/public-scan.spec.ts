import { expect, test } from '@playwright/test'

const places = process.env.E2E_PUBLIC_SCAN
test.skip(process.env.E2E_PUBLIC_BUILD !== '1' || !['on', 'off'].includes(places ?? ''),
  '需要指定只开 PLACES 或全部关闭的公开包，以及对应的 E2E_PUBLIC_SCAN=on 或 off')

test('公开首页和直达扫码页遵循同一开关，个人扫码不能核销', async ({ page }) => {
  const staffRequests: string[] = []
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (/staff|check-in|verification/.test(path)) staffRequests.push(path)
    return route.fulfill({ status: 503, json: {} })
  })
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-page')).toBeVisible()
  if (places === 'off') {
    await expect(page.getByTestId('home-scan')).toHaveCount(0)
    await page.goto('/#/pages/scan/index')
    await expect(page.getByTestId('scan-unavailable')).toBeVisible()
    return
  }
  await page.getByTestId('home-scan').click()
  await expect(page.getByTestId('scan-page')).toBeVisible()
  const input = page.getByTestId('scan-input').locator('input')
  await input.fill('ACT-1234-5678-9ABC')
  await page.getByTestId('scan-submit').click()
  const sheet = page.getByTestId('scan-sheet-check_in_code')
  await expect(sheet).toContainText('停在这里，不显示码内信息')
  await expect(sheet.locator('uni-button')).toHaveCount(1)
  await page.getByTestId('scan-ok').click()
  await input.fill('/pages/staff/verify')
  await page.getByTestId('scan-submit').click()
  await expect(page.getByTestId('scan-sheet-unknown')).toBeVisible()
  await expect(page.getByTestId('scan-go-search')).toHaveCount(0)
  await page.getByTestId('scan-again').click()
  await input.fill('/pages/mall/product?productId=c2000000-0000-4000-8000-000000000101&cityCode=370500')
  await page.getByTestId('scan-submit').click()
  await expect(page.getByTestId('mall-product-unavailable')).toBeVisible()
  expect(staffRequests).toEqual([])
})
