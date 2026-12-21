import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { field, openSignedIn, randomPhone, signUpByApi } from './support/account-fixtures'
import { acceptFixtureAgreements } from './support/consent'
import { testAdmin } from './support/test-stack'
import { API, CITY, offerId, psql } from './support/trade-fixtures'

test.use({ trace: 'off', actionTimeout: 15_000 })
const orders = API + '/api/v1/trade/orders'
const offer = offerId('101', '3')
const checkout = '/pages/cart/checkout?offerId=' + offer + '&quantity=1&cityCode=' + CITY

async function buy(page: Page, version: string) {
  await expect(page.getByTestId('checkout-payable')).toHaveText('¥1,380')
  await expect(page.getByTestId('checkout-agree')).toHaveCount(0)
  await expect(page.getByText(/交易协议/)).toHaveCount(0)
  const posting = page.waitForResponse(r => r.url() === orders && r.request().method() === 'POST')
  await page.getByTestId('checkout-submit').click()
  const response = await posting
  expect(response.status(), await response.text()).toBe(201)
  const data = response.request().postDataJSON()
  expect(data).not.toHaveProperty('agreementAccepted')
  expect(data).not.toHaveProperty('confirmedReturnRestrictionOfferIds')
  const key = response.request().headers()['idempotency-key']
  const { orderId } = await response.json()
  await expect(page.getByTestId('cashier-amount')).toHaveText('¥1,380')
  expect(psql("SELECT user_agreement_version FROM trade_order WHERE id='" + orderId + "'")).toBe(version)
  return { orderId, key, data }
}

test('普通商品首购和跨设备复购直接下单，其他账号不可复用确认', async ({ page, request }, info) => {
  const phone = randomPhone()
  const buyer = await signUpByApi(request, phone)
  const receipt = await acceptFixtureAgreements(request, buyer.headers)
  await openSignedIn(page, buyer.token, checkout)
  await expect(page.getByTestId('checkout-payable')).toHaveText('¥1,380')
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 800 })
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(page.getByTestId('checkout-submit')).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: info.outputPath('checkout-' + width + '.png') })
  }
  const first = await buy(page, receipt.userAgreementVersion)
  const other = await signUpByApi(request, randomPhone())
  const forged = await request.post(orders, { headers: { ...other.headers, 'Idempotency-Key': randomUUID() },
    data: { ...first.data, agreementAccepted: true } })
  expect(forged.status()).toBe(409)
  expect((await forged.json()).code).toBe('ACCOUNT_AGREEMENTS_REQUIRED')

  await openSignedIn(page, other.token, checkout)
  await page.getByTestId('checkout-submit').click()
  const consent = page.getByTestId('account-consent')
  await expect(consent).toContainText(receipt.userAgreementVersion)
  await consent.getByText('返回订单', { exact: true }).click()
  await expect(page.getByTestId('checkout-submit')).toBeVisible()
  const pending = await request.get(API + '/api/v1/account/agreement-consent', { headers: other.headers })
  expect((await pending.json()).acceptedAt).toBeNull()
  expect((await (await request.get(orders, { headers: other.headers })).json()).items).toHaveLength(0)

  const again = await signUpByApi(request, phone, 'iPhone 16')
  await openSignedIn(page, again.token, checkout)
  const second = await buy(page, receipt.userAgreementVersion)
  expect(first.orderId).not.toBe(second.orderId)
  const status = await request.get(API + '/api/v1/account/agreement-consent', { headers: again.headers })
  expect((await status.json()).acceptedAt).toEqual(receipt.acceptedAt)
})

