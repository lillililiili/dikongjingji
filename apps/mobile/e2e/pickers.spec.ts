import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { BUYER, apiLogin, clearAddresses, type Session } from './support/trade-fixtures'
import { testApi } from './support/test-stack'

// 公共页面（计划 08 S5-10，画板 MapPick、RegionPick、PhotoViewer、Scan、CityClosed），开发版（预览构建）。
// uni-button 的禁用在 H5 上只看 disabled 属性（toBeDisabled 读不出来）。
// 地图选点读取开发数据库的已发布地点，浏览器拒绝定位时从目录中的地点开始。
const compareOutput = resolve(__dirname, '../../../.planning/style-compare/s5-pickers')
const SERVICE_ID = '33333333-3333-3333-3333-333333333333'
const BOOKING_URL = `/#/pages/service/inspection/booking?serviceId=${SERVICE_ID}&cityCode=370500`
const KIT_ID = 'c2000000-0000-4000-8000-000000000101'
const ARTICLE_ID = 'f3000000-0000-4000-8000-000000000001'

async function signIn(page: Page, session: Session): Promise<void> {
  await page.addInitScript((token) => {
    localStorage.setItem('inspection.accessToken', token)
  }, session.token)
}

async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.PICKERS_VISUAL) return
  mkdirSync(compareOutput, { recursive: true })
  await page.screenshot({ path: resolve(compareOutput, `${name}-390.png`) })
}

async function dragMap(page: Page, dx: number, dy: number): Promise<void> {
  const box = await page.getByTestId('map-pick-map').boundingBox()
  if (!box) throw new Error('map is not on the page')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 })
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await page.mouse.up()
}

