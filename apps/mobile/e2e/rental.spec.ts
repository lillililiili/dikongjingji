import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

import { testAdmin } from './support/test-stack'
import { BOARD_DIR, PLANNING } from './support/board-compare'
import {
  API,
  BUYER,
  CITY,
  MERCHANT,
  apiLogin,
  purchaseIdentity,
  databaseAvailable,
  devPassword,
  fakeWechatAvailable,
  fakeWechatPays,
  fakeWechatRefunds,
  latestRefundNo,
  offerId,
  openPaymentNo,
  psql,
  type Session,
} from './support/trade-fixtures'

// 设备租赁（F3，计划 §24）：商品详情“租赁询价” → 填写租赁询价单 → 租赁报价单（等报价）→ 商家报价、改价（没有商家页面，
// 用受权接口以 dev-merchant“示例机器人商家”操作）→ 过期的确认被拒后重读 → 确认合同 → 收银台 → 模拟微信付款 →
// 支付结果 → 租赁订单（待交接 → 商家录入交接 → 确认交接 → 使用中 → 商家录入归还 → 确认归还 → 已结束）→ 合同；
// 商家拒绝、关闭询价、交接前商家取消整单退款、不能在线收款的出租方、我的 → 租赁订单、需求与报价里的询价单。
// 真实后端和本机模拟微信。每条用例前后把 dev-customer 的询价单、租赁订单、合同、事件、RENTAL 交易订单和测试地址删掉。
const DOG_PRODUCT = 'c2000000-0000-4000-8000-000000000401'
// 示例机器人商家出租的巡检机器狗（¥380/天，能在线收款）；示例设备租赁商的同一款没有登记收款账户。
const DOG_OFFER = offerId('401', '1')
const UNPAID_OFFER = offerId('401', '6')
const DAILY = 38_000
const ADDRESS_DETAIL = 'E2E 租赁 东营港 示例港路 6 号'
const visualOutput = resolve(PLANNING, 'rental/visual')
const compareOutput = resolve(PLANNING, 'style-compare/rental')

const buyerId = () => `(SELECT id FROM identity_user WHERE login_name = '${BUYER}')`

/**
 * Removes what the tests made: every rental inquiry of the buyer with its quotes, orders, contracts,
 * records and events, the RENTAL trade orders behind them with payments and refunds, and the test
 * address. The trade orders are locked first so the timeout job skips them while they are deleted.
 */
function cleanup(): void {
  psql(`
    BEGIN;
    CREATE TEMP TABLE e2e_inquiries ON COMMIT DROP AS SELECT id FROM rental_inquiry WHERE account_id = ${buyerId()};
    CREATE TEMP TABLE e2e_orders ON COMMIT DROP AS
      SELECT trade_order_id AS id FROM rental_order WHERE inquiry_id IN (SELECT id FROM e2e_inquiries)
      UNION SELECT id FROM trade_order WHERE buyer_id = ${buyerId()} AND source = 'RENTAL';
    SELECT count(*) FROM (SELECT id FROM trade_order WHERE id IN (SELECT id FROM e2e_orders) FOR UPDATE) locked;
    DELETE FROM rental_order WHERE inquiry_id IN (SELECT id FROM e2e_inquiries);
    DELETE FROM rental_inquiry WHERE id IN (SELECT id FROM e2e_inquiries);
    DELETE FROM trade_channel_notification
      WHERE out_trade_no IN (SELECT out_trade_no FROM trade_payment WHERE order_id IN (SELECT id FROM e2e_orders))
         OR out_refund_no IN (SELECT out_refund_no FROM trade_refund WHERE order_id IN (SELECT id FROM e2e_orders));
    DELETE FROM trade_state_transition WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_refund WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_payment WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_order_delivery WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_order_line WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_order WHERE id IN (SELECT id FROM e2e_orders);
    DELETE FROM account_address WHERE owner_id = ${buyerId()} AND detail = '${ADDRESS_DETAIL}';
    COMMIT;
  `)
}

async function signIn(page: Page, session: Session): Promise<void> {
  await page.addInitScript((token) => {
    localStorage.setItem('inspection.accessToken', token)
  }, session.token)
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
}

async function tallShot(page: Page, path: string): Promise<void> {
  const viewport = page.viewportSize() as { width: number; height: number }
  await page.evaluate(() => window.scrollTo(0, 0))
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, height) })
  await page.waitForTimeout(200)
  await page.screenshot({ path })
  await page.setViewportSize(viewport)
}

// YYYY-MM-DD in Beijing, `days` from today.
function beijingDay(days: number): string {
  return new Date(Date.now() + 8 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10)
}

const monthDay = (date: string) => `${date.slice(5, 7)}/${date.slice(8, 10)}`

function orderIdFromUrl(page: Page): string {
  return new URL(page.url().replace('/#/', '/')).searchParams.get('orderId') as string
}

async function addAddress(request: APIRequestContext, session: Session): Promise<string> {
  const created = await request.post(`${API}/api/v1/account/addresses`, {
    headers: session.headers,
    data: { recipientName: '王女士', phone: '13800002026', cityCode: CITY, detail: ADDRESS_DETAIL, isDefault: true },
  })
  expect(created.status(), await created.text()).toBe(201)
  return (await created.json()).addressId
}

interface InquirySnapshot {
  inquiryId: string
  status: string
  version: number
  quote: { version: number; totalMinor: number } | null
  order: { rentalOrderId: string; tradeOrderId: string; status: string } | null
}

async function submitInquiry(
  request: APIRequestContext,
  session: Session,
  addressId: string,
  overrides: Record<string, unknown> = {},
): Promise<InquirySnapshot> {
  const response = await request.post(`${API}/api/v1/rental-inquiries`, {
    headers: { ...session.headers, 'Idempotency-Key': randomUUID() },
    data: {
      offerId: DOG_OFFER,
      quantity: 1,
      startDate: beijingDay(3),
      days: 4,
      handoverMode: 'DELIVERY',
      returnMode: 'COLLECT',
      addressId,
      note: null,
      ...overrides,
    },
  })
  expect(response.status(), await response.text()).toBe(201)
  return response.json()
}

async function readInquiry(request: APIRequestContext, session: Session, inquiryId: string): Promise<InquirySnapshot> {
  const response = await request.get(`${API}/api/v1/rental-inquiries/${inquiryId}`, { headers: session.headers })
  expect(response.ok()).toBe(true)
  return response.json()
}

async function merchantQuotes(
  request: APIRequestContext,
  merchant: Session,
  inquiryId: string,
  daily: number,
  overrides: Record<string, unknown> = {},
): Promise<InquirySnapshot> {
  const response = await request.put(`${API}/api/v1/provider/rental-inquiries/${inquiryId}/quote`, {
    headers: merchant.headers,
    data: {
      dailyRentMinor: daily,
      days: 4,
      quantity: 1,
      fees: [{ name: '送达与取回', note: '东营市内', amountMinor: 0 }, { name: '保险', note: null, amountMinor: 5000 }],
      scheduleAvailable: true,
      validUntil: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      terms: '押金：当前不在线收取，按合同约定。\n超期：超过到期日后按天计费，费率以合同为准。\n损坏处理：归还时核对交接记录。',
      ...overrides,
    },
  })
  expect(response.status(), await response.text()).toBe(200)
  return response.json()
}

async function merchantPost(request: APIRequestContext, merchant: Session, route: string, data: Record<string, unknown>): Promise<void> {
  const response = await request.post(`${API}/api/v1/provider/${route}`, { headers: merchant.headers, data })
  expect(response.status(), await response.text()).toBe(200)
}

// Quote, confirm and pay an inquiry by API: a rental order waiting for its handover.
async function paidOrder(
  request: APIRequestContext,
  buyer: Session,
  merchant: Session,
  addressId: string,
  returnMode: 'COLLECT' | 'DROP_OFF' = 'COLLECT',
): Promise<{ inquiryId: string; rentalOrderId: string; tradeOrderId: string }> {
  const inquiry = await submitInquiry(request, buyer, addressId, { returnMode })
  const quoted = await merchantQuotes(request, merchant, inquiry.inquiryId, DAILY)
  const confirmed = await request.post(`${API}/api/v1/rental-inquiries/${inquiry.inquiryId}/confirm`, {
    headers: { ...buyer.headers, 'If-Match': `"${quoted.version}"` },
    data: { quoteVersion: quoted.quote?.version, agreed: true },
  })
  expect(confirmed.status(), await confirmed.text()).toBe(200)
  const { rentalOrderId, tradeOrderId } = await confirmed.json()
  const launched = await request.post(`${API}/api/v1/trade/orders/${tradeOrderId}/payments`, {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
    data: { channel: 'WECHAT_APP' },
  })
  expect(launched.status()).toBe(200)
  await fakeWechatPays(request, openPaymentNo(tradeOrderId))
  await expect.poll(async () => (await readOrder(request, buyer, rentalOrderId)).status).toBe('AWAITING_HANDOVER')
  return { inquiryId: inquiry.inquiryId, rentalOrderId, tradeOrderId }
}

