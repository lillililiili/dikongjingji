import { expect, test, type Page } from '@playwright/test'

test.skip(process.env.E2E_PUBLIC_BUILD === '1', '拍照搜商品需要同时开启商城和扫一扫')

const id = 'c2000000-0000-4000-8000-000000000101'
const item = {
  productId: id, category: 'ROBOT', name: '编程机器人探索套装', coverImage: null, saleMode: 'BUY',
  price: { fromAmountMinor: 129900, multiplePrices: false, unit: 'ITEM' }, sellerCount: 1,
}

async function choose(page: Page, source: 'camera' | 'album'): Promise<void> {
  const picker = page.waitForEvent('filechooser')
  await page.getByTestId('scan-' + source).click()
  const file = await picker
  expect(file.isMultiple()).toBe(false)
  expect(await file.element().getAttribute('capture') !== null).toBe(source === 'camera')
  await file.setFiles('src/static/images/preview/robot-arm.jpg')
}

test('从相册选择商品图，按城市展示两组匹配结果，点击商品进详情', async ({ page }, info) => {
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname !== '/api/v1/mall/image-search') return route.fulfill({ status: 404, json: {} })
    expect(request.method()).toBe('POST')
    expect(url.searchParams.get('cityCode')).toBe('370500')
    expect(request.headers()['content-type']).toContain('multipart/form-data')
    expect(request.headers().authorization).toBeUndefined()
    await route.fulfill({ json: { same: [item], similar: [{ ...item, productId: id.slice(0, -1) + '2', name: '机器人套件' }] } })
  })
  await page.goto('/#/pages/scan/index')
  await expect(page.getByTestId('scan-camera')).toBeVisible()
  if (process.env.PICKERS_VISUAL) {
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 812 })
      await page.screenshot({ path: info.outputPath('camera-' + width + '.png') })
    }
  }
  await choose(page, 'album')
  await expect(page.getByTestId('scan-same')).toContainText('可能同款')
  await expect(page.getByTestId('scan-similar')).toContainText('机器人套件')
  if (process.env.PICKERS_VISUAL) {
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 812 })
      await page.screenshot({ path: info.outputPath('results-' + width + '.png'), fullPage: true })
    }
  }
  await page.getByTestId('scan-same').getByTestId('home-feed-product-' + id).click()
  await expect(page).toHaveURL(new RegExp('pages/mall/product\\?productId=' + id + '&cityCode=370500'))
})

test('默认拍照，识别失败可重试，没找到商品时可以改用扫码', async ({ page }) => {
  let attempts = 0
  await page.route('**/api/v1/**', route => route.request().url().includes('/mall/image-search?')
    ? route.fulfill(++attempts === 1 ? { status: 503, body: '' } : { json: { same: [], similar: [] } })
    : route.fulfill({ status: 404, json: {} }))
  await page.goto('/#/pages/scan/index')
  await choose(page, 'camera')
  await expect(page.getByTestId('scan-error')).toContainText('暂不可用')
  await page.getByTestId('scan-retry').click()
  await expect(page.getByTestId('scan-empty')).toContainText('暂时没找到')
  expect(attempts).toBe(2)
  await page.getByTestId('scan-reset').click()
  await page.getByTestId('scan-code').click()
  await expect(page.getByTestId('scan-manual')).toBeVisible()
  await page.getByTestId('scan-photos').click()
  await expect(page.getByTestId('scan-album')).toBeVisible()
})

test('模拟原生相机已授权，首页进入只调起一次拍照，取消后可切到原扫码', async ({ page }) => {
  await page.route('**/api/v1/**', route => route.fulfill({ status: 503, json: {} }))
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-scan')).toBeVisible()
  await page.evaluate(() => {
    const runtime = (window as unknown as { uni: {
      getAppBaseInfo(): object
      getAppAuthorizeSetting(): { cameraAuthorized: string }
      chooseImage(options: { sourceType: string[]; fail(error: { errMsg: string }): void }): void
      scanCode(options: { success(result: { result: string }): void; complete(): void }): void
    } }).uni
    const base = runtime.getAppBaseInfo()
    runtime.getAppBaseInfo = () => ({ ...base, uniPlatform: 'app' })
    runtime.getAppAuthorizeSetting = () => ({ cameraAuthorized: 'authorized' })
    runtime.chooseImage = ({ sourceType, fail }) => {
      document.body.dataset.calls = (document.body.dataset.calls ?? '') + sourceType.join(',')
      fail({ errMsg: 'chooseImage:fail cancel' })
    }
    runtime.scanCode = ({ success, complete }) => { success({ result: 'ACT-1234-5678-9ABC' }); complete() }
  })
  await page.getByTestId('home-scan').click()
  await expect(page.locator('body')).toHaveAttribute('data-calls', 'camera')
  await expect(page.getByTestId('scan-error')).toHaveCount(0)
  await page.getByTestId('scan-code').click()
  await expect(page.getByTestId('scan-sheet-check_in_code')).toBeVisible()
  await page.getByTestId('scan-ok').click()
  await page.getByTestId('scan-photos').click()
  await expect(page.getByTestId('scan-camera')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-calls', 'camera')
})