test.describe('地图选点（MapPick）', () => {
  test('选定城市没有坐标和底图时，巡检不能把手填地址与其他城市的坐标一起提交', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition: (_ok: unknown, denied: (error: { code: number }) => void) => denied({ code: 1 }) },
      })
    })
    await page.goto('/#/pages/place/map-pick?purpose=INSPECTION&requestId=emptyMap440500&cityCode=440500&cityName=汕头市')
    await expect(page.getByTestId('map-pick-denied')).toBeVisible()
    await expect(page.getByTestId('map-pick-map-unavailable')).toBeVisible()
    await page.getByTestId('map-pick-manual-trigger').click()
    await page.getByTestId('map-pick-manual').locator('input').fill('汕头市中山路巡检工地')
    await expect(page.getByTestId('map-pick-chosen')).not.toContainText('23.12910')
    await expect(page.getByTestId('map-pick-confirm')).toHaveAttribute('disabled', 'true')
  })

  test('单独打开缺少参数的选点链接可返回首页', async ({ page }) => {
    await page.goto('/#/pages/place/map-pick')
    const missing = page.getByTestId('map-pick-missing')
    await expect(missing).toContainText('地图选点暂不可用')
    await expect(missing.getByTestId('place-unavailable-back')).toHaveText('返回首页')
    await missing.getByTestId('place-unavailable-back').click()
    if (process.env.E2E_PUBLIC_BUILD === '1') {
      await page.getByTestId('onboarding-agree').click()
      await page.getByTestId('onboarding-manual-city').click()
    }
    await expect(page.getByTestId('home-city')).toBeVisible()
    await page.goto('/#/pages/place/destination')
    await page.getByTestId('destination-missing').getByTestId('place-unavailable-back').click()
    await expect(page.getByTestId('home-city')).toBeVisible()
  })

  test('定位较慢时可先选本城地点，定位返回后保留已选地址', async ({ page }) => {
    await page.addInitScript(() => {
      const runtime = window as unknown as { finishPickerLocation?: () => void }
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition(success: (position: { coords: { latitude: number; longitude: number } }) => void) {
            runtime.finishPickerLocation = () => success({ coords: { latitude: 37.43, longitude: 118.67 } })
          },
        },
      })
    })
    await page.goto(BOOKING_URL)
    await page.getByTestId('booking-location').click()
    await expect.poll(() => page.evaluate(() => 'finishPickerLocation' in window)).toBe(true)
    await page.getByTestId('map-pick-search').locator('input').fill('产业园')
    const place = page.getByTestId('map-pick-place-park-gate-3')
    await place.click()
    await page.evaluate(() => (window as unknown as { finishPickerLocation(): void }).finishPickerLocation())
    await expect(page.getByTestId('map-pick')).toHaveAttribute('data-located', 'true')
    await expect(page.getByTestId('map-pick-chosen')).toContainText('产业园')
    await page.getByTestId('map-pick-confirm').click()
    await expect(page.getByTestId('booking-location')).toContainText('东营市示例路 96 号')
  })

  test('浏览器授权定位后，可在没有底图时明确选择设备坐标并补充巡检地址', async ({ page, context }) => {
    await context.grantPermissions(['geolocation'])
    await context.setGeolocation({ latitude: 37.43411, longitude: 118.66555 })
    await page.goto(BOOKING_URL)
    await page.getByTestId('booking-location').click()
    await expect(page.getByTestId('map-pick')).toHaveAttribute('data-located', 'true')
    await page.getByTestId('map-pick-relocate').click()
    await expect(page.getByTestId('map-pick-chosen')).toContainText('37.43411, 118.66555')
    await page.getByTestId('map-pick-manual').locator('input').fill('东营区已定位的园区入口')
    await page.getByTestId('map-pick-confirm').click()
    await expect(page.getByTestId('booking-location')).toContainText('东营区已定位的园区入口')
  })

  test('PICK-001 巡检预约的“巡检地点”进地图选点：选示例地点、拖图钉手填地址、搜不到时用输入的文字', async ({ page }) => {
    await page.goto(BOOKING_URL)
    await expect(page.locator('.inspection-booking__content')).toBeVisible()
    await page.getByTestId('booking-location').click()
    await expect(page).toHaveURL(/pages\/place\/map-pick\?purpose=INSPECTION&requestId=.+&cityCode=370500/)
    await expect(page.getByTestId('map-pick')).toContainText('选择巡检地点')
    // 浏览器里没有定位：说明并从城市中心开始。
    await expect(page.getByTestId('map-pick-denied')).toContainText('未开启定位，可手动搜索')
    await expect(page.getByTestId('map-pick-chosen')).toContainText('选中的位置将填入预约页的巡检地点')
    await expect(page.getByTestId('map-pick-confirm')).toHaveAttribute('disabled', 'true')
    await shot(page, 'map-pick-denied')

    // 选一个示例地点并确认，回到预约页。
    await page.getByTestId('map-pick-place-road-88').click()
    await expect(page.getByTestId('map-pick-chosen')).toContainText('示例路 88 号')
    await expect(page.getByTestId('map-pick-confirm')).not.toHaveAttribute('disabled', 'true')
    await page.getByTestId('map-pick-confirm').click()
    await expect(page.getByTestId('booking-location')).toContainText('东营市示例路 88 号（示例）')

    // 测试库没有高德凭据。此段仅替换地图供应商的可用状态和图片，常用地点仍读独立库。
    await page.route('**/api/v1/platform/map/search?**', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...await response.json(), mapAvailable: true } })
    })
    await page.route('**/api/v1/platform/map/preview?**', (route) => route.fulfill({
      contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a06kAAAAASUVORK5CYII=', 'base64'),
    }))
    await page.getByTestId('booking-location').click()
    await expect(page.getByTestId('map-pick-pin')).toBeVisible()
    await dragMap(page, 60, 40)
    await expect(page.getByTestId('map-pick-pin')).toContainText('图钉位置')
    await expect(page.getByTestId('map-pick-confirm')).toHaveAttribute('disabled', 'true')
    await page.getByTestId('map-pick-manual').locator('input').fill('东营区西二路 100 号院内管廊')
    await expect(page.getByTestId('map-pick-confirm')).not.toHaveAttribute('disabled', 'true')
    await shot(page, 'map-pick-pin')
    await page.getByTestId('map-pick-confirm').click()
    await expect(page.getByTestId('booking-location')).toContainText('东营区西二路 100 号院内管廊')

    // 搜索：命中示例地点；搜不到时就用输入的文字作为图钉位置的地址。
    await page.getByTestId('booking-location').click()
    const search = page.getByTestId('map-pick-search').locator('input')
    await search.fill('产业园')
    await expect(page.getByTestId('map-pick-place-park-gate-3')).toBeVisible()
    await search.fill('黄河路 66 号')
    await expect(page.getByTestId('map-pick-none')).toContainText('没有找到“黄河路 66 号”相关的地点')
    await page.getByTestId('map-pick-use-typed').click()
    await expect(page.getByTestId('map-pick-manual').locator('input')).toHaveValue('黄河路 66 号')
    await page.getByTestId('map-pick-back').click()
    // 返回不改预约页上的地点。
    await expect(page.getByTestId('booking-location')).toContainText('东营区西二路 100 号院内管廊')
  })

  test('PICK-002 需求发布的地图选点把地址填进“服务地点”', async ({ page, request }) => {
    const buyer = await apiLogin(request, BUYER)
    test.skip(!buyer, '本地后端没有开发账号（不是 dev 配置）')
    await signIn(page, buyer as Session)
    await page.goto('/#/pages/demand/publish?type=INSPECTION')
    await expect(page.getByTestId('demand-city')).toContainText('东营')
    await page.getByTestId('demand-map-pick').click()
    await expect(page.getByTestId('map-pick')).toContainText('选择服务地点')
    await page.getByTestId('map-pick-place-park-gate-3').click()
    await page.getByTestId('map-pick-confirm').click()
    await expect(page.getByTestId('demand-address').locator('input')).toHaveValue('东营市示例路 96 号（示例）')

    await page.getByTestId('demand-map-pick').click()
    await page.getByTestId('map-pick-manual-trigger').click()
    const typedAddress = '东营区北一路工业园南门'
    await page.getByTestId('map-pick-manual').locator('input').fill(typedAddress)
    await expect(page.getByTestId('map-pick-chosen')).not.toContainText(/\d+\.\d+,\s*\d+\.\d+/)
    await page.getByTestId('map-pick-confirm').click()
    await expect(page.getByTestId('demand-address').locator('input')).toHaveValue(typedAddress)
  })
})

