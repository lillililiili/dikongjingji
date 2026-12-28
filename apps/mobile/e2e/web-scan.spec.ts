import { expect, test, type Page } from '@playwright/test'
import qr from 'qrcode-generator'

test.skip(process.env.E2E_PUBLIC_BUILD === '1', '需要拍照和扫码两个入口')
const ua = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36'
test.use({ userAgent: ua, viewport: { width: 375, height: 812 } })
const url = '/#/pages/scan/index'
const product = '/pages/mall/product?productId=c2000000-0000-4000-8000-000000000101&cityCode=370500'

function code(value: string) {
  const symbol = qr(0, 'M')
  symbol.addData(value)
  symbol.make()
  return symbol.createDataURL(9, 40)
}

// 虚拟摄像头只提供画面，应用仍需实际播放、抓帧和解码。
async function camera(page: Page, data = '', denied = false) {
  await page.addInitScript(({ data, denied }) => {
    const tracks: MediaStreamTrack[] = []
    Object.defineProperty(window, 'scanTracks', { value: tracks })
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      async getUserMedia(options: MediaStreamConstraints) {
        if (denied) throw new DOMException('blocked', 'NotAllowedError')
        if (options.audio !== false) throw new Error('Unexpected microphone request')
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 560
        const ctx = canvas.getContext('2d')!
        const image = new Image()
        if (data) { image.src = data; await image.decode() }
        const stream = canvas.captureStream(10)
        const track = stream.getVideoTracks()[0]
        tracks.push(track)
        const timer = setInterval(() => {
          if (track.readyState === 'ended') return clearInterval(timer)
          ctx.fillStyle = '#246d39'
          ctx.fillRect(0, 0, 560, 560)
          if (data) ctx.drawImage(image, 0, 0, 560, 560)
        }, 80)
        return stream
      },
    } })
  }, { data, denied })
}

async function stopped(page: Page) {
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { scanTracks?: MediaStreamTrack[] }).scanTracks?.map(t => t.readyState)
  )).toEqual(expect.arrayContaining(['ended']))
  expect(await page.evaluate(() =>
    (window as Window & { scanTracks?: MediaStreamTrack[] }).scanTracks?.every(t => t.readyState === 'ended')
  )).toBe(true)
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', route => route.fulfill({ status: 404, json: {} }))
})

