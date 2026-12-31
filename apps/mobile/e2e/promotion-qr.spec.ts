import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { adminSignIn } from './support/admin-session'
import { testAdmin } from './support/test-stack'
import { CITY, MERCHANT } from './support/trade-fixtures'

const product = 'c2000000-0000-4000-8000-000000000101'
const route = '/pages/mall/product?productId=' + product + '&cityCode=' + CITY

// Optional independent pixel decoder for the isolated QR suite (Pillow and zxing-cpp).
// Read the file that the user actually downloaded, not a string supplied by the UI.
function decode(file: string): string {
  const python = process.env.E2E_QR_PYTHON!
  return execFileSync(python, ['-c', [
    'import sys, zxingcpp',
    'from PIL import Image',
    'codes = zxingcpp.read_barcodes(Image.open(sys.argv[1]))',
    'assert len(codes) == 1 and codes[0].format == zxingcpp.BarcodeFormat.QRCode, codes',
    'print(codes[0].text)',
  ].join('\n'), file], { encoding: 'utf8', windowsHide: true }).trim()
}

async function png(page: Page, info: TestInfo, action: string, name: string, width: number) {
  const download = page.waitForEvent('download')
  await page.getByTestId(action).click()
  const file = info.outputPath(name + '.png')
  const received = await download
  expect(received.suggestedFilename()).toMatch(/\.png$/)
  await received.saveAs(file)
  const bytes = readFileSync(file)
  expect(bytes.toString('ascii', 1, 4)).toBe('PNG')
  expect(bytes.readUInt32BE(16)).toBe(width)
  return file
}

async function scan(page: Page, payload: string, titleId: string, title: string) {
  await page.bringToFront()
  await page.goto('/#/pages/scan/index')
  await page.getByTestId('scan-code').click()
  await page.getByTestId('scan-input').locator('input').fill(payload)
  await page.getByTestId('scan-submit').click()
  await expect(page.getByTestId(titleId)).toHaveText(title, { timeout: 20000 })
}

test('商品分享海报可预览、下载和返回分享', async ({ page }, info) => {
  test.setTimeout(140000)
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 820 })
    await page.goto('/#' + route)
    await page.getByTestId('mall-product-share').click()
    await page.screenshot({ path: info.outputPath('share-' + width + '.png') })
    await page.getByTestId('share-poster').click()
    const poster = page.getByTestId('poster-preview')
    await expect(poster).toBeVisible({ timeout: 20000 })
    const save = page.getByTestId('poster-save')
    await expect(save).toBeInViewport({ ratio: 1 })
    const box = await poster.boundingBox()
    expect(box!.height).toBeGreaterThan(130)
    expect(box!.width).toBeLessThan(width)
    await page.screenshot({ path: info.outputPath('preview-' + width + '.png') })
    const file = await png(page, info, 'poster-save', 'poster-' + width, 900)
    if (process.env.E2E_QR_PYTHON) expect(decode(file).endsWith(route)).toBe(true)
    expect(readFileSync(file).readUInt32BE(20)).toBeGreaterThan(708)
    await page.getByTestId('poster-back').click()
    await expect(page.getByTestId('share-copy')).toBeVisible()
    await page.getByTestId('share-close').click()
  }
})

test('商品图不可用时仍能下载可扫码的文字海报，图片恢复后可以重新生成', async ({ page }, info) => {
  let blockImages = true
  await page.route(/^https?:/, r => blockImages && r.request().resourceType() === 'image' ? r.abort() : r.continue())
  await page.goto('/#' + route)
  await page.getByTestId('mall-product-share').click()
  await page.getByTestId('share-poster').click()
  const modal = page.getByTestId('product-poster')
  await expect(modal).toContainText('已生成文字版')
  const file = await png(page, info, 'poster-save', 'no-cover', 900)
  expect(readFileSync(file).readUInt32BE(20)).toBe(708)
  if (process.env.E2E_QR_PYTHON) expect(decode(file).endsWith(route)).toBe(true)
  blockImages = false
  await modal.getByText('重新生成').click()
  await expect(modal).toContainText('保存后可分享')
  await expect(page.getByTestId('poster-preview')).toBeVisible()
})