test.describe('省市选择（RegionPick）', () => {
  test('PICK-003 收货地址的“所在地区”：当前城市一键使用，省份换了城市清空，确认后回到表单', async ({ page, request }) => {
    const signedIn = await apiLogin(request, BUYER)
    test.skip(!signedIn, '本地后端没有开发账号（不是 dev 配置）')
    const buyer = signedIn as Session
    await clearAddresses(request, buyer)
    await signIn(page, buyer)

    await page.goto('/#/pages/mine/addresses')
    await page.getByTestId('address-add').click()
    await page.getByTestId('address-region').click()
    const picker = page.getByTestId('address-region-picker')
    await expect(picker).toContainText('选择所在地区')
    await expect(page.getByTestId('address-region-confirm')).toHaveAttribute('disabled', 'true')
    await expect(page.getByTestId('address-region-picked')).toHaveText('已选：还没有选择')
    await expect(picker).toContainText('地区选到市；区县、街道和门牌请写在详细地址里')
    await shot(page, 'region-pick')

    await page.getByTestId('address-region-use-located').click()
    await expect(page.getByTestId('address-region-picked')).toHaveText('已选：山东省 东营市')

    // 回到省份换一个：城市清空，确认不可用。
    await picker.getByRole('tab').first().click()
    await page.getByTestId('address-province-110000').click()
    await expect(page.getByTestId('address-region-picked')).toHaveText('已选：北京市')
    await page.getByTestId('address-province-370000').click()
    await expect(page.getByTestId('address-region-picked')).toHaveText('已选：山东省 …')
    await expect(page.getByTestId('address-region-confirm')).toHaveAttribute('disabled', 'true')
    await page.getByTestId('address-city-370500').click()
    await page.getByTestId('address-region-confirm').click()
    await expect(picker).toHaveCount(0)
    await expect(page.getByTestId('address-region')).toContainText('山东省 东营市')
    await clearAddresses(request, buyer)
  })
})