test('手机网页自动取景，点击拍照后才上传 JPEG，隐藏页面关闭相机', async ({ page }) => {
  await camera(page)
  let uploads = 0
  await page.route('**/mall/image-search?*', route => {
    uploads++
    expect(route.request().postDataBuffer()?.includes(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true)
    return route.fulfill({ json: { same: [], similar: [] } })
  })
  await page.goto(url)
  await expect(page.getByTestId('lens-close')).toBeVisible()
  expect(uploads).toBe(0)
  await page.getByTestId('scan-camera').click()
  await expect(page.getByTestId('scan-empty')).toBeVisible()
  expect(uploads).toBe(1)
  await stopped(page)
  await page.getByTestId('scan-reset').click()
  await expect(page.getByTestId('lens-close')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await stopped(page)
  await expect(page.getByTestId('lens-note')).toContainText('相机已暂停')
})

test('实时解码商品二维码，切换模式和跳转后释放全部视频轨道', async ({ page }) => {
  await camera(page, code(product))
  await page.goto(url)
  await expect(page.getByTestId('lens-close')).toBeVisible()
  await page.getByTestId('scan-code').click()
  await expect(page).toHaveURL(u => u.hash === '#' + product)
  await stopped(page)
})

test('无相机权限仍能从相册本地解码，拦截外链，核销码不展示原文', async ({ page }) => {
  await camera(page, '', true)
  const sent: string[] = []
  page.on('request', request => { if (request.method() === 'POST') sent.push(request.url()) })
  await page.goto(url)
  await expect(page.getByTestId('lens-note')).toContainText('允许相机权限')
  await page.getByTestId('scan-code').click()
  await expect(page.getByTestId('lens-note')).toContainText('允许相机权限')
  async function album(value: string) {
    const chooser = page.waitForEvent('filechooser')
    await page.getByTestId('scan-code-album').click()
    const input = await chooser
    expect(await input.element().getAttribute('capture')).toBeNull()
    const png = await page.evaluate(async src => {
      const image = new Image()
      image.src = src
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = image.width
      canvas.getContext('2d')!.drawImage(image, 0, 0)
      return canvas.toDataURL().split(',')[1]
    }, code(value))
    await input.setFiles({ name: 'code.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  }
  await album('https://outside.example.test/')
  await expect(page.getByTestId('scan-sheet-unknown')).toBeVisible()
  await page.getByTestId('scan-again').click()
  await album('ACT-1234-5678-9ABC')
  await expect(page.getByTestId('scan-sheet-check_in_code')).not.toContainText('ACT-1234')
  await page.getByTestId('scan-ok').click()
  await album(product)
  await expect(page).toHaveURL(u => u.hash === '#' + product)
  expect(sent.filter(path => path.includes('/image-search'))).toEqual([])
})

test.describe('微信网页', () => {
  test.use({ userAgent: ua + ' MicroMessenger/8.0.50' })
  test('使用不含 hash 的签名地址，微信将识码结果交由平台校验', async ({ page }) => {
    await camera(page, '', true)
    let signed = ''
    await page.route('**/platform/wechat/js-sdk', route => {
      signed = route.request().postDataJSON().url
      return route.fulfill({ json: { appId: 'wx-test', timestamp: 123, nonceStr: 'n', signature: 'sig' } })
    })
    await page.route('https://res.wx.qq.com/**', route => route.fulfill({ contentType: 'application/javascript', body: `
      window.wx = {
        config(c) { document.body.dataset.appid = c.appId },
        ready(f) { f() }, error() {},
        scanQRCode(o) {
          if (o.needResult !== 1 || o.scanType[0] !== 'qrCode') throw Error()
          o.success({resultStr: 'https://untrusted.example.test/'})
        }
      }` }))
    await page.goto('/?a=1&b=%2F#/pages/scan/index')
    await expect(page.locator('body')).toHaveAttribute('data-appid', 'wx-test')
    expect(signed).toBe(page.url().split('#')[0])
    await page.getByTestId('scan-code').click()
    await expect(page.getByTestId('scan-sheet-unknown')).toContainText('不会打开外部链接')
  })
  for (const failure of ['服务未配置', '微信扫码调用失败']) {
    test(failure + '时回退到网页取景识码', async ({ page }) => {
      await camera(page, code(product))
      await page.route('**/platform/wechat/js-sdk', route => route.fulfill(failure === '服务未配置'
        ? { status: 204 } : { json: { appId: 'wx-test', timestamp: 123, nonceStr: 'n', signature: 'sig' } }))
      await page.route('https://res.wx.qq.com/**', route => route.fulfill({
        contentType: 'application/javascript',
        body: 'window.wx = {config() {}, ready(f) { f() }, error() {}, scanQRCode(o) { o.fail() }}',
      }))
      await page.goto(url)
      await page.getByTestId('scan-code').click()
      await expect(page).toHaveURL(u => u.hash === '#' + product)
    })
  }

  test('网页取景被拒时微信拍照和相册分别指定来源，取消扫码不会再次拉起', async ({ page }) => {
    await camera(page, '', true)
    await page.route('**/platform/wechat/js-sdk', route => route.fulfill({
      json: { appId: 'wx-test', timestamp: 123, nonceStr: 'n', signature: 'sig' },
    }))
    await page.route('**/mall/image-search?*', route => route.fulfill({ json: { same: [], similar: [] } }))
    await page.route('https://res.wx.qq.com/**', route => route.fulfill({ contentType: 'application/javascript', body: `
      window.wx = {
        config() { document.body.dataset.calls = '' }, ready(f) { f() }, error() {},
        scanQRCode(o) { document.body.dataset.calls += 'qr'; o.cancel() },
        chooseImage(o) {
          document.body.dataset.calls += o.sourceType.join(',')
          o.success({localIds: [o.sourceType[0]]})
        },
        getLocalImgData(o) {
          const image = document.createElement('canvas').toDataURL('image/jpeg')
          o.success({localData: o.localId === 'camera' ? image : image.split(',')[1]})
        }
      }` }))
    await page.goto(url)
    await expect(page.locator('body')).toHaveAttribute('data-calls', '')
    for (const source of ['camera', 'album']) {
      await expect(page.getByTestId('lens-note')).toContainText('允许相机权限')
      await page.getByTestId('scan-' + source).click()
      await expect(page.getByTestId('scan-empty')).toBeVisible()
      await page.getByTestId('scan-reset').click()
    }
    await page.getByTestId('scan-code').click()
    await expect(page.getByTestId('lens-note')).toContainText('已取消扫码')
    await expect(page.locator('body')).toHaveAttribute('data-calls', 'cameraalbumqr')
  })
})

test('小屏、标准和大屏的拍照、扫码操作可见且页面没有横向溢出', async ({ page }, info) => {
  await camera(page)
  await page.goto(url)
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 812 })
    for (const mode of ['photo', 'qr']) {
      if (mode === 'qr') await page.getByTestId('scan-code').click()
      await expect(page.getByTestId(mode === 'qr' ? 'scan-code-album' : 'scan-camera')).toBeInViewport()
      await expect(page.getByTestId('lens-close')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: info.outputPath(mode + '-' + width + '.png'), fullPage: true })
    }
    await page.getByTestId('scan-photos').click()
  }
})