async function readOrder(request: APIRequestContext, session: Session, rentalOrderId: string): Promise<{ status: string; refund: { status: string } | null }> {
  const response = await request.get(`${API}/api/v1/rental-orders/${rentalOrderId}`, { headers: session.headers })
  expect(response.ok()).toBe(true)
  return response.json()
}

// uni-button shows as enabled to Playwright even when disabled, so the attribute is checked.
const confirmOn = (page: Page) => page.locator('[data-testid="rental-quote-confirm"]:not([disabled])')
const confirmOff = (page: Page) => page.locator('[data-testid="rental-quote-confirm"][disabled]')

test.describe('设备租赁', () => {
  let buyer: Session
  let merchant: Session
  let addressId: string
  let productName: string

  test.beforeAll(async ({ request }) => {
    test.skip(!databaseAvailable(), '开发数据库容器没有运行')
    const buyerSession = await apiLogin(request, BUYER)
    const merchantSession = await apiLogin(request, MERCHANT)
    test.skip(!buyerSession || !merchantSession, '本地后端没有开发账号（不是 dev 配置）')
    buyer = buyerSession as Session
    merchant = merchantSession as Session
    const detail = await request.get(`${API}/api/v1/mall/products/${DOG_PRODUCT}`, { params: { cityCode: CITY } })
    await expect(detail).toBeOK()
    const product = await detail.json()
    expect(product).toMatchObject({ productId: DOG_PRODUCT, name: expect.stringMatching(/\S/) })
    productName = product.name
  })

  test.beforeEach(async ({ request }) => {
    cleanup()
    addressId = await addAddress(request, buyer)
  })

  test.afterAll(() => {
    if (databaseAvailable()) cleanup()
  })

  // 通过工作台接口切换现有共享供给，保留原来的交付约定，验证后恢复。
  async function withDirectOffer(request: APIRequestContext, run: () => Promise<void>): Promise<void> {
    const password = process.env.DEV_OPERATOR_PASSWORD
    test.skip(!password, '切换测试供给需要独立测试栈的运营账号')
    const login = await request.post(`${API}/api/v1/auth/login`, { data: { loginName: 'dev-operator', password } })
    await expect(login).toBeOK()
    const ops = { headers: { Authorization: `Bearer ${(await login.json()).accessToken}` } }
    const url = `${API}/api/v1/ops/catalog/products/${DOG_PRODUCT}`
    const loadOffer = async () => {
      const detail = await request.get(url, { headers: ops.headers })
      await expect(detail).toBeOK()
      const { offers } = await detail.json()
      const offer = offers.find((item: { offerId: string }) => item.offerId === DOG_OFFER)
      expect(offer).toBeTruthy()
      const { merchantKind, cityCode, priceAmountMinor, priceUnit, rentalMode, stockQuantity, expressAvailable,
        shippingFeeMinor, pickupPoint, deliveryNote, shippingNote, fulfilledFrom, version } = offer
      return { merchantKind, cityCode, priceAmountMinor, priceUnit, rentalMode, stockQuantity, expressAvailable,
        shippingFeeMinor, pickupPoint, deliveryNote, shippingNote, fulfilledFrom, version }
    }
    const original = await loadOffer()
    const update = async (data: typeof original) => {
      const response = await request.put(`${url}/offers/${DOG_OFFER}`, { headers: ops.headers, data })
      expect(response.status(), await response.text()).toBe(200)
    }
    await update({ ...original, rentalMode: 'DIRECT', priceUnit: 'DAY', priceAmountMinor: DAILY,
      stockQuantity: 1, expressAvailable: true, shippingFeeMinor: 0 })
    try {
      expect((await loadOffer()).rentalMode).toBe('DIRECT')
      await run()
    } finally {
      await update({ ...original, version: (await loadOffer()).version })
    }
  }

  test('RENT-006 直接租赁按档期计价、确认合同、付款、交接和归还', async ({ page, request }) => {
    test.skip(!(await fakeWechatAvailable(request)), '本机模拟微信没有运行')
    await withDirectOffer(request, async () => {
      await signIn(page, buyer)
      await page.goto(`/#/pages/mall/product?productId=${DOG_PRODUCT}&cityCode=${CITY}`)
      await page.getByTestId(`mall-offer-${DOG_OFFER}`).click()
      const checkWidths = async (screen: string) => {
        for (const width of [320, 375, 430]) {
          await page.setViewportSize({ width, height: 840 })
          await assertNoHorizontalOverflow(page)
          await tallShot(page, test.info().outputPath(`direct-${screen}-${width}.png`))
        }
      }
      await expect(page.getByTestId('mall-product-primary')).toHaveText('立即租赁')
      await expect(page.getByTestId('mall-product-rental-steps')).toContainText('预留设备 30 分钟')
      await checkWidths('product')
      await page.getByTestId('mall-product-primary').click()
      const summary = page.getByTestId('direct-cost')
      await expect(summary).toContainText('可租 1 台')
      await expect(summary).toContainText('¥1,900')
      await expect(page.getByTestId('rental-record-notice')).toContainText('24 小时')
      await expect(page.getByTestId('rental-place-value')).toHaveText(ADDRESS_DETAIL)
      await page.getByTestId('direct-agree').click()
      await page.getByTestId('rental-qty-plus').click()
      await expect(summary).toContainText('仅余 1 台')
      await page.getByTestId('rental-qty-minus').click()
      await expect(summary).toContainText('可租 1 台')
      await expect(page.getByTestId('direct-agree')).toHaveAttribute('aria-checked', 'false')
      await checkWidths('form')
      await page.getByTestId('direct-agree').click()
      await page.getByTestId('rental-submit').click()
      await expect(page.getByTestId('cashier-rental-contract')).toContainText('共 5 天')
      const tradeOrderId = orderIdFromUrl(page)
      await page.getByTestId('cashier-pay').click()
      await expect(page.getByTestId('pay-result-failed')).toBeVisible({ timeout: 20_000 })
      await fakeWechatPays(request, openPaymentNo(tradeOrderId))
      await page.getByTestId('pay-result-refresh').click()
      await expect(page.getByTestId('pay-result-amount')).toHaveText('¥1,900')
      await page.getByTestId('pay-result-view-order').click()
      const order = page.getByTestId('rental-order')
      await expect(order).toHaveAttribute('data-status', 'AWAITING_HANDOVER')
      await expect(order).not.toContainText('待报价')
      await checkWidths('order')
      const id = new URL(page.url().replace('/#/', '/')).searchParams.get('rentalOrderId')
      for (const [action, pending, done] of [
        ['handover', 'HANDOVER_RECORDED', 'IN_USE'], ['return', 'RETURN_RECORDED', 'ENDED'],
      ]) {
        await merchantPost(request, merchant, `rental-orders/${id}/${action}`, { note: '设备及配件齐全' })
        await page.reload()
        await expect(order).toHaveAttribute('data-status', pending)
        await page.getByTestId('rental-order-action').click()
        await page.getByTestId('rental-confirm-go').click()
        await expect(order).toHaveAttribute('data-status', done)
      }
      await page.getByTestId('rental-order-contract').click()
      await expect(page.getByTestId('rental-contract-amount')).toHaveText('¥1,900')
      await expect(page.getByTestId('rental-contract-quote')).toHaveCount(0)
      await checkWidths('contract')
    })
  })

  test('RENT-009 直租交接手动确认，签收单核验后自动确认归还并释放设备', async ({ request, page }) => {
    test.skip(!process.env.DEV_OPERATOR_PASSWORD || !process.env.E2E_PG_DATABASE?.startsWith('inspection_e2e_'), '独立租赁测试库')
    test.setTimeout(180000)
    await withDirectOffer(request, async () => {
      const times = { offerId: DOG_OFFER, startDate: beijingDay(3), days: 5, quantity: 1 }
      const preview = async () => {
        const response = await request.get(API + '/api/v1/rental-orders/direct-preview', { headers: buyer.headers, params: times })
        await expect(response).toBeOK()
        return response.json()
      }
      const { previewToken } = await preview()
      const created = await request.post(API + '/api/v1/rental-orders/direct', {
        headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
        data: { ...times, addressId, handoverMode: 'DELIVERY', returnMode: 'COLLECT', agreed: true, previewToken },
      })
      await expect(created).toBeOK()
      const { rentalOrderId: id, tradeOrderId } = await created.json()
      const paid = await request.post(API + '/api/v1/trade/orders/' + tradeOrderId + '/payments', {
        headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: { channel: 'WECHAT_APP' },
      })
      await expect(paid).toBeOK()
      await fakeWechatPays(request, openPaymentNo(tradeOrderId))
      await expect.poll(async () => (await readOrder(request, buyer, id)).status).toBe('AWAITING_HANDOVER')
      const recordUrl = API + '/api/v1/provider/rental-orders/' + id
      const customerUrl = API + '/api/v1/rental-orders/' + id
      const recorded = await request.post(recordUrl + '/handover', { headers: merchant.headers, data: { note: '交接完好' } })
      await expect(recorded).toBeOK()
      const handover = (await recorded.json()).handoverRecord
      expect(handover.autoConfirmAt).toBeNull()
      const active = await request.post(customerUrl + '/handover-confirmation?revision=' + handover.revision, { headers: buyer.headers })
      await expect(active).toBeOK()
      expect((await active.json()).rentStartedAt).toBe(handover.occurredAt)
      const pickup = await request.post(customerUrl + '/return-appointments', {
        headers: buyer.headers, data: { pickupAt: beijingDay(1) + 'T14:00:00+08:00' },
      })
      await expect(pickup).toBeOK()
      const appointment = (await pickup.json()).returnPlan.appointment
      await expect(await request.post(recordUrl + '/return-appointments/' + appointment.appointmentId + '/confirm',
        { headers: merchant.headers })).toBeOK()
      expect((await preview()).availableQuantity).toBe(0)
      await page.setContent('<h2>本地直租归还签收测试</h2><p>设备、配件归还记录</p>')
      const image = await page.screenshot({ clip: { x: 0, y: 0, width: 310, height: 130 } })
      const data = { note: '如数收回', proof: 'data:image/png;base64,' + image.toString('base64') }
      const submitted = await request.post(recordUrl + '/return', { headers: merchant.headers, data })
      await expect(submitted).toBeOK()
      const back = (await submitted.json()).returnRecord
      expect(back.reviewState).toBe('PENDING')
      expect((await preview()).availableQuantity).toBe(0)
      const auth = await request.post(API + '/api/v1/auth/login', {
        data: { loginName: 'dev-operator', password: process.env.DEV_OPERATOR_PASSWORD },
      })
      await expect(auth).toBeOK()
      const review = API + '/api/v1/ops/rental-records/' + id + '/' + back.revision + '/review'
      const approval = { decision: 'VERIFY', reason: '核实归还单' }
      expect((await request.post(review, { headers: merchant.headers, data: approval })).status()).toBe(403)
      const checked = await request.post(review, {
        headers: { Authorization: 'Bearer ' + (await auth.json()).accessToken }, data: approval,
      })
      await expect(checked).toBeOK()
      expect(psql(`UPDATE rental_record SET recorded_at = now() - interval '25 hours', version=version+1
        WHERE order_id='${id}' AND revision='${back.revision}' AND review_state='VERIFIED' RETURNING kind;`)).toBe('RETURN')
      await expect.poll(async () => (await readOrder(request, buyer, id)).status, { timeout: 85000, intervals: [2000, 4000] }).toBe('ENDED')
      const ended = await (await request.get(customerUrl, { headers: buyer.headers })).json()
      expect(ended.returnRecord.confirmedVia).toBe('AUTO')
      expect(ended.endedAt).toBe(back.occurredAt)
      expect((await preview()).availableQuantity).toBe(1)
      expect(psql(`SELECT count(*) FROM rental_event WHERE order_id='${id}' AND event_type='RETURN_CONFIRMED'`)).toBe('1')
    })
  })

  test('RENT-010 询价提前预约、商家确认、站内信跳回订单、按时预约未取回和到店归还', async ({ request, page, browser }, info) => {
    test.skip(!process.env.E2E_PG_DATABASE?.startsWith('inspection_e2e_'), '仅隔离数据库')
    test.setTimeout(210_000)
    const ordersUrl = API + '/api/v1/rental-orders/'
    const merchantUrl = API + '/api/v1/provider/rental-orders'
    const device = { platform: 'ANDROID', pushClientId: 'rental-e2e-' + randomUUID() }
    const devices = API + '/api/v1/notifications/push-devices'
    const activeOrder = async (mode: 'COLLECT' | 'DROP_OFF') => {
      const { rentalOrderId: id } = await paidOrder(request, buyer, merchant, addressId, mode)
      await merchantPost(request, merchant, 'rental-orders/' + id + '/handover', { note: '交接完好' })
      await expect(await request.post(ordersUrl + id + '/handover-confirmation', { headers: buyer.headers })).toBeOK()
      return id
    }
    const tasks = async (returnTask: string) => {
      const res = await request.get(merchantUrl, { headers: merchant.headers, params: { returnTask, size: 50 } })
      await expect(res).toBeOK()
      return (await res.json()).items.map((item: { rentalOrderId: string }) => item.rentalOrderId)
    }
    const shiftEnd = (id: string, offset: number) => {
      const end = beijingDay(offset)
      expect(psql(`UPDATE rental_contract SET end_date='${end}',start_date=DATE '${end}'-days+1
        WHERE order_id='${id}' RETURNING order_id`)).toBe(id)
    }
    const desk = await browser.newPage({ viewport: { width: 1366, height: 950 } })
    await expect(await request.put(devices, { headers: buyer.headers, data: device })).toBeOK()
    try {
      const id = await activeOrder('COLLECT')
      const url = ordersUrl + id
      const visit = '/#/pages/rental/order?rentalOrderId=' + id
      const book = (pickupAt: string, previousId?: string) => request.post(url + '/return-appointments',
        { headers: buyer.headers, data: { pickupAt, previousId } })
      const confirm = (ref: string) => request.post(merchantUrl + '/' + id + '/return-appointments/' + ref + '/confirm',
        { headers: merchant.headers })
      const countEvent = (event: string) => psql(`SELECT count(*) FROM notification_message
        WHERE target_id='${id}' AND target_type='RENTAL_ORDER' AND event_code='${event}'`)
      await signIn(page, buyer)
      await page.setViewportSize({ width: 375, height: 820 })
      await page.goto(visit)
      await page.getByTestId('pickup-open').click()
      await page.getByTestId('pickup-submit').click()
      await expect(page.getByTestId('rental-return-plan')).toContainText('请选择上门日期和时间')
      await expect(page.getByTestId('rental-return-plan')).toContainText('138****2026')
      await page.getByTestId('pickup-time').click()
      await page.locator('.uni-picker-toggle .uni-picker-action-confirm').click()
      await expect(page.getByTestId('pickup-time')).toContainText('15:00')
      await expect(page.locator('.uni-picker-mask:visible')).toHaveCount(0)
      for (const width of [320, 375, 430]) {
        await page.setViewportSize({ width, height: 820 })
        await assertNoHorizontalOverflow(page)
        await page.getByTestId('rental-return-plan').screenshot({ path: info.outputPath('pickup-' + width + '.png') })
      }
      const posted = page.waitForResponse(r => r.url().endsWith('/return-appointments') && r.request().method() === 'POST')
      await page.getByTestId('pickup-submit').click()
      const saved = await posted
      expect(saved.status(), await saved.text()).toBe(200)
      const first = await saved.json()
      await expect(page.getByTestId('rental-pickup-status')).toContainText('待商家确认')
      const original = first.returnPlan.appointment
      expect((await book(beijingDay(10) + 'T15:00:00+08:00', original.appointmentId)).status()).toBe(400)
      const newTime = beijingDay(1) + 'T15:00:00+08:00'
      const revised = await book(newTime, original.appointmentId)
      await expect(revised).toBeOK()
      const current = (await revised.json()).returnPlan.appointment
      expect(current.firstRequestedAt).toBe(original.requestedAt)
      expect(current.appointmentId).not.toBe(original.appointmentId)
      const stale = await confirm(original.appointmentId)
      expect(stale.status()).toBe(412)
      expect((await stale.json()).code).toBe('RENTAL_VERSION_CONFLICT')
      expect((await (await book(newTime, original.appointmentId)).json()).returnPlan.appointment).toEqual(current)
      expect(await tasks('REQUESTED')).toContain(id)
      expect(await tasks('UPCOMING')).toContain(id)
      await desk.goto(testAdmin + '/login')
      await desk.getByLabel('用户名').fill(MERCHANT)
      await desk.locator('input[autocomplete=current-password]').fill(devPassword())
      await desk.locator('form').getByRole('button', { name: '登录' }).click()
      const card = desk.getByTestId('provider-todo-rentalPickupRequests')
      await expect(card).toContainText(/预约待确认.*[1-9]/)
      await card.click()
      const line = desk.getByRole('row').filter({ hasText: first.contract.contractNo }).filter({ hasText: '预约待确认' })
      await expect(line).toBeVisible()
      await desk.screenshot({ path: info.outputPath('returns.png'), animations: 'disabled' })
      await line.getByRole('button', { name: '查看' }).click()
      await expect(desk.getByTestId('merchant-return-plan')).toContainText('客户预约')
      await desk.getByTestId('merchant-return-plan').screenshot({ path: info.outputPath('merchant.png') })
      await desk.getByRole('button', { name: '确认上门时间' }).click()
      await desk.locator('.el-message-box').getByRole('button', { name: '确认上门', exact: true }).click()
      await expect(desk.getByTestId('merchant-return-plan')).toContainText('商家已确认')
      await expect(await confirm(current.appointmentId)).toBeOK()
      expect(countEvent('RENTAL_PICKUP_CONFIRMED')).toBe('1')
      expect(await tasks('REQUESTED')).not.toContain(id)
      await page.goto('/#/pages/message/index')
      const notice = page.locator('.message-center__item').filter({ hasText: '商家已确认上门取回' }).first()
      await expect(notice).toBeVisible()
      await notice.click()
      await expect(page).toHaveURL(new RegExp(id))
      await expect(page.getByTestId('rental-pickup-status')).toContainText('已确认上门')

      const store = await activeOrder('DROP_OFF')
      shiftEnd(store, 0)
      shiftEnd(id, 0)
      expect(await tasks('COLLECT')).toContain(id)
      expect(await tasks('STORE')).toContain(store)
      expect(await tasks('COLLECT')).not.toContain(store)
      expect((await request.post(ordersUrl + store + '/return-appointments', {
        headers: buyer.headers, data: { pickupAt: newTime },
      })).status()).toBe(409)
      await page.goto('/#/pages/rental/order?rentalOrderId=' + store)
      // 只改变 H5 的 hash 参数不会重新触发 uni-app 的 onLoad，用独立深链接重新进入。
      await page.reload()
      await expect(page.getByTestId('rental-store-chat')).toBeVisible()
      await expect(page.getByTestId('pickup-open')).toHaveCount(0)
      await merchantPost(request, merchant, 'rental-orders/' + store + '/return', { note: '到店归还' })
      expect(await tasks('STORE')).not.toContain(store)
      // 仅隔离单模拟商家未按当天预约上门。保留真实的定时扫描与站内信、开发推送投递。
      shiftEnd(id, -1)
      psql(`UPDATE rental_return_appointment SET requested_at=now()-interval '3 days',
        pickup_at=now()-interval '1 day',confirmed_at=now()-interval '2 days'
        WHERE order_id='${id}' AND superseded_at IS NULL`)
      expect(await tasks('OVERDUE')).toContain(id)
      await page.goto(visit)
      await page.reload()
      await expect(page.getByTestId('rental-return-plan')).toContainText('你已按时预约')
      await expect(page.getByTestId('rental-pickup-status')).toContainText('已过预约时间')
      await expect(page.getByTestId('pickup-open')).toContainText('重新预约归还')
      if (new Date(Date.now() + 8 * 3600000).getUTCHours() >= 9) {
        // 同一轮检查直达不同阶段的短租订单，不能补发已过阶段，也不能给已录入归还的门店单再发提醒。
        const inTwoDays = await activeOrder('COLLECT')
        const tomorrow = await activeOrder('DROP_OFF')
        const today = await activeOrder('COLLECT')
        const storeNotices = () => psql(`SELECT count(*) FROM notification_message WHERE target_id='${store}'`)
        const before = storeNotices()
        shiftEnd(inTwoDays, 2)
        shiftEnd(tomorrow, 1)
        // 时间已过去的预约不能在「待确认」里要求商家确认，仍应保留当天待取回任务。
        const missed = await request.post(ordersUrl + today + '/return-appointments', {
          headers: buyer.headers, data: { pickupAt: newTime },
        })
        await expect(missed).toBeOK()
        const missedId = (await missed.json()).returnPlan.appointment.appointmentId
        psql(`UPDATE rental_return_appointment SET requested_at=now()-interval '1 hour',
          pickup_at=now()-interval '1 minute' WHERE id='${missedId}'`)
        shiftEnd(today, 0)
        expect(await tasks('REQUESTED')).not.toContain(today)
        expect(await tasks('COLLECT')).toContain(today)
        expect((await request.post(merchantUrl + '/' + today + '/return-appointments/' + missedId + '/confirm',
          { headers: merchant.headers })).status()).toBe(409)
        await expect.poll(() => psql(`SELECT string_agg(event_code,',' ORDER BY event_code) FROM notification_message
          WHERE target_type='RENTAL_ORDER' AND target_id IN ('${inTwoDays}','${tomorrow}','${today}')`),
        { timeout: 85_000, intervals: [2500, 4000] }).toBe('RENTAL_RETURN_TODAY,RENTAL_RETURN_TOMORROW,RENTAL_RETURN_TWO_DAYS')
        expect(countEvent('RENTAL_RETURN_OVERDUE')).toBe('1')
        expect(storeNotices()).toBe(before)
        await expect.poll(() => psql(`SELECT count(*) FROM notification_push_fake_delivery
          WHERE target_id='${id}' AND title LIKE '已过归还日%' AND target_type='RENTAL_ORDER'`)).not.toBe('0')
        await page.goto('/#/pages/message/index')
        await expect(page.locator('.message-center__item').filter({ hasText: '请核实取回进度' }).first()).toBeVisible()
        await page.screenshot({ path: info.outputPath('reminder.png') })
      }
      const again = await book(newTime, current.appointmentId)
      await expect(again).toBeOK()
      const reopened = (await again.json()).returnPlan.appointment
      expect(reopened.appointmentId).not.toBe(current.appointmentId)
      expect(reopened.requestedOnTime).toBe(true)
      expect(reopened.confirmedAt).toBeNull()
      expect(await tasks('REQUESTED')).toContain(id)
      await expect(await confirm(reopened.appointmentId)).toBeOK()
      await merchantPost(request, merchant, 'rental-orders/' + id + '/return', { note: '上门取回' })
      expect(await tasks('OVERDUE')).not.toContain(id)
      expect((await book(newTime)).status()).toBe(409)
    } finally {
      await desk.close()
      await request.post(devices + '/unregister', { headers: buyer.headers, data: device })
    }
  })

  test('RENT-007 直接租赁并发抢最后一台、重复提交、取消释放和询价隔离', async ({ request }) => {
    await withDirectOffer(request, async () => {
      const preview = async (offset: number) => {
        const response = await request.get(`${API}/api/v1/rental-orders/direct-preview`, {
          headers: buyer.headers, params: { offerId: DOG_OFFER, startDate: beijingDay(offset), days: 5, quantity: 1 },
        })
        await expect(response).toBeOK()
        return response.json()
      }
      const { previewToken } = await preview(3)
      const submit = (key: string) => request.post(`${API}/api/v1/rental-orders/direct`, {
        headers: { ...buyer.headers, 'Idempotency-Key': key },
        data: { offerId: DOG_OFFER, startDate: beijingDay(3), days: 5, quantity: 1, addressId, note: null,
          handoverMode: 'DELIVERY', returnMode: 'COLLECT', agreed: true, previewToken },
      })
      const keys = [randomUUID(), randomUUID()]
      const attempts = await Promise.all(keys.map(submit))
      expect(attempts.map((r) => r.status()).sort()).toEqual([200, 409])
      const first = attempts.findIndex((r) => r.ok())
      const created = await attempts[first].json()
      expect(await (await submit(keys[first])).json()).toEqual(created)
      expect((await preview(7)).availableQuantity).toBe(0)
      expect((await preview(8)).availableQuantity).toBe(1)
      const trade = `${API}/api/v1/trade/orders/${created.tradeOrderId}`
      const { version } = await (await request.get(trade, { headers: buyer.headers })).json()
      const close = await request.post(`${trade}/cancel`, {
        headers: { ...buyer.headers, 'If-Match': `"${version}"`, 'Idempotency-Key': randomUUID() },
      })
      await expect(close).toBeOK()
      expect((await preview(3)).availableQuantity).toBe(1)
      const inquiries = await request.get(`${API}/api/v1/rental-inquiries`, { headers: buyer.headers })
      await expect(inquiries).toBeOK()
      expect((await inquiries.json()).items).toEqual([])
    })
  })

  test('RENT-001 商品详情 → 询价单 → 等报价 → 商家报价、改价（过期的确认被拒后重读）→ 确认合同 → 付租金 → 交接 → 归还 → 合同', async ({ page, request }) => {
    test.setTimeout(180_000)
    test.skip(!(await fakeWechatAvailable(request)), '本机模拟微信没有运行（FAKE_WECHAT=1）')
    await signIn(page, buyer)

    // 商品详情：选能在线收款的商家，“租赁询价”进询价单。
    await page.goto(`/#/pages/mall/product?productId=${DOG_PRODUCT}&cityCode=${CITY}`)
    await expect(page.getByTestId('mall-product-name')).toHaveText(productName)
    await page.getByTestId(`mall-offer-${DOG_OFFER}`).click()
    await expect(page.getByTestId('mall-product-primary')).toHaveText('租赁询价')
    await expect(page.getByTestId('mall-product-rental-steps')).toContainText('所选日期能否提供足够的设备')
    await page.getByTestId('mall-product-primary').click()

    // 填写租赁询价单：设备、台数、起租日和天数、参考租金、地点、交接和归还、身份、说明。
    await expect(page.getByTestId('rental-inquiry-name')).toHaveText(productName)
    await expect(page.getByTestId('rental-inquiry-merchant')).toHaveText('出租方 示例机器人商家')
    await expect(page.getByTestId('rental-inquiry-price')).toHaveText('¥380/天 起')
    await page.getByTestId('rental-qty-plus').click()
    await expect(page.getByTestId('rental-qty')).toHaveText('2')
    await page.getByTestId('rental-qty-minus').click()
    await expect(page.getByTestId('rental-qty')).toHaveText('1')
    await page.getByTestId('rental-days-3').click()
    await page.getByTestId('rental-days-plus').click()
    await expect(page.getByTestId('rental-days')).toHaveText('4')
    await expect(page.getByTestId('rental-days-total')).toHaveText('共 4 天')
    await expect(page.getByTestId('rental-reference-formula')).toHaveText('¥380 × 4 天 × 1 台')
    await expect(page.getByTestId('rental-reference-amount')).toHaveText('¥1,520 起')

    const start = beijingDay(3)
    await page.getByTestId('rental-start').click()
    await expect(page.getByTestId('rental-start-sheet')).toBeVisible()
    // The sheet starts tomorrow: today is not offered.
    await expect(page.getByTestId(`rental-start-${beijingDay(0)}`)).toHaveCount(0)
    await page.getByTestId(`rental-start-${start}`).click()
    await expect(page.getByTestId('rental-start-value')).toContainText(monthDay(start))
    await expect(page.getByTestId('rental-end')).toContainText(monthDay(beijingDay(6)))

    await expect(page.getByTestId('rental-place-value')).toHaveText(ADDRESS_DETAIL)
    await expect(page.getByTestId('rental-contact')).toHaveText('王女士')
    await expect(page.getByTestId('rental-phone')).toHaveText('138****2026')
    await page.getByTestId('rental-handover-pickup').click()
    await expect(page.getByTestId('rental-handover-note')).toContainText('示例机器人商家 东营仓取机')
    await page.getByTestId('rental-handover-delivery').click()
    await expect(page.getByTestId('rental-return-collect')).toHaveAttribute('aria-checked', 'true')
    const actor = await purchaseIdentity(request, buyer)
    await expect(page.getByTestId('rental-lessee')).toContainText(actor.enterpriseName
      ? `${actor.enterpriseName}（经办人 ${actor.displayName}）` : actor.displayName)
    await page.getByTestId('rental-note').locator('textarea').fill('夜间巡逻，需要现场讲解')
    await expect(page.getByTestId('rental-inquiry')).toContainText('提交询价不产生费用，确认合同后才付款')
    await expect(page.getByTestId('rental-inquiry')).toContainText('押金和赔付以合同约定为准')

    await page.getByTestId('rental-submit').click()

    // 租赁报价单：还没报价。
    await expect(page.getByTestId('rental-quote')).toHaveAttribute('data-frame', 'WAITING')
    await expect(page.getByTestId('rental-header-badge')).toHaveText(actor.badge)
    await expect(page.getByTestId('rental-quote-status')).toContainText('等待商家报价')
    await expect(page.getByTestId('rental-quote-row-period')).toHaveText(`${monthDay(start)}–${monthDay(beijingDay(6))} · 共 4 天`)
    await expect(page.getByTestId('rental-quote-row-note')).toHaveText('夜间巡逻，需要现场讲解')
    await expect(page.getByTestId('rental-quote-waiting')).toHaveText('等待商家报价')
    const inquiryId = new URL(page.url().replace('/#/', '/')).searchParams.get('inquiryId') as string
    const sent = await readInquiry(request, buyer, inquiryId)
    expect(sent).toMatchObject({ status: 'PENDING', quote: null })

    // 商家报价：日租金 ¥380 × 4 天 + 保险 ¥50，送达取回含。
    await merchantQuotes(request, merchant, inquiryId, DAILY)
    await page.reload()
    await expect(page.getByTestId('rental-quote')).toHaveAttribute('data-frame', 'OPEN')
    await expect(page.getByTestId('rental-quote-chip')).toHaveText('待确认')
    await expect(page.getByTestId('rental-quote-version')).toContainText('v1')
    await expect(page.getByTestId('rental-quote-line-rent')).toContainText('4 天 × ¥380 × 1 台')
    await expect(page.getByTestId('rental-quote-line-rent')).toContainText('¥1,520')
    await expect(page.getByTestId('rental-quote-line-fee-送达与取回')).toContainText('含')
    await expect(page.getByTestId('rental-quote-line-fee-保险')).toContainText('¥50')
    await expect(page.getByTestId('rental-quote-total')).toHaveText('¥1,570')
    await expect(page.getByTestId('rental-quote-schedule')).toHaveText('可以出租')
    await expect(page.getByTestId('rental-quote-terms')).toContainText('当前不在线收取')
    await expect(page.getByTestId('rental-record-notice')).toContainText('24 小时')
    await expect(page.getByTestId('rental-quote-pay-state')).toHaveText('合同确认后一次付清')
    await expect(confirmOff(page)).toHaveText('确认合同并支付 ¥1,570')

    // 商家在页面打开时改价：确认 v1 被拒，页面重读到 v2 并说明，勾选要重新做。
    await merchantQuotes(request, merchant, inquiryId, 36_000)
    await page.getByTestId('rental-quote-agree').click()
    const refused = page.waitForResponse((response) => response.url().endsWith('/confirm'))
    await confirmOn(page).click()
    expect([409, 412]).toContain((await refused).status())
    await expect(page.getByTestId('rental-quote-notice')).toContainText('已刷新')
    await expect(page.getByTestId('rental-quote-version')).toContainText('v2')
    await expect(page.getByTestId('rental-quote-total')).toHaveText('¥1,490')
    await expect(page.getByTestId('rental-quote-agree')).toHaveAttribute('aria-checked', 'false')
    await expect(confirmOff(page)).toHaveCount(1)

    // 确认合同并支付 → 收银台。
    await page.getByTestId('rental-quote-agree').click()
    await confirmOn(page).click()
    await expect(page.getByTestId('cashier')).toBeVisible()
    await expect(page.getByTestId('cashier-amount')).toHaveText('¥1,490')
    await expect(page.getByTestId('cashier-due-note')).toHaveText('租金 · 合同确认后一次付清')
    await expect(page.getByTestId('cashier-countdown')).toHaveText(/^剩余支付时间 (30:00|2\d:\d\d) · 超时订单自动关闭$/)
    await expect(page.getByTestId('cashier-payee')).toHaveText('示例机器人商家')
    // 画板 CashierRental：租赁合同、收款方（经平台支付渠道）、付款节点。
    await expect(page.getByTestId('cashier-rental-contract')).toContainText(`${productName} ×1 · `)
    await expect(page.getByTestId('cashier-rental-contract')).toContainText('共 4 天')
    await expect(page.getByTestId('cashier-rental-node')).toHaveText('租金 ¥1,490 · 合同确认后一次付清')
    await expect(page.getByTestId('cashier-order-no')).toHaveText(/^RO\d{16}$/)
    const tradeOrderId = orderIdFromUrl(page)

    // H5 调不起微信：结果页由服务端查单，没付款就是“支付失败”；模拟微信付款后刷新。
    await page.getByTestId('cashier-pay').click()
    await expect(page.getByTestId('pay-result-failed')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('pay-result-failed')).toContainText('租金仍为待支付，超时订单自动关闭')
    await fakeWechatPays(request, openPaymentNo(tradeOrderId))
    await page.getByTestId('pay-result-refresh').click()
    await expect(page.getByTestId('pay-result-paid-title')).toHaveText('租金已支付')
    await expect(page.getByTestId('pay-result-amount')).toHaveText('¥1,490')
    await expect(page.getByTestId('pay-result-view-order')).toHaveText('查看租赁订单')
    await page.getByTestId('pay-result-view-order').click()

    // 租赁订单：待交接，费用约定，交接和归还都还没开始。
    const order = page.getByTestId('rental-order')
    await expect(order).toHaveAttribute('data-status', 'AWAITING_HANDOVER')
    await expect(page.getByTestId('rental-order-title')).toHaveText('待交接 · 商家准备设备')
    await expect(page.getByTestId('rental-order-total')).toHaveText('¥1,490')
    await expect(page.getByTestId('rental-order-fee-rent')).toContainText('已支付')
    await expect(page.getByTestId('rental-order-fee-deposit')).toContainText('不在线收取，按合同约定')
    await expect(page.getByTestId('rental-order-fee-extra')).toContainText('没有发生')
    await expect(page.getByTestId('rental-order-fee-extra')).toContainText('¥0')
    await expect(page.getByTestId('rental-order-handover-tag')).toHaveText('未开始')
    await expect(page.getByTestId('rental-order-action')).toHaveCount(0)
    const rentalOrderId = new URL(page.url().replace('/#/', '/')).searchParams.get('rentalOrderId') as string

    // 商家录入交接 → 待你确认 → 确认交接 → 使用中。
    await merchantPost(request, merchant, `rental-orders/${rentalOrderId}/handover`, { note: '编号 DOG-0118，配件齐全，外观无损伤' })
    await page.reload()
    await expect(order).toHaveAttribute('data-status', 'HANDOVER_RECORDED')
    await expect(page.getByTestId('rental-order-title')).toHaveText('待交接 · 请核对交接记录')
    await expect(page.getByTestId('rental-order-handover-tag')).toHaveText('待你确认')
    await expect(page.getByTestId('rental-order-handover')).toContainText('编号 DOG-0118')
    await page.getByTestId('rental-order-action').click()
    await expect(page.getByTestId('rental-confirm')).toContainText('确认后从以上交接时间起计租')
    await expect(page.getByTestId('rental-confirm-rows')).toContainText('编号 DOG-0118')
    await page.getByTestId('rental-confirm-go').click()
    await expect(order).toHaveAttribute('data-status', 'IN_USE')
    await expect(page.getByTestId('rental-order-title')).toHaveText(/^使用中 · /)
    await expect(page.getByTestId('rental-order-handover-tag')).toHaveText('双方已确认')

    // 商家录入归还 → 确认归还 → 已结束。
    await merchantPost(request, merchant, `rental-orders/${rentalOrderId}/return`, { note: '配件齐全，与交接记录一致，无新增损伤' })
    await page.reload()
    await expect(order).toHaveAttribute('data-status', 'RETURN_RECORDED')
    await expect(page.getByTestId('rental-order-return-tag')).toHaveText('待你确认')
    await expect(page.getByTestId('rental-order-action')).toHaveText('确认归还')
    await page.getByTestId('rental-order-action').click()
    await page.getByTestId('rental-confirm-go').click()
    await expect(order).toHaveAttribute('data-status', 'ENDED')
    await expect(page.getByTestId('rental-order-title')).toHaveText('已结束')
    await expect(page.getByTestId('rental-order-return-tag')).toHaveText('双方已确认')
    await expect(page.getByTestId('rental-order-action')).toHaveText('再次租赁')

    // 合同：只读，编号、金额、签约主体、条款；没有下载。
    await page.getByTestId('rental-order-contract').click()
    await expect(page.getByTestId('rental-contract-name')).toHaveText(`${productName}租赁合同`)
    await expect(page.getByTestId('rental-contract-tag')).toHaveText('已履行完毕')
    await expect(page.getByTestId('rental-contract-no')).toHaveText(/^RC\d{14}$/)
    await expect(page.getByTestId('rental-contract-amount')).toHaveText('¥1,490')
    await expect(page.getByTestId('rental-contract-parties')).toContainText(`甲方${actor.enterpriseName ?? actor.displayName}`)
    await expect(page.getByTestId('rental-contract-parties')).toContainText('示例机器人商家（出租方）')
    await expect(page.getByTestId('rental-contract-terms')).toContainText('当前不在线收取')
    await expect(page.getByTestId('rental-contract-files')).toContainText('暂不提供在线下载')
    await expect(page.getByText('下载合同')).toHaveCount(0)
    await page.getByTestId('rental-contract-order').click()
    await expect(order).toHaveAttribute('data-status', 'ENDED')

    // 再次租赁 → 商品详情。
    await page.getByTestId('rental-order-action').click()
    await expect(page.getByTestId('mall-product-name')).toHaveText(productName)

    // 需求与报价里的询价单：已确认，能看报价和订单。
    await page.goto('/?n=list#/pages/mine/demands')
    const card = page.getByTestId(`rental-inquiry-card-${inquiryId}`)
    await expect(card.getByTestId('rental-inquiry-card-status')).toHaveText('已确认')
    await expect(card.getByTestId('rental-inquiry-card-line')).toHaveText('已确认合同 · ¥1,490')
    await expect(card).toContainText(`${productName} 租赁询价`)
    await expect(card).toContainText('询价单')
    await card.getByTestId(`rental-inquiry-card-order-${inquiryId}`).click()
    await expect(order).toHaveAttribute('data-status', 'ENDED')
  })

  test('RENT-002 商家拒绝后重新询价；报价单和列表里都能关闭询价', async ({ page, request }) => {
    const declined = await submitInquiry(request, buyer, addressId)
    await merchantPost(request, merchant, `rental-inquiries/${declined.inquiryId}/decline`, { reason: '这几天设备已排满' })
    await signIn(page, buyer)

    await page.goto(`/#/pages/rental/quote?inquiryId=${declined.inquiryId}`)
    await expect(page.getByTestId('rental-quote')).toHaveAttribute('data-frame', 'DECLINED')
    await expect(page.getByTestId('rental-quote-status')).toContainText('商家已拒绝')
    await expect(page.getByTestId('rental-quote-status')).toContainText('这几天设备已排满')
    await expect(page.getByTestId('rental-quote-close')).toHaveCount(0)
    await page.getByTestId('rental-quote-reinquire').click()
    await expect(page.getByTestId('rental-inquiry-name')).toHaveText(productName)
    await expect(page.getByTestId('rental-inquiry-merchant')).toHaveText('出租方 示例机器人商家')

    // 关闭询价后原报价失效。
    const quoted = await submitInquiry(request, buyer, addressId)
    await merchantQuotes(request, merchant, quoted.inquiryId, DAILY)
    await page.goto(`/?n=quoted#/pages/rental/quote?inquiryId=${quoted.inquiryId}`)
    await expect(page.getByTestId('rental-quote')).toHaveAttribute('data-frame', 'OPEN')
    await page.getByTestId('rental-quote-close').click()
    await expect(page.getByTestId('rental-confirm')).toContainText('关闭后这份报价失效。如需租用，请重新询价。')
    await page.getByTestId('rental-confirm-keep').click()
    await expect(page.getByTestId('rental-confirm')).toHaveCount(0)
    await page.getByTestId('rental-quote-close').click()
    await page.getByTestId('rental-confirm-go').click()
    await expect(page.getByTestId('rental-quote')).toHaveAttribute('data-frame', 'CLOSED')
    await expect(page.getByTestId('rental-quote-status')).toContainText('询价已关闭')
    expect((await readInquiry(request, buyer, quoted.inquiryId)).status).toBe('CLOSED')

    // 需求与报价：待报价的询价单能直接关闭，筛选按状态归类。
    const pending = await submitInquiry(request, buyer, addressId)
    await page.goto('/?n=list#/pages/mine/demands')
    const card = page.getByTestId(`rental-inquiry-card-${pending.inquiryId}`)
    await expect(card.getByTestId('rental-inquiry-card-status')).toHaveText('待报价')
    await expect(card.getByTestId('rental-inquiry-card-line')).toContainText('等待 示例机器人商家 报价')
    await expect(page.getByTestId(`rental-inquiry-card-${declined.inquiryId}`).getByTestId('rental-inquiry-card-line'))
      .toHaveText('商家已拒绝：这几天设备已排满')
    await card.getByTestId(`rental-inquiry-card-close-${pending.inquiryId}`).click()
    await expect(page.getByTestId('demand-confirm')).toContainText('关闭后商家不再报价')
    await page.getByTestId('demand-confirm-go').click()
    await expect(card.getByTestId('rental-inquiry-card-status')).toHaveText('已关闭')
    await expect(card.getByTestId('rental-inquiry-card-line')).toHaveText('你已关闭这份询价')

    await page.getByTestId('demand-filter-open').click()
    await expect(page.locator('[data-testid^="rental-inquiry-card-"][data-status]')).toHaveCount(0)
    await page.getByTestId('demand-filter-closed').click()
    await expect(page.locator('[data-testid^="rental-inquiry-card-"][data-status]')).toHaveCount(3)
    await card.getByTestId(`rental-inquiry-card-reinquire-${pending.inquiryId}`).click()
    await expect(page.getByTestId('rental-inquiry-name')).toHaveText(productName)
  })

  test('RENT-003 不能在线收款的出租方：打开就说明原因（商品详情 1.2.0 起告诉页面）、不能提交；登录前先去登录', async ({ page }) => {
    await page.goto(`/#/pages/rental/inquiry?offerId=${UNPAID_OFFER}&productId=${DOG_PRODUCT}&cityCode=${CITY}`)
    await expect(page).toHaveURL(/pages\/service\/inspection\/login/)

    await signIn(page, buyer)
    await page.goto(`/?n=unpaid#/pages/rental/inquiry?offerId=${UNPAID_OFFER}&productId=${DOG_PRODUCT}&cityCode=${CITY}`)
    await expect(page.getByTestId('rental-inquiry-merchant')).toHaveText('出租方 示例设备租赁商')
    await expect(page.getByTestId('rental-inquiry-unpaid')).toHaveText('暂未开通在线支付')
    await expect(page.getByTestId('rental-blocked')).toContainText('还没有开通在线收款')
    await page.getByTestId('rental-submit').click()
    await expect(page.locator('[data-testid="rental-submit"][disabled]')).toHaveCount(1)

    // 一个不出租的商品：如实说明，能回商城。
    await page.goto(`/?n=missing#/pages/rental/inquiry?offerId=${DOG_OFFER}&productId=c2000000-0000-4000-8000-000000000101&cityCode=${CITY}`)
    await expect(page.getByTestId('rental-inquiry-missing')).toContainText('这件设备已下架或本城暂不出租')
  })

  test('RENT-004 交接前商家取消：订单显示整单退款，退款到账后显示已退款', async ({ page, request }) => {
    test.skip(!(await fakeWechatAvailable(request)), '本机模拟微信没有运行（FAKE_WECHAT=1）')
    const { rentalOrderId, tradeOrderId } = await paidOrder(request, buyer, merchant, addressId)
    await merchantPost(request, merchant, `rental-orders/${rentalOrderId}/cancel`, { reason: '设备临时检修' })
    await signIn(page, buyer)

    await page.goto(`/#/pages/rental/order?rentalOrderId=${rentalOrderId}`)
    await expect(page.getByTestId('rental-order')).toHaveAttribute('data-status', 'CANCELLED')
    await expect(page.getByTestId('rental-order-title')).toHaveText('已取消 · 租金原路退回')
    await expect(page.getByTestId('rental-order-text')).toContainText('设备临时检修')
    await expect(page.getByTestId('rental-order-refund-text')).toHaveText(/^退款中 ¥1,570$/)

    await fakeWechatRefunds(request, latestRefundNo(tradeOrderId))
    await expect.poll(async () => (await readOrder(request, buyer, rentalOrderId)).refund?.status).toBe('SUCCEEDED')
    await page.reload()
    await expect(page.getByTestId('rental-order-refund-text')).toHaveText('已退款 ¥1,570')
    await expect(page.getByTestId('rental-order-action')).toHaveText('再次租赁')
  })

  test('RENT-005 我的 → 租赁订单：入口、状态页签、待付款去付款', async ({ page, request }) => {
    test.skip(!(await fakeWechatAvailable(request)), '本机模拟微信没有运行（FAKE_WECHAT=1）')
    const paid = await paidOrder(request, buyer, merchant, addressId)
    // A second contract left unpaid.
    const unpaidInquiry = await submitInquiry(request, buyer, addressId, { startDate: beijingDay(5) })
    const quoted = await merchantQuotes(request, merchant, unpaidInquiry.inquiryId, DAILY)
    const confirmed = await request.post(`${API}/api/v1/rental-inquiries/${unpaidInquiry.inquiryId}/confirm`, {
      headers: { ...buyer.headers, 'If-Match': `"${quoted.version}"` },
      data: { quoteVersion: quoted.quote?.version, agreed: true },
    })
    expect(confirmed.status()).toBe(200)
    const unpaid = await confirmed.json()
    await signIn(page, buyer)

    await page.goto('/#/pages/mine/index')
    await page.getByTestId('mine-link-rental_orders').click()
    await expect(page.getByTestId('rental-orders')).toBeVisible()
    await expect(page.locator('[data-testid^="rental-order-card-"][data-status]')).toHaveCount(2)
    const unpaidCard = page.getByTestId(`rental-order-card-${unpaid.rentalOrderId}`)
    await expect(unpaidCard.getByTestId('rental-order-card-status')).toHaveText('待付款')

    await page.getByTestId('rental-orders-tab-to_handover').click()
    await expect(page.locator('[data-testid^="rental-order-card-"][data-status]')).toHaveCount(1)
    await expect(page.getByTestId(`rental-order-card-${paid.rentalOrderId}`).getByTestId('rental-order-card-status')).toHaveText('待交接')
    await page.getByTestId('rental-orders-tab-ended').click()
    await expect(page.getByTestId('rental-orders-empty')).toContainText('没有符合条件的订单')

    await page.getByTestId('rental-orders-tab-to_pay').click()
    await page.getByTestId(`rental-order-card-pay-${unpaid.rentalOrderId}`).click()
    await expect(page.getByTestId('cashier')).toBeVisible()
    await expect(page.getByTestId('cashier-due-note')).toHaveText('租金 · 合同确认后一次付清')
    // Back from the cashier is the list.
    await page.getByTestId('cashier-back').click()
    await expect(page.getByTestId('rental-orders')).toBeVisible()

    await page.getByTestId(`rental-order-card-view-${unpaid.rentalOrderId}`).click()
    await expect(page.getByTestId('rental-order')).toHaveAttribute('data-status', 'PENDING_PAYMENT')
    await expect(page.getByTestId('rental-order-title')).toHaveText(/^待付款 · \d\d\/\d\d \d\d:\d\d 前付清$/)
    await expect(page.getByTestId('rental-order-action')).toHaveText('去付款')
  })

  test('VIS-RENTAL 询价单、报价单、租赁订单、合同、我的租赁订单在 320/375/430 无横向溢出并与画板 390 宽对照', async ({ page, request }) => {
    test.setTimeout(240_000)
    test.skip(!(await fakeWechatAvailable(request)), '本机模拟微信没有运行（FAKE_WECHAT=1）')
    const inUse = await paidOrder(request, buyer, merchant, addressId)
    await merchantPost(request, merchant, `rental-orders/${inUse.rentalOrderId}/handover`, { note: '编号 DOG-0118，遥控手柄、电池 ×2、充电器、运输箱，外观无损伤' })
    const confirmedHandover = await request.post(`${API}/api/v1/rental-orders/${inUse.rentalOrderId}/handover-confirmation`, { headers: buyer.headers })
    expect(confirmedHandover.status()).toBe(200)
    const open = await submitInquiry(request, buyer, addressId, { startDate: beijingDay(4) })
    await merchantQuotes(request, merchant, open.inquiryId, DAILY)
    await submitInquiry(request, buyer, addressId, { startDate: beijingDay(6) })
    await signIn(page, buyer)
    mkdirSync(visualOutput, { recursive: true })
    mkdirSync(compareOutput, { recursive: true })

    let loads = 0
    for (const width of [375, 320, 430, 390]) {
      await page.setViewportSize({ width, height: 844 })
      // A new document each time: a hash change alone can leave the previous page of the same route.
      const at = (hash: string) => `/?w=${width}&n=${++loads}${hash}`
      const shot = (name: string) => width === 390
        ? resolve(compareOutput, `${name}-app.png`)
        : resolve(visualOutput, `${name}-${width}.png`)

      await page.goto(at(`#/pages/rental/inquiry?offerId=${DOG_OFFER}&productId=${DOG_PRODUCT}&cityCode=${CITY}`))
      await expect(page.getByTestId('rental-reference')).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await tallShot(page, shot('RentalInquiry'))

      await page.goto(at(`#/pages/rental/quote?inquiryId=${open.inquiryId}`))
      await expect(page.getByTestId('rental-quote')).toHaveAttribute('data-frame', 'OPEN')
      await assertNoHorizontalOverflow(page)
      await tallShot(page, shot('RentalQuote'))

      await page.goto(at(`#/pages/rental/order?rentalOrderId=${inUse.rentalOrderId}`))
      await expect(page.getByTestId('rental-order')).toHaveAttribute('data-status', 'IN_USE')
      await expect(page.getByTestId('rental-item')).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await tallShot(page, shot('OrderRental'))

      await page.goto(at(`#/pages/rental/contract?rentalOrderId=${inUse.rentalOrderId}`))
      await expect(page.getByTestId('rental-contract-no')).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await tallShot(page, shot('Contract'))
      if (width === 390) continue

      await page.goto(at('#/pages/mine/rental-orders'))
      await expect(page.locator('[data-testid^="rental-order-card-"][data-status]')).toHaveCount(1)
      await assertNoHorizontalOverflow(page)
      await tallShot(page, shot('rental-orders'))

      await page.goto(at('#/pages/mine/demands'))
      await expect(page.locator('[data-testid^="rental-inquiry-card-"][data-status]')).toHaveCount(3)
      await assertNoHorizontalOverflow(page)
      await tallShot(page, shot('demand-list-inquiries'))

      await page.goto(at(`#/pages/trade/cashier?orderId=${inUse.tradeOrderId}`))
      await expect(page.getByTestId('pay-result-paid-title')).toHaveText('租金已支付')
      await assertNoHorizontalOverflow(page)
      await tallShot(page, shot('pay-result'))

      await page.goto(at(`#/pages/rental/inquiry?offerId=${DOG_OFFER}&productId=${DOG_PRODUCT}&cityCode=${CITY}`))
      await page.getByTestId('rental-start').click()
      await assertNoHorizontalOverflow(page)
      await page.screenshot({ path: shot('start-sheet') })
    }

    // The boards at 390 next to the App at 390. Contract opens in its rental frame (a copy of the
    // board with that frame chosen, resolving its files from the prototype folder).
    const contractCopy = resolve(compareOutput, 'Contract-rental-board.html')
    writeFileSync(contractCopy, readFileSync(resolve(BOARD_DIR, 'Contract.html'), 'utf8')
      .replace('<head>', `<head><base href="${pathToFileURL(BOARD_DIR).href}/">`)
      .replace('{"contract":"服务合同"}', '{"contract":"租赁合同"}'))
    const boards: Array<[string, string]> = [
      ['RentalInquiry', resolve(BOARD_DIR, 'RentalInquiry.html')],
      ['RentalQuote', resolve(BOARD_DIR, 'RentalQuote.html')],
      ['OrderRental', resolve(BOARD_DIR, 'OrderRental.html')],
      ['Contract', contractCopy],
    ]
    for (const [board, file] of boards) {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(pathToFileURL(file).href)
      const frame = page.locator('#root > div').first()
      await expect(frame).toBeVisible()
      const height = Math.ceil((await frame.boundingBox())?.height ?? 844) + 60
      await page.setViewportSize({ width: 390, height })
      await page.waitForTimeout(300)
      await frame.screenshot({ path: resolve(compareOutput, `${board}-board.png`) })

      const image = (name: string) => `data:image/png;base64,${readFileSync(resolve(compareOutput, name)).toString('base64')}`
      await page.setViewportSize({ width: 820, height: 900 })
      await page.setContent(`
        <body style="margin:0;background:#dfe5ee;font:13px sans-serif">
          <div style="display:flex;gap:20px;padding:10px;align-items:flex-start">
            <figure style="margin:0;width:390px"><figcaption>画板 ${board}</figcaption>
              <img style="width:390px;display:block" src="${image(`${board}-board.png`)}"></figure>
            <figure style="margin:0;width:390px"><figcaption>App 390 宽</figcaption>
              <img style="width:390px;display:block" src="${image(`${board}-app.png`)}"></figure>
          </div>
        </body>`)
      await page.waitForTimeout(200)
      await page.screenshot({ path: resolve(compareOutput, `${board}-compare.png`), fullPage: true })
    }
  })
})