test.describe('图片查看器（PhotoViewer）', () => {
  test('PICK-004 图文的头图与正文配图点开进同一图片查看器，× 返回', async ({ page }) => {
    await page.goto(`/#/pages/content/article?articleId=${ARTICLE_ID}&cityCode=370500`)
    await page.getByTestId('content-article-hero-image').click()
    await expect(page).toHaveURL(/pages\/common\/photo-viewer$/)
    await expect(page.getByTestId('photo-viewer-page')).toHaveText('1 / 2')
    await expect(page.getByTestId('photo-viewer')).toContainText('图片仅供查看')
    await expect(page.getByTestId('photo-viewer-prev')).toHaveAttribute('disabled', 'true')
    await shot(page, 'photo-viewer')
    await page.getByTestId('photo-viewer-close').click()
    await expect(page).toHaveURL(/pages\/content\/article\?articleId=/)

    await page.getByTestId('content-article-figure-image').click()
    await expect(page).toHaveURL(/pages\/common\/photo-viewer$/)
    await expect(page.getByTestId('photo-viewer-page')).toHaveText('2 / 2')
    await expect(page.getByTestId('photo-viewer')).toContainText('围墙外侧由无人机补充巡查，机器狗负责地面路线')
    await page.getByTestId('photo-viewer-close').click()
    await expect(page).toHaveURL(/pages\/content\/article\?articleId=/)
  })

  test('PICK-005 刷新后查看器说图片已关闭', async ({ page }) => {
    await page.goto('/#/pages/common/photo-viewer')
    await expect(page.getByTestId('photo-viewer-empty')).toContainText('图片已关闭')
  })
})

test.describe('扫一扫（Scan）', () => {
  test('原生扫码权限被拒后可以继续输入，外部链接拦截、平台商品正常打开', async ({ page }) => {
    await page.goto('/#/pages/home/index')
    await expect(page.getByTestId('home-scan')).toBeVisible()
    await page.evaluate(() => {
      const runtime = (window as unknown as { uni: {
        getAppBaseInfo(): object
        getAppAuthorizeSetting(): { cameraAuthorized: string }
        scanCode(options: { fail(error: { errMsg: string }): void; complete(): void }): void
      } }).uni
      const base = runtime.getAppBaseInfo()
      runtime.getAppBaseInfo = () => ({ ...base, uniPlatform: 'app' })
      runtime.getAppAuthorizeSetting = () => ({ cameraAuthorized: 'denied' })
      runtime.scanCode = ({ fail, complete }) => { fail({ errMsg: 'permission denied' }); complete() }
    })
    await page.getByTestId('home-scan').click()
    await page.getByTestId('scan-code').click()
    await page.getByTestId('scan-start').click()
    await expect(page.getByTestId('scan-sheet-denied')).toContainText('需要相机权限')
    await page.getByTestId('scan-not-now').click()
    const input = page.getByTestId('scan-input').locator('input')
    await input.fill('https://outside.example.test/not-a-platform-code')
    await page.getByTestId('scan-submit').click()
    await expect(page.getByTestId('scan-sheet-unknown')).toContainText('不会打开外部链接')
    await page.getByTestId('scan-again').click()
    await input.fill(`/pages/mall/product?productId=${KIT_ID}&cityCode=370500`)
    await page.getByTestId('scan-submit').click()
    await expect(page.getByTestId('mall-product')).toBeVisible()
  })

  test('PICK-006 浏览器里手动输入：平台链接打开对象页，核销码和外部码说明不打开', async ({ page }) => {
    await page.goto('/#/pages/home/index')
    await expect(page.getByTestId('home-city')).toContainText('东营')
    await page.getByTestId('home-scan').click()
    await expect(page.getByTestId('scan-camera')).toBeVisible()
    await expect(page.getByTestId('scan-album')).toBeVisible()
    await page.getByTestId('scan-code').click()
    await expect(page.getByTestId('scan-page')).toContainText('将二维码放入框内，自动识别')
    await expect(page.getByTestId('scan-manual')).toContainText('输入码内容或链接')
    await shot(page, 'scan')

    const input = page.getByTestId('scan-input').locator('input')
    await input.fill('ACT-1234-5678-9ABC')
    await page.getByTestId('scan-submit').click()
    await expect(page.getByTestId('scan-sheet-check_in_code')).toContainText('这是核销码')
    await expect(page.getByTestId('scan-sheet-check_in_code')).toContainText('停在这里，不显示码内信息')
    await page.getByTestId('scan-ok').click()

    await input.fill('https://evil.example.com/#/pages/mall/product?productId=' + KIT_ID)
    await page.getByTestId('scan-submit').click()
    await expect(page.getByTestId('scan-sheet-unknown')).toContainText('为了安全不会打开外部链接')
    await page.getByTestId('scan-again').click()

    await input.fill(`/pages/mall/product?productId=${KIT_ID}&cityCode=370500`)
    await page.getByTestId('scan-submit').click()
    await expect(page).toHaveURL(new RegExp(`pages/mall/product\\?productId=${KIT_ID}&cityCode=370500`))
  })
})