test('首页扫码提示覆盖商品、店铺、活动和场馆，小屏仍可输入', async ({ page }, info) => {
  await page.goto('/#/pages/scan/index')
  await page.getByTestId('scan-code').click()
  await expect(page.getByTestId('scan-page')).toContainText('商品、店铺、活动和场馆')
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 820 })
    await expect(page.getByTestId('scan-input')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: info.outputPath('scan-' + width + '.png'), fullPage: true })
  }
})

test('工作台四类推广码的 PNG 反读后能从首页扫码页打开原对象', async ({ page, browser }, info) => {
  test.skip(!process.env.E2E_QR_PYTHON || !process.env.DEV_OPERATOR_PASSWORD, '需要隔离工作台和本地 PNG 解码器')
  test.setTimeout(160000)
  const desk = await browser.newPage({ viewport: { width: 1366, height: 896 } })
  const shop = await browser.newPage({ viewport: { width: 1366, height: 896 } })
  try {
    await desk.goto(testAdmin + '/catalog/products')
    await desk.locator('input[autocomplete="username"]').fill('dev-operator')
    await desk.locator('input[autocomplete="current-password"]').fill(process.env.DEV_OPERATOR_PASSWORD!)
    await desk.locator('form').getByRole('button', { name: '登录' }).click()
    await expect(desk).toHaveURL(url => url.pathname === '/catalog/products', { timeout: 20000 })
    await desk.getByPlaceholder('名称、品牌或型号').fill('编程机器人探索套装')
    await desk.getByRole('button', { name: '查询', exact: true }).click()

    for (const [kind, path, titleId] of [
      ['PRODUCT', '/catalog/products', 'mall-product-name'],
      ['ACTIVITY', '/activities', 'activity-detail-title'],
      ['VENUE', '/venues', 'venue-detail-name'],
      ['MERCHANT', '/workbench/merchant-profile', 'mall-merchant-name'],
    ]) {
      const admin = kind === 'MERCHANT' ? shop : desk
      await admin.bringToFront()
      if (kind === 'MERCHANT') await adminSignIn(shop, MERCHANT, path)
      else if (kind !== 'PRODUCT') await desk.goto(testAdmin + path)
      if (kind === 'PRODUCT') {
        await desk.route('**/api/v1/mall/products/' + product + '?*', r => r.fulfill({
          status: 404, json: { code: 'NOT_FOUND', message: '不可用', traceId: 'qr-test' },
        }), { times: 1 })
        await desk.getByRole('row').filter({ hasText: '编程机器人探索套装' }).getByTestId('qr-PRODUCT').first().click()
      } else await admin.getByTestId('qr-' + kind).first().click()
      const dialog = admin.getByTestId('promotion-dialog')
      const title = await dialog.locator('h3').innerText()
      if (kind === 'MERCHANT' || kind === 'PRODUCT') {
        await expect(dialog.locator('.el-cascader, img, [role=alert]').first()).toBeVisible()
        const field = dialog.locator('.el-cascader input:not([type=hidden])').first()
        if (await field.isVisible()) {
          await field.fill('东营')
          await admin.locator('.el-cascader__suggestion-item:visible').filter({ hasText: '东营' }).first().click()
        }
      }
      if (kind === 'PRODUCT') {
        await expect(dialog.getByRole('alert')).toContainText('暂未对外开放')
        await expect(admin.getByTestId('promotion-download')).toHaveCount(0)
        await dialog.getByRole('button', { name: '重试' }).click()
      }
      await expect(dialog.getByTestId('promotion-image')).toBeVisible()
      const file = await png(admin, info, 'promotion-download', kind, 1024)
      const text = decode(file)
      expect(text).toContain('&cityCode=')
      if (kind === 'PRODUCT') expect(text).toContain('productId=' + product)
      await admin.locator('.el-dialog:visible').screenshot({
        animations: 'disabled', path: info.outputPath('dialog-' + kind + '.png'),
      })
      await scan(page, text, titleId, title)
      await admin.getByRole('button', { name: '关闭', exact: true }).last().click()
    }
  } finally {
    await desk.close()
    await shop.close()
  }
})