test('RENT-008 商家新建租赁商品及供给，启用直接租赁后可切回询价租赁', async ({ page, request }) => {
  test.setTimeout(120_000)
  const title = '直租供给验收' + randomUUID().slice(0, 8)
  const catalog = '/api/v1/provider/catalog/products'
  const confirm = (name: string) => page.locator('.el-message-box').getByRole('button', { name, exact: true }).click()
  await page.setViewportSize({ width: 1366, height: 880 })
  await page.goto(testAdmin + '/login')
  await page.getByLabel('用户名').fill(MERCHANT)
  await page.locator('input[autocomplete=current-password]').fill(devPassword())
  const login = page.waitForResponse(res => new URL(res.url()).pathname === '/api/v1/auth/login')
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  const headers = { Authorization: 'Bearer ' + (await (await login).json()).accessToken }
  await page.locator('.home .card[href="/workbench/products"]').click()
  await page.getByRole('button', { name: '新建商品' }).click()
  const form = page.getByRole('dialog', { name: '新建商品' })
  await form.getByPlaceholder('App 上显示的名称').fill(title)
  await form.locator('label.el-radio').filter({ hasText: '租赁' }).click()
  await form.getByRole('button', { name: '新建', exact: true }).click()
  const created = page.waitForResponse(res => new URL(res.url()).pathname === catalog && res.request().method() === 'POST')
  await confirm('新建')
  const { product } = await (await created).json()
  const path = API + catalog + '/' + product.productId
  try {
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    await page.getByRole('tab', { name: /^规格/ }).click()
    await page.getByRole('button', { name: '新建规格' }).click()
    const sku = page.getByRole('dialog', { name: '新建规格' })
    await sku.getByPlaceholder(/教室套装/).fill('体验版')
    await sku.getByRole('button', { name: '保存' }).click()
    await expect(sku).not.toBeVisible()
    await page.getByRole('tab', { name: /^在售供给/ }).click()
    await page.getByRole('button', { name: '新建供给' }).click()
    const offer = page.getByRole('dialog', { name: '新建在售供给' })
    await offer.getByText('直接租赁', { exact: true }).click()
    await offer.getByPlaceholder('启用前必填').fill('180')
    await offer.getByPlaceholder('请输入台数').fill('3')
    await offer.getByRole('button', { name: '保存' }).click()
    await confirm('保存')
    await expect(offer).not.toBeVisible()
    const row = page.getByRole('row').filter({ hasText: '体验版' }).filter({ hasText: '直接租赁' })
    await expect(row).toContainText('3 台')
    await row.getByRole('button', { name: '启用', exact: true }).click()
    await confirm('启用')
    await expect(row.getByRole('button', { name: '停用' })).toBeVisible()
    const read = async () => (await (await request.get(path, { headers })).json()).offers[0]
    expect(await read()).toMatchObject({ rentalMode: 'DIRECT', stockQuantity: 3, priceUnit: 'DAY', priceAmountMinor: 18000, status: 'ACTIVE' })
    await row.getByRole('button', { name: '编辑' }).click()
    const edit = page.getByRole('dialog', { name: '修改在售供给' })
    await edit.getByText('询价租赁', { exact: true }).click()
    await edit.getByRole('button', { name: '保存' }).click()
    await confirm('保存')
    await expect(edit).not.toBeVisible()
    expect((await read()).rentalMode).toBe('INQUIRY')
  } finally {
    const draft = (await (await request.get(path, { headers })).json()).product
    expect(draft.status).toBe('DRAFT')
    await expect(await request.delete(path + '?version=' + draft.version, { headers })).toBeOK()
  }
})