test.describe('城市未开通（CityClosed）', () => {
  test('PICK-007 城市筹备中时保留全国商品和课程入口', async ({ page, request }) => {
    // The operators' status (openapi-platform-city 1.1.0): 东营 marked 筹备中 for this test only.
    const response = await request.get(testApi + '/api/v1/platform/cities')
    expect(response.ok()).toBe(true)
    const body = await response.json()
    const mark = (city: { code: string; serviceStatus?: string }) => {
      if (city.code === '370500') city.serviceStatus = 'PREPARING'
    }
    body.hotCities.forEach(mark)
    body.provinces.forEach((province: { cities: { code: string }[] }) => province.cities.forEach(mark))
    body.openCities = body.openCities.filter((city: { code: string }) => city.code !== '370500')
    await page.route('**/api/v1/platform/cities', route => route.fulfill({ json: body }))
    await page.goto('/#/pages/home/index')
    const closed = page.getByTestId('city-closed')
    await expect(closed).toBeVisible()
    await expect(page.getByTestId('city-closed-title')).toContainText('东营城市站筹备中')
    await page.getByTestId('city-closed-summary').click()
    await expect(closed).toContainText('全国发货商品')
    await expect(closed).not.toContainText('线上体验')
    await expect(page.locator('.home-header__channel')).toHaveText(['推荐'])
    await expect(page.getByTestId('home-search-input')).toContainText('搜索全国发货商品')
    await shot(page, 'city-closed')

    await page.getByTestId('city-closed-notify').click()
    await expect(page.locator('.uni-sample-toast')).toContainText('城市开通提醒尚未上线')

    await page.getByTestId('city-closed-course').click()
    await expect(page.getByTestId('mall-channel')).toBeVisible()
    await expect(page.getByTestId('mall-category-course')).toHaveAttribute('aria-pressed', 'true')

    // 切换到另一个已开通的城市（开发种子里有已开通城市时）：首页回到完整的频道。
    await page.getByTestId('mall-catalog-back').click()
    const switchButton = page.getByTestId('city-closed-switch')
    if (await switchButton.count()) {
      await switchButton.click()
      await expect(page.getByTestId('city-closed')).toHaveCount(0)
      await expect(page.getByTestId('home-channel-service')).toBeVisible()
    }
  })
})