test('运营并入旧交易章节并发布后，重放仍返回原订单，新单补确认且保留留言', async ({ page, request, context }) => {
  const password = process.env.DEV_OPERATOR_PASSWORD
  test.skip(!password || process.env.E2E_OPS_AGREEMENTS_TEST !== '1', '仅在独立协议验收库中发布')
  const buyer = await signUpByApi(request, randomPhone())
  const receipt = await acceptFixtureAgreements(request, buyer.headers)
  await openSignedIn(page, buyer.token, checkout)
  const first = await buy(page, receipt.userAgreementVersion)
  await openSignedIn(page, buyer.token, checkout)
  await field(page, 'checkout-note').fill('到店自提请留货')

  const base = API + '/api/v1/ops/agreements'
  const url = API + '/api/v1/platform/agreements/USER_AGREEMENT'
  const previous = await (await request.get(url)).json()
  const day = new Date(previous.publishedOn + 'T00:00:00Z')
  day.setUTCDate(day.getUTCDate() + 1)
  expect(day.getTime()).toBeLessThan(Date.now())
  const login = await request.post(API + '/api/v1/auth/login', { data: { loginName: 'dev-operator', password } })
  const headers = { Authorization: 'Bearer ' + (await login.json()).accessToken }
  const marker = randomUUID().slice(0, 8)
  const legacy = randomUUID()
  const version = 'QA-SHOP-' + marker
  const body = '样例交易条款 ' + marker
  // 模拟升级前已有的草稿，新后台不再创建独立交易协议。
  psql(`INSERT INTO platform_agreement(id,doc,version,title,draft_effective_on)
        VALUES ('${legacy}','TRADE_AGREEMENT','OLD-${marker}','待合并 ${marker}',CURRENT_DATE);
        INSERT INTO platform_agreement_section(agreement_id,position,title,body)
        VALUES ('${legacy}',1,'交易规则','${body}');`)
  const blocked = await request.post(base + '/' + legacy + '/publish', { headers, data: { revision: 0 } })
  expect(blocked.status()).toBe(400)
  const desk = await context.newPage()
  await desk.setViewportSize({ width: 1280, height: 900 })
  await desk.goto(testAdmin + '/content')
  await desk.locator('input[autocomplete=username]').fill('dev-operator')
  await desk.locator('input[autocomplete=current-password]').fill(password!)
  await desk.locator('form').getByRole('button', { name: '登录' }).click()
  await desk.getByRole('button', { name: '平台协议', exact: true }).click()
  await desk.getByRole('row').filter({ hasText: marker }).getByRole('button', { name: '预览', exact: true }).click()
  await desk.getByRole('button', { name: '并入用户协议草稿' }).click()
  const dialog = desk.getByRole('dialog', { name: '编辑协议草稿' })
  await dialog.getByLabel('版本号').fill(version)
  const date = dialog.getByPlaceholder('选择北京时间日期')
  await date.fill(day.toISOString().slice(0, 10))
  await date.press('Enter')
  const saving = desk.waitForResponse(r => r.url().endsWith('/ops/agreements') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: '保存草稿' }).click()
  const saved = await saving
  expect(saved.status()).toBe(201)
  const { document, sections } = await saved.json()
  expect(document).toMatchObject({ version, doc: 'USER_AGREEMENT', status: 'DRAFT' })
  expect(sections).toEqual([...previous.sections, { title: '交易规则', body }])
  expect(await (await request.get(url)).json()).toEqual(previous)
  await desk.close()
  const published = await request.post(base + '/' + document.id + '/publish', { headers, data: { revision: document.revision } })
  expect(published.status()).toBe(200)
  expect((await request.delete(base + '/' + legacy + '?revision=0', { headers })).ok()).toBe(true)
  const replay = await request.post(orders, {
    headers: { ...buyer.headers, 'Idempotency-Key': first.key }, data: first.data,
  })
  expect(replay.status()).toBe(200)
  expect((await replay.json()).orderId).toBe(first.orderId)

  await page.getByTestId('checkout-submit').click()
  const consent = page.getByTestId('account-consent')
  await expect(consent).toContainText(version)
  await consent.getByText(/《用户协议》/).click()
  await expect(page.getByText(body, { exact: true })).toBeVisible()
  await page.getByTestId('agreement-back').click()
  await page.getByTestId('account-consent-accept').click()
  await expect(field(page, 'checkout-note')).toHaveValue('到店自提请留货')
  const second = await buy(page, version)
  expect(second.orderId).not.toBe(first.orderId)
  expect(second.data.buyerNote).toBe('到店自提请留货')
})
