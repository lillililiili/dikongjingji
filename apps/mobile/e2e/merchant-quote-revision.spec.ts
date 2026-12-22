import { acceptFixtureAgreements } from './support/consent'
import { payInspectionNode, publishAndAcceptInspection } from './support/inspection-fulfillment'
import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type APIResponse, type Page } from '@playwright/test'
import { openSignedIn, randomPhone, signUpByApi } from './support/account-fixtures'
import { testAdmin } from './support/test-stack'
import { addAddressByApi, API, apiLogin, CITY, devPassword, fakeWechatPays, MERCHANT, offerId, openPaymentNo, psql } from './support/trade-fixtures'

test.use({ trace: 'off', viewport: { width: 390, height: 844 } })
test.describe.configure({ timeout: 90_000 })

async function json(response: APIResponse) {
  const body = await response.json()
  expect(response.ok(), `${response.status()} ${new URL(response.url()).pathname} ${body?.code ?? ''}`).toBe(true)
  return body
}

async function signIn(page: Page, path: string, login: string) {
  await page.setViewportSize({ width: 1366, height: 950 })
  await page.goto(testAdmin + path)
  await page.locator('input[autocomplete="username"]').fill(login)
  await page.locator('input[autocomplete="current-password"]').fill(login === 'dev-operator' ? process.env.DEV_OPERATOR_PASSWORD! : devPassword())
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  await expect(page).toHaveURL(url => url.pathname === path)
}

async function confirm(page: Page, label: string) {
  const overlay = page.locator('.el-overlay.is-message-box:visible')
  await overlay.getByRole('button', { name: label, exact: true }).click()
  await expect(overlay).toBeHidden()
}

const deadline = () => new Date(Date.now() + 36 * 3_600_000).toISOString()

async function chooseDongying(page: Page) {
  await page.getByTestId('demand-city').click()
  await page.locator('.city-sheet__open .city-sheet__city').filter({ hasText: '东营' }).click()
  await expect(page.getByTestId('demand-city')).toContainText('东营')
}

for (const scope of ['INVITE', 'MATCH'] as const) {
  test('服务商主页的旧邀请链接补选城市后按客户选择提交报价范围 ' + scope, async ({ page, request }) => {
    const buyer = await signUpByApi(request, randomPhone())
    const serviceId = 'f2100000-0000-4000-8000-000000000001'
    const detail = await json(await request.get(API + '/api/v1/pro-services/' + serviceId, { params: { cityCode: CITY } }))
    await openSignedIn(page, buyer.token, '/pages/proservice/detail?serviceId=' + serviceId + '&cityCode=' + CITY)
    await page.getByTestId('pro-detail-publish').click()
    if (scope === 'MATCH') await page.getByTestId('demand-scope-match').click()
    await chooseDongying(page)
    await expect(page.getByTestId('demand-scope-' + scope.toLowerCase())).toHaveAttribute('aria-checked', 'true')
    if (scope === 'INVITE') await expect(page.getByTestId('demand-scope-invite-sub')).toContainText(detail.provider.name)
    await page.getByTestId('demand-address').locator('input').fill('东营测试园区')
    await page.getByTestId('demand-scope').locator('input').fill('航拍园区全景')
    const submitting = page.waitForResponse(r => r.url().endsWith('/api/v1/demands') && r.request().method() === 'POST')
    await page.getByTestId('demand-submit').click()
    const created = await json(await submitting)
    const saved = await json(await request.get(API + '/api/v1/demands/' + created.demandId, { headers: buyer.headers }))
    expect(saved).toMatchObject({ cityCode: CITY, quoteScope: scope })
    expect(saved.invitedProviders.map((provider: { providerId: string }) => provider.providerId))
      .toEqual(scope === 'INVITE' ? [detail.provider.providerId] : [])
  })
}

type InquiryCategory = 'AERIAL' | 'SURVEY' | 'MAINTENANCE' | 'TECH_SUPPORT'

// Each case owns its offers and can withdraw them without changing the seeded catalogue.
function inquiryOffer(type: InquiryCategory, title: string): string {
  const id = randomUUID()
  psql(`INSERT INTO pro_service (id, provider_id, type, category_code, title, summary, price_mode)
    VALUES ('${id}', '22222222-2222-2222-2222-222222222222', '${type}', 'GENERAL', '${title}', '受理本项服务询价', 'PROJECT');
    INSERT INTO pro_service_city (service_id, city_code) VALUES ('${id}', '${CITY}');`)
  return id
}

async function openOfferInquiry(page: Page, token: string, serviceId: string, title: string) {
  await openSignedIn(page, token, '/pages/proservice/detail?serviceId=' + serviceId + '&cityCode=' + CITY)
  await expect(page.getByTestId('pro-detail-title')).toHaveText(title)
  await expect(page.getByTestId('pro-detail-publish')).toHaveText('向这家询价')
  await page.getByTestId('pro-detail-publish').click()
  await expect(page.getByTestId('inquiry-source')).toContainText(title)
  await expect(page.getByTestId('demand-submit')).toHaveText('发送询价')
  await expect(page.getByTestId('demand-scope-match')).toHaveCount(0)
}

test('四类服务均区分分类发布需求与针对具体服务询价', async ({ page, request }) => {
  const buyer = await signUpByApi(request, randomPhone())
  for (const type of ['AERIAL', 'SURVEY', 'MAINTENANCE', 'TECH_SUPPORT'] as const) {
    const title = '定向服务 ' + type
    const id = inquiryOffer(type, title)
    try {
      await openOfferInquiry(page, buyer.token, id, title)
      await openSignedIn(page, buyer.token, '/pages/proservice/catalog?type=' + type + '&cityCode=' + CITY)
      await page.getByTestId('pro-catalog-publish').click()
      await expect(page.getByTestId('demand-scope-match')).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByTestId('inquiry-source')).toHaveCount(0)
      await expect(page.getByTestId('demand-submit')).toHaveText('提交需求')
    } finally {
      psql(`DELETE FROM pro_service WHERE id = '${id}'`)
    }
  }
})

test('目录直接预约锁定这家服务，服务商回复时间费用后客户确认', async ({ page, context, request }) => {
  test.setTimeout(150_000)
  page.setDefaultTimeout(15_000)
  const buyer = await signUpByApi(request, randomPhone())
  const provider = (await apiLogin(request, 'dev-provider'))!
  const other = (await apiLogin(request, MERCHANT))!
  const id = inquiryOffer('MAINTENANCE', '设备定点检修')
  const base = API + '/api/v1/service-orders'
  const path = '/pages/proservice/detail?serviceId=' + id + '&cityCode=' + CITY
  const listing = API + '/api/v1/provider/pro-services/' + id
  const data = { type: 'MAINTENANCE', categoryCode: 'GENERAL', title: '设备定点检修', summary: '上门检修',
    priceMode: 'PROJECT', cityCodes: [CITY], facets: ['ON_SITE'], steps: ['上门检修'], primaryAction: 'RESERVE' }
  try {
    const catalog = await json(await request.get(listing, { headers: provider.headers }))
    await json(await request.put(listing, { headers: provider.headers, data: { ...data, version: catalog.version } }))
    await openSignedIn(page, buyer.token, path)
    await page.getByTestId('pro-detail-book').click()
    await page.getByTestId('service-booking-address').locator('input').fill('东营试验中心东门')
    await page.getByTestId('service-booking-scope').locator('textarea').fill('机器人电机检修')
    await page.getByText('选择日期', { exact: true }).click()
    await page.locator('.uni-picker-toggle .uni-picker-action-confirm').click()
    await page.getByText('选择时间', { exact: true }).click()
    await page.locator('.uni-picker-toggle .uni-picker-action-confirm').click()
    const submission = page.waitForResponse(r => r.url().endsWith('/service-orders/bookings') && r.request().method() === 'POST')
    await page.getByText('提交预约', { exact: true }).click()
    const response = await submission
    const saved = await json(response)
    expect(response.status()).toBe(201)
    expect(saved).toMatchObject({ status: 'AWAITING_PLAN', title: data.title, sourceServiceId: id,
      amountMinor: null, quote: null, demandId: null, actions: { pay: false, confirmPlan: false } })
    await expect(page.getByText('预约待受理', { exact: true })).toBeVisible()
    await expect(page.getByTestId('service-order-amount')).toHaveText('待服务商确认')
    const headers = { ...buyer.headers, 'Idempotency-Key': response.request().headers()['idempotency-key'] }
    const original = response.request().postDataJSON()
    const retry = await request.post(base + '/bookings', { headers, data: original })
    expect(retry.status()).toBe(200)
    expect((await retry.json()).orderId).toBe(saved.orderId)
    const changed = await request.post(base + '/bookings', { headers, data: { ...original, scope: '更改要求' } })
    expect(changed.status()).toBe(409)
    expect((await changed.json()).code).toBe('SERVICE_ORDER_BOOKING_KEY_REUSED')
    expect((await request.get(API + '/api/v1/provider/service-orders/' + saved.orderId, { headers: other.headers })).status()).toBe(404)
    const admin = await context.newPage()
    admin.setDefaultTimeout(15_000)
    await signIn(admin, '/workbench/service-orders/' + saved.orderId, 'dev-provider')
    await expect(admin.getByText('直接预约', { exact: true })).toBeVisible()
    await admin.getByRole('button', { name: '回复预约', exact: true }).click()
    const dialog = admin.getByRole('dialog', { name: '回复预约', exact: true })
    await dialog.getByPlaceholder('填写本次服务的总费用').fill('269.50')
    await dialog.locator('.el-form-item').filter({ hasText: '交付约定' }).locator('input').fill('交付检修记录')
    await dialog.getByRole('button', { name: '回复预约' }).click()
    await confirm(admin, '回复预约')
    await expect(dialog).toBeHidden()
    await openSignedIn(page, buyer.token, '/pages/service-order/plan?orderId=' + saved.orderId)
    await expect(page.getByTestId('service-order-plan-terms')).toContainText('交付检修记录')
    await page.getByTestId('service-order-plan-agree').click()
    const confirming = page.waitForResponse(r => r.url().endsWith('/plan-confirmation'))
    await page.getByTestId('service-order-plan-confirm').click()
    const accepted = await json(await confirming)
    expect(accepted).toMatchObject({ status: 'AWAITING_PAYMENT', amountMinor: 26950, quote: null, plan: { amountMinor: 26950 } })
    await expect(page.getByTestId('service-order-plan-pay')).toBeVisible()
    await admin.goto(testAdmin + '/workbench/pro-services/' + id)
    async function changeHandling(label: string) {
      await admin.locator('.el-form-item').filter({ hasText: '客户办理方式' }).locator('.el-select__wrapper').click()
      await admin.getByRole('option', { name: label, exact: true }).click()
      const saving = admin.waitForResponse(r => r.url().endsWith('/pro-services/' + id) && r.request().method() === 'PUT')
      await admin.getByRole('button', { name: '保存', exact: true }).click()
      await confirm(admin, '保存')
      await json(await saving)
    }
    await changeHandling('咨询服务商')
    await openSignedIn(page, buyer.token, path)
    await page.getByTestId('pro-detail-consult').click()
    await expect(page).toHaveURL(/pages\/support\/chat/)
    await changeHandling('不显示主按钮')
    const stale = await request.post(base + '/bookings', { headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: original })
    expect(stale.status()).toBe(409)
    expect((await stale.json()).code).toBe('SERVICE_ORDER_BOOKING_UNAVAILABLE')
    await openSignedIn(page, buyer.token, path)
    await expect(page.getByTestId('pro-detail-title')).toHaveText(data.title)
    await expect(page.getByTestId('pro-detail-book')).toHaveCount(0)
    await expect(page.getByTestId('pro-detail-publish')).toHaveCount(0)
    await expect(page.getByTestId('pro-detail-consult')).toHaveCount(0)

    await openSignedIn(page, buyer.token, '/pages/service-order/plan?orderId=' + saved.orderId)
    const paying = page.waitForResponse(r => r.url().endsWith('/' + saved.orderId + '/payments'))
    await page.getByTestId('service-order-plan-pay').click()
    const { tradeOrderId } = await json(await paying)
    await json(await request.post(API + '/api/v1/trade/orders/' + tradeOrderId + '/payments', {
      headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: { channel: 'WECHAT_APP' },
    }))
    await fakeWechatPays(request, openPaymentNo(tradeOrderId))
    await admin.goto(testAdmin + '/workbench/service-orders/' + saved.orderId)
    await admin.getByRole('button', { name: '标记开工', exact: true }).click()
    await confirm(admin, '标记开工')
    await admin.getByRole('button', { name: '提交交付', exact: true }).click()
    const delivery = admin.getByRole('dialog', { name: '提交交付（第 1 次）' })
    await delivery.getByPlaceholder(/做了什么/).fill('已完成检修并现场交付检修记录')
    await delivery.getByRole('button', { name: '提交交付', exact: true }).click()
    await confirm(admin, '提交交付')
    await expect(delivery).toBeHidden()
    await openSignedIn(page, buyer.token, '/pages/service-order/delivery?orderId=' + saved.orderId)
    await page.getByTestId('service-order-accept').click()
    await page.getByTestId('service-order-accept-sheet-go').click()
    await expect(page.getByTestId('service-order-delivery-accepted')).toContainText('第 1 次已验收')
    expect(await json(await request.get(base + '/' + saved.orderId, { headers: buyer.headers }))).toMatchObject({
      status: 'COMPLETED', amountMinor: 26950, demandId: null, sourceServiceId: id,
    })
  } finally {
    psql("UPDATE pro_service SET status = 'UNPUBLISHED' WHERE id = '" + id + "'")
  }
})

test('航拍、测绘和技术支持按当前目录服务受理预约，重试与改价不重复建单', async ({ request }) => {
  const customer = await signUpByApi(request, randomPhone())
  const provider = (await apiLogin(request, 'dev-provider'))!
  const base = API + '/api/v1/service-orders'
  const requestedVisitAt = new Date(Date.now() + 72 * 3_600_000).toISOString()
  const schedule = new Date(Date.now() + 80 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')
  for (const type of ['AERIAL', 'SURVEY', 'TECH_SUPPORT'] as const) {
    const id = inquiryOffer(type, '专项服务 ' + type)
    const data = { serviceId: id, cityCode: CITY, requestedVisitAt, address: '东营服务中心', scope: '现场服务' }
    const headers = { ...customer.headers, 'Idempotency-Key': randomUUID() }
    try {
      const unavailable = await request.post(base + '/bookings', { headers, data })
      expect(unavailable.status()).toBe(409)
      psql("UPDATE pro_service SET primary_action = 'RESERVE' WHERE id = '" + id + "'")
      const responses = await Promise.all([request.post(base + '/bookings', { headers, data }), request.post(base + '/bookings', { headers, data })])
      expect(responses.map(r => r.status()).sort()).toEqual([200, 201])
      const [order, retry] = await Promise.all(responses.map(json))
      expect(order.orderId).toEqual(retry.orderId)
      expect(order).toMatchObject({ type, sourceServiceId: id, amountMinor: null, requestedVisitAt: expect.any(String) })
      const endpoint = API + '/api/v1/provider/service-orders/' + order.orderId + '/plan'
      const offer = { schedule, terms: ['交付服务记录'], amountMinor: 19000 }
      const issue = (version: number, amountMinor: number) => request.put(endpoint, {
        headers: { ...provider.headers, 'If-Match': '"' + version + '"' }, data: { ...offer, amountMinor },
      })
      const first = await json(await issue(order.version, 19000))
      const revised = await json(await issue(first.version, 24900))
      expect(revised.plan.version).toBe(first.plan.version + 1)
      expect(revised.lines[0].amountMinor).toBe(24900)
      const stale = await request.post(base + '/' + order.orderId + '/plan-confirmation', {
        headers: { ...customer.headers, 'If-Match': '"' + first.version + '"' }, data: { planVersion: first.plan.version, agreed: true },
      })
      expect(stale.status()).toBe(412)
    } finally {
      psql("UPDATE pro_service SET status = 'UNPUBLISHED' WHERE id = '" + id + "'")
    }
  }
})

test('巡检目录询价发送给该项服务商，咨询入口打开会话', async ({ page, request }) => {
  const buyer = await signUpByApi(request, randomPhone())
  const inquiry = '77777777-7777-7777-7777-777777777777'
  const route = '/pages/service/inspection/detail?cityCode=' + CITY + '&serviceId='
  await openSignedIn(page, buyer.token, route + inquiry)
  await page.getByText('向这家询价', { exact: true }).click()
  await expect(page.getByTestId('inquiry-source')).toContainText('智慧园区四足机器狗安防巡检')
  await expect(page.getByTestId('demand-scope-match')).toHaveCount(0)
  await page.getByTestId('demand-address').locator('input').fill('东营试验中心')
  await page.getByTestId('demand-scope').locator('input').fill('门卫及围墙')
  const sending = page.waitForResponse(r => r.url().endsWith('/api/v1/demands') && r.request().method() === 'POST')
  await page.getByTestId('demand-submit').click()
  const sent = await json(await sending)
  expect(sent).toMatchObject({ type: 'INSPECTION', quoteScope: 'INVITE', sourceService: { serviceId: inquiry } })
  expect(sent.invitedProviders.map((p: { providerId: string }) => p.providerId)).toEqual([sent.sourceService.providerId])
  const provider = (await apiLogin(request, 'dev-provider'))!
  const { myQuote } = await json(await request.put(API + '/api/v1/provider/demands/' + sent.demandId + '/quote', {
    headers: provider.headers, data: { amountMinor: 16500, serviceMethod: 'ROBOT', method: '门岗巡检', schedule: '预约进场',
      durationDays: 1, deliverables: '巡检报告', validUntil: deadline() },
  }))
  await openSignedIn(page, buyer.token, '/pages/demand/quotes?demandId=' + sent.demandId)
  await page.getByTestId('demand-quote-choose-' + myQuote.quoteId).click()
  await page.getByTestId('demand-confirm-go').click()
  await page.getByTestId('demand-inspection-booking').click()
  await expect(page.getByTestId('fulfillment-chosen-quote')).toContainText('¥165')
  await expect(page.locator('.booking-items')).toHaveCount(0)
  const intake = await json(await request.get(API + '/api/v1/inspection/demand-fulfillments/' + sent.demandId, { headers: buyer.headers }))
  expect(intake).toMatchObject({ quoteId: myQuote.quoteId, providerId: sent.sourceService.providerId, amountMinor: 16500 })
  await openSignedIn(page, buyer.token, route + '55555555-5555-5555-5555-555555555555')
  await page.getByText('咨询服务商', { exact: true }).click()
  await expect(page).toHaveURL(/pages\/support\/chat/)
})

test('同一家两个航拍服务的询价、报价和订单各自保留来源', async ({ page, context, request }) => {
  test.setTimeout(150_000)
  const buyer = await signUpByApi(request, randomPhone())
  const provider = await apiLogin(request, 'dev-provider')
  const other = await apiLogin(request, MERCHANT)
  const mobile = await context.newPage()
  const titles = ['园区航拍素材', '工程航拍测量']
  const serviceIds = titles.map(title => inquiryOffer('AERIAL', title))
  try {
    const ids: string[] = []
    for (const [i, serviceId] of serviceIds.entries()) {
      await openOfferInquiry(mobile, buyer.token, serviceId, titles[i])
      await mobile.getByTestId('demand-address').locator('input').fill('东营园区')
      await mobile.getByTestId('demand-scope').locator('input').fill('园区上空')
      const created = mobile.waitForResponse(r => r.url().endsWith('/api/v1/demands') && r.request().method() === 'POST')
      await mobile.getByTestId('demand-submit').click()
      const demand = await json(await created)
      expect(demand).toMatchObject({
        title: titles[i], quoteScope: 'INVITE', sourceService: { serviceId, title: titles[i], providerId: '22222222-2222-2222-2222-222222222222' },
      })
      expect(demand.invitedProviders).toHaveLength(1)
      ids.push(demand.demandId)
      await expect(mobile.getByTestId('demand-list')).toBeVisible()
    }
    await mobile.getByTestId('demand-tab-inquiry').click()
    for (const [i, id] of ids.entries()) await expect(mobile.getByTestId('demand-card-' + id)).toContainText(titles[i])
    await expect(mobile.getByTestId('demand-tab-count-inquiry')).toHaveText('2')
    await mobile.getByTestId('demand-tab-demand').click()
    await expect(mobile.getByTestId('demand-tab-count-demand')).toHaveText('0')
    await expect(mobile.getByTestId('demand-card-' + ids[0])).toHaveCount(0)
    const path = '/api/v1/provider/demands/' + ids[0]
    const otherView = await request.get(API + path, { headers: other!.headers })
    expect(otherView.status()).toBe(404)
    psql(`UPDATE pro_service SET title = '目录新名称', status = 'UNPUBLISHED' WHERE id = '${serviceIds[0]}'`)
    await signIn(page, '/workbench/demands/' + ids[0], 'dev-provider')
    await expect(page.getByText('客户向本机构单独询价')).toBeVisible()
    await expect(page.getByRole('cell', { name: titles[0], exact: true })).toBeVisible()
    const quoted = await json(await request.put(API + path + '/quote', { headers: provider!.headers, data: {
      amountMinor: 123400, serviceMethod: 'UAV_AERIAL', method: '现场拍摄', schedule: '下周进场', durationDays: 1, deliverables: '成片', validUntil: deadline(),
    } }))
    expect(quoted.sourceService.title).toBe(titles[0])
    await openSignedIn(mobile, buyer.token, '/pages/demand/quotes?demandId=' + ids[0])
    await expect(mobile.getByTestId('demand-summary')).toContainText(titles[0])
    await expect(mobile.getByTestId('demand-compare')).toHaveCount(0)
    const accept = mobile.getByTestId('demand-quote-choose-' + quoted.myQuote.quoteId)
    await expect(accept).toHaveText('接受报价')
    await accept.click()
    await expect(mobile.getByTestId('demand-confirm')).toContainText(titles[0])
    const choice = mobile.waitForResponse(r => r.url().endsWith('/' + ids[0] + '/choice') && r.request().method() === 'POST')
    await mobile.getByTestId('demand-confirm-go').click()
    const { serviceOrderId } = await json(await choice)
    await expect(mobile).toHaveURL(new RegExp('/pages/service-order/detail.*' + serviceOrderId))
    await expect(mobile.getByTestId('service-order-title')).toHaveText(titles[0])
    const order = await json(await request.get(API + '/api/v1/service-orders/' + serviceOrderId, { headers: buyer.headers }))
    expect(order).toMatchObject({ demandId: ids[0], sourceServiceId: serviceIds[0], title: titles[0], amountMinor: 123400 })
    await page.goto(testAdmin + '/workbench/service-orders/' + serviceOrderId)
    await expect(page.getByText('询价服务', { exact: true })).toBeVisible()
    const second = await json(await request.get(API + '/api/v1/demands/' + ids[1], { headers: buyer.headers }))
    expect(second).toMatchObject({ status: 'OPEN', title: titles[1], serviceOrderId: null })
  } finally {
    for (const id of serviceIds) psql(`DELETE FROM pro_service WHERE id = '${id}'`)
  }
})

test('定向询价草稿下架后只在客户确认并提交时改为普通需求', async ({ page, request }) => {
  const buyer = await signUpByApi(request, randomPhone())
  const serviceId = inquiryOffer('AERIAL', '待确认的航拍')
  try {
    await openOfferInquiry(page, buyer.token, serviceId, '待确认的航拍')
    await page.getByTestId('demand-address').locator('input').fill('东营保留地址')
    await page.getByTestId('demand-scope').locator('input').fill('园区航拍')
    const saved = page.waitForResponse(r => r.url().endsWith('/api/v1/demands') && r.request().method() === 'POST')
    await page.getByTestId('demand-save-draft').click()
    const draft = await json(await saved)
    psql(`UPDATE pro_service SET status = 'UNPUBLISHED' WHERE id = '${serviceId}'`)
    const path = API + '/api/v1/demands/' + draft.demandId
    const refused = await request.post(path + '/submit', { headers: buyer.headers })
    expect(refused.status()).toBe(409)
    expect((await refused.json()).code).toBe('DEMAND_INQUIRY_SERVICE_UNAVAILABLE')
    await openSignedIn(page, buyer.token, '/pages/demand/publish?demandId=' + draft.demandId)
    await expect(page.getByTestId('inquiry-source')).toContainText('暂时不能受理询价')
    await expect(page.getByTestId('demand-submit')).toBeDisabled()
    await page.getByTestId('inquiry-find-others').click()
    await page.getByTestId('demand-confirm-keep').click()
    await expect(page.getByTestId('inquiry-source')).toBeVisible()
    await page.getByTestId('inquiry-find-others').click()
    await page.getByTestId('demand-confirm-go').click()
    await expect(page.getByTestId('demand-address').locator('input')).toHaveValue('东营保留地址')
    await expect(page.getByTestId('demand-scope-match')).toHaveAttribute('aria-checked', 'true')
    expect((await json(await request.get(path, { headers: buyer.headers }))).status).toBe('DRAFT')
    const sent = page.waitForResponse(r => r.url().endsWith('/demands/' + draft.demandId + '/submit') && r.request().method() === 'POST')
    await page.getByTestId('demand-submit').click()
    expect(await json(await sent)).toMatchObject({ demandId: draft.demandId, status: 'OPEN', sourceService: null, quoteScope: 'MATCH' })
    const other = await apiLogin(request, MERCHANT)
    expect((await request.get(API + '/api/v1/provider/demands/' + draft.demandId, { headers: other!.headers })).ok()).toBe(true)
  } finally {
    psql(`DELETE FROM pro_service WHERE id = '${serviceId}'`)
  }
})

test('定向需求核对服务商遇到网络错误，可以重试且提交前仍要求选中邀请对象', async ({ page, request }) => {
  const buyer = await signUpByApi(request, randomPhone())
  const serviceId = 'f2100000-0000-4000-8000-000000000001'
  const detail = await json(await request.get(API + '/api/v1/pro-services/' + serviceId, { params: { cityCode: CITY } }))
  await page.route('**/api/v1/demand-providers?**', r => r.fulfill({ status: 503, json: {} }), { times: 1 })
  await openSignedIn(page, buyer.token, '/pages/demand/publish?type=AERIAL&providerId=' + detail.provider.providerId)
  const city = page.getByTestId('demand-city')
  await expect(city).toBeVisible()
  if (!(await city.innerText()).includes('东营')) await chooseDongying(page)
  await expect(page.getByTestId('demand-notice')).toContainText('服务商名单加载失败')
  await expect(page.getByTestId('demand-scope-invite')).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('demand-address').locator('input').fill('东营测试园区')
  await page.getByTestId('demand-scope').locator('input').fill('园区航拍')
  await page.getByTestId('demand-submit').click()
  await expect(page.getByTestId('demand-notice')).toContainText('请邀请')
  await chooseDongying(page)
  await expect(page.getByTestId('demand-scope-invite-sub')).toContainText(detail.provider.name)
  await expect(page.getByTestId('demand-notice')).toHaveCount(0)
})

test('需求改价保留有效期，选定后确认方案、付款、服务商开工交付，客户验收结单', async ({ page, context, request }) => {
  test.setTimeout(180_000)
  const buyer = await signUpByApi(request, randomPhone())
  const provider = await apiLogin(request, 'dev-provider')
  expect(provider).toBeTruthy()
  const created = await json(await request.post(API + '/api/v1/demands', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
    data: { submit: true, type: 'AERIAL', cityCode: CITY, address: '东营验收园区', scope: '园区航拍',
      deliverables: ['VIDEO_FOOTAGE'] },
  }))
  const path = '/api/v1/provider/demands/' + created.demandId + '/quote'
  const validUntil = deadline()
  await json(await request.put(API + path, { headers: provider!.headers, data: {
    amountMinor: 123400, serviceMethod: 'UAV_AERIAL', method: '现场拍摄', schedule: '下周一进场', durationDays: 1, deliverables: '成片', validUntil,
  } }))
  await signIn(page, '/workbench/demands/' + created.demandId, 'dev-provider')
  await page.getByRole('button', { name: '改价', exact: true }).click()
  const form = page.getByRole('dialog')
  await form.getByPlaceholder('比如 12800').fill('1258')
  await form.getByRole('button', { name: '提交改价' }).click()
  const revised = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'PUT')
  await confirm(page, '提交改价')
  const response = await revised
  expect(response.ok()).toBe(true)
  const { myQuote } = await response.json()
  expect(new Date(myQuote.validUntil).toISOString()).toBe(validUntil)
  const mobile = await context.newPage()
  await openSignedIn(mobile, buyer.token, '/pages/demand/quotes?demandId=' + created.demandId)
  await expect(mobile.getByTestId('demand-quote-price')).toContainText(/1,?258/)
  const current = await json(await request.get(API + '/api/v1/demands/' + created.demandId, { headers: buyer.headers }))
  const chosen = await json(await request.post(API + '/api/v1/demands/' + created.demandId + '/choice', {
    headers: { ...buyer.headers, 'If-Match': `"${current.version}"` }, data: { quoteId: myQuote.quoteId, quoteVersion: myQuote.version },
  }))
  expect(chosen.serviceOrderId).toBeTruthy()
  await page.goto(testAdmin + '/workbench/service-orders/' + chosen.serviceOrderId)
  await page.getByRole('button', { name: '出方案', exact: true }).click()
  await form.locator('.el-form-item').filter({ hasText: '交付约定' }).locator('input').fill('交付园区全景航拍成片')
  await form.getByRole('button', { name: '出方案' }).click()
  await confirm(page, '出方案')
  await expect(page.getByRole('dialog', { name: '出方案', exact: true })).toBeHidden()
  await openSignedIn(mobile, buyer.token, '/pages/service-order/plan?orderId=' + chosen.serviceOrderId)
  await expect(mobile.getByTestId('service-order-plan-terms')).toContainText('交付园区全景航拍成片')
  await mobile.getByTestId('service-order-plan-agree').click()
  await mobile.getByTestId('service-order-plan-confirm').click()
  const payment = mobile.waitForResponse(r => r.url().endsWith('/service-orders/' + chosen.serviceOrderId + '/payments'))
  await mobile.getByTestId('service-order-plan-pay').click()
  const start = await payment
  expect(start.ok()).toBe(true)
  const { tradeOrderId } = await start.json()
  await expect(mobile.getByTestId('cashier-head')).toBeVisible()
  await json(await request.post(API + '/api/v1/trade/orders/' + tradeOrderId + '/payments', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: { channel: 'WECHAT_APP' },
  }))
  await fakeWechatPays(request, openPaymentNo(tradeOrderId))
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page.getByRole('button', { name: '标记开工', exact: true }).click()
  await confirm(page, '标记开工')
  const file = Buffer.from('%PDF-1.4\naerial survey report\n%%EOF')
  await page.locator('input[type=file]').setInputFiles({ name: 'aerial-report.pdf', mimeType: 'application/pdf', buffer: file })
  await expect(page.getByRole('cell', { name: 'aerial-report.pdf' })).toBeVisible()
  await page.getByRole('button', { name: '提交交付', exact: true }).click()
  const delivery = page.getByRole('dialog', { name: '提交交付（第 1 次）' })
  const description = '园区全景航拍已完成，报告见附件。'
  await delivery.getByPlaceholder(/做了什么/).fill(description)
  await delivery.getByRole('button', { name: '提交交付', exact: true }).click()
  await confirm(page, '提交交付')
  await expect(delivery).toBeHidden()
  await openSignedIn(mobile, buyer.token, '/pages/service-order/delivery?orderId=' + chosen.serviceOrderId)
  await expect(mobile.getByTestId('service-order-delivery-note')).toContainText(description)
  await expect(mobile.getByTestId('service-order-delivery-files')).toContainText('aerial-report.pdf')
  const download = mobile.waitForResponse(r => r.url().endsWith('/download-intents') && r.request().method() === 'POST')
  await mobile.locator('[data-testid^="service-order-download-"]').click()
  const intent = await download
  expect(intent.ok()).toBe(true)
  const temporary = await intent.json()
  expect(temporary.url).toMatch(/^\/api\/v1\/service-order-files\//)
  expect(await (await request.get(API + temporary.url)).body()).toEqual(file)
  await mobile.getByTestId('service-order-accept').click()
  await mobile.getByTestId('service-order-accept-sheet-go').click()
  await expect(mobile.getByTestId('service-order-delivery-accepted')).toContainText('第 1 次已验收')
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await expect(page.locator('.el-tag').filter({ hasText: /^已完成$/ }).first()).toBeVisible()
})

test('租赁报价按客户的 5 天 1 台计费，首次报价和改价均拒绝改动需求', async ({ page, request }, info) => {
  const buyer = await signUpByApi(request, randomPhone())
  const merchant = await apiLogin(request, MERCHANT)
  expect(merchant).toBeTruthy()
  const addressId = await addAddressByApi(request, buyer)
  const { inquiryId } = await json(await request.post(API + '/api/v1/rental-inquiries', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
    data: { offerId: offerId('401', '1'), quantity: 1, days: 5, startDate: deadline().slice(0, 10),
      handoverMode: 'DELIVERY', returnMode: 'COLLECT', addressId },
  }))
  const path = '/api/v1/provider/rental-inquiries/' + inquiryId + '/quote'
  async function rejectMismatch(days: number, quantity: number) {
    const rejected = await request.put(API + path, { headers: merchant!.headers, data: {
      dailyRentMinor: 17000, days, quantity, fees: [], scheduleAvailable: true, validUntil: deadline(), terms: '按时归还',
    } })
    expect(rejected.status()).toBe(400)
    expect((await rejected.json()).code).toBe('COMMON_INVALID_ARGUMENT')
  }
  await rejectMismatch(3, 1)
  await signIn(page, '/workbench/rental-inquiries/' + inquiryId, MERCHANT)
  await page.getByRole('button', { name: '报价', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('5 天、1 台')
  await expect(dialog.getByRole('spinbutton')).toHaveCount(0)
  await dialog.getByPlaceholder('比如 380').fill('170')
  await dialog.locator('textarea').fill('设备及配件到期一并归还。')
  await expect(dialog.locator('.total')).toContainText('¥850.00')
  await dialog.screenshot({ path: info.outputPath('rental-quote.png') })
  await dialog.getByRole('button', { name: '提交报价' }).click()
  const posted = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'PUT')
  await confirm(page, '提交报价')
  const { quote } = await json(await posted)
  expect(quote).toMatchObject({ version: 1, days: 5, quantity: 1, rentMinor: 85000, totalMinor: 85000 })
  await rejectMismatch(5, 2)
  const seen = await json(await request.get(API + '/api/v1/rental-inquiries/' + inquiryId, { headers: buyer.headers }))
  expect(seen.quote).toEqual(quote)

  await page.getByRole('button', { name: '改价', exact: true }).click()
  await dialog.getByText('无法出租', { exact: true }).click()
  await expect(dialog).toContainText('客户可查看费用，无法确认合同和付款。')
  await dialog.screenshot({ path: info.outputPath('unavailable.png'), animations: 'disabled' })
  await dialog.getByRole('button', { name: '提交改价' }).click()
  const changed = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'PUT')
  await confirm(page, '提交改价')
  await json(await changed)
  const blocked = await json(await request.get(API + '/api/v1/rental-inquiries/' + inquiryId, { headers: buyer.headers }))
  expect(blocked.confirmable).toBe(false)
  expect(blocked.quote.scheduleAvailable).toBe(false)
  const denied = await request.post(API + '/api/v1/rental-inquiries/' + inquiryId + '/confirm', {
    headers: { ...buyer.headers, 'If-Match': '"' + blocked.version + '"' },
    data: { quoteVersion: blocked.quote.version, agreed: true },
  })
  expect((await denied.json()).code).toBe('RENTAL_SCHEDULE_UNAVAILABLE')
})

test('租赁改价保留有效期，后台登记交接和归还后，客户在 App 确认至合同结束', async ({ page, context, request }) => {
  const buyer = await signUpByApi(request, randomPhone())
  const merchant = await apiLogin(request, MERCHANT)
  expect(merchant).toBeTruthy()
  const addressId = await addAddressByApi(request, buyer)
  const { inquiryId } = await json(await request.post(API + '/api/v1/rental-inquiries', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
    data: { offerId: offerId('401', '1'), quantity: 1, days: 2, startDate: deadline().slice(0, 10),
      handoverMode: 'DELIVERY', returnMode: 'COLLECT', addressId },
  }))
  const path = '/api/v1/provider/rental-inquiries/' + inquiryId + '/quote'
  const validUntil = deadline()
  await json(await request.put(API + path, { headers: merchant!.headers, data: {
    dailyRentMinor: 10000, days: 2, quantity: 1, fees: [], scheduleAvailable: true, validUntil, terms: '按时归还',
  } }))
  await signIn(page, '/workbench/rental-inquiries/' + inquiryId, MERCHANT)
  await page.getByRole('button', { name: '改价', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('2 天、1 台')
  await expect(dialog.getByRole('spinbutton')).toHaveCount(0)
  await dialog.getByPlaceholder('比如 380').fill('125')
  await dialog.getByRole('button', { name: '提交改价' }).click()
  const revised = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'PUT')
  await confirm(page, '提交改价')
  const response = await revised
  expect(response.ok()).toBe(true)
  const { quote, version } = await response.json()
  expect(quote).toMatchObject({ days: 2, quantity: 1, rentMinor: 25000 })
  expect(new Date(quote.validUntil).toISOString()).toBe(validUntil)
  const mobile = await context.newPage()
  await openSignedIn(mobile, buyer.token, '/pages/rental/quote?inquiryId=' + inquiryId)
  await expect(mobile.getByTestId('rental-quote-total')).toContainText('250')
  await expect(mobile.getByTestId('rental-quote-terms')).toContainText('按时归还')
  const order = await json(await request.post(API + '/api/v1/rental-inquiries/' + inquiryId + '/confirm', {
    headers: { ...buyer.headers, 'If-Match': `"${version}"` }, data: { quoteVersion: quote.version, agreed: true },
  }))
  await json(await request.post(API + '/api/v1/trade/orders/' + order.tradeOrderId + '/payments', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: { channel: 'WECHAT_APP' },
  }))
  await fakeWechatPays(request, openPaymentNo(order.tradeOrderId))
  await page.goto(testAdmin + '/workbench/rental-orders/' + order.rentalOrderId)
  await openSignedIn(mobile, buyer.token, '/pages/rental/order?rentalOrderId=' + order.rentalOrderId)
  const steps = [['交接', '设备齐全，双方清点交付', 'IN_USE'], ['归还', '设备归还完好', 'ENDED']] as const
  for (const [label, note, after] of steps) {
    await page.getByRole('button', { name: '刷新', exact: true }).click()
    await page.getByRole('button', { name: '录入' + label, exact: true }).click()
    const record = page.getByRole('dialog', { name: '录入' + label + '记录', exact: true })
    await record.getByPlaceholder(/设备编号、配件/).fill(note)
    await record.getByRole('button', { name: '提交' }).click()
    await confirm(page, '提交')
    await expect(record).toBeHidden()
    await mobile.reload()
    await mobile.getByTestId('rental-order-action').click()
    await expect(mobile.getByTestId('rental-confirm-rows')).toContainText(note)
    await mobile.getByTestId('rental-confirm-go').click()
    await expect(mobile.getByTestId('rental-order')).toHaveAttribute('data-status', after)
  }
})

test('租赁签收凭证、异议冻结、退回重录、核验满 24 小时自动确认与实际归还', async ({ page, browser, request }, info) => {
  test.skip(!process.env.DEV_OPERATOR_PASSWORD || !process.env.E2E_PG_DATABASE?.startsWith('inspection_e2e_'), '独立租赁测试库')
  test.setTimeout(240_000)
  const buyer = await signUpByApi(request, randomPhone())
  const merchant = (await apiLogin(request, MERCHANT))!
  const addressId = await addAddressByApi(request, buyer)
  const { inquiryId } = await json(await request.post(API + '/api/v1/rental-inquiries', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
    data: { offerId: offerId('401', '1'), quantity: 1, days: 5, startDate: deadline().slice(0, 10),
      handoverMode: 'DELIVERY', returnMode: 'COLLECT', addressId },
  }))
  const quoted = await json(await request.put(API + '/api/v1/provider/rental-inquiries/' + inquiryId + '/quote', {
    headers: merchant.headers, data: { dailyRentMinor: 17000, days: 5, quantity: 1, fees: [],
      scheduleAvailable: true, validUntil: deadline(), terms: '按时归还' },
  }))
  const order = await json(await request.post(API + '/api/v1/rental-inquiries/' + inquiryId + '/confirm', {
    headers: { ...buyer.headers, 'If-Match': `"${quoted.version}"` }, data: { quoteVersion: quoted.quote.version, agreed: true },
  }))
  await json(await request.post(API + '/api/v1/trade/orders/' + order.tradeOrderId + '/payments', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: { channel: 'WECHAT_APP' },
  }))
  await fakeWechatPays(request, openPaymentNo(order.tradeOrderId))
  const id = order.rentalOrderId
  const url = API + '/api/v1/rental-orders/' + id
  const read = async () => json(await request.get(url, { headers: buyer.headers }))
  const mobile = await browser.newPage({ viewport: { width: 375, height: 840 } })
  const ops = await browser.newPage()
  try {
    await mobile.setContent('<h2>仅供本地测试 · 租赁签收单</h2><p>机器狗 1 台 · 设备及配件清点记录</p>')
    const slip = await mobile.screenshot({ clip: { x: 0, y: 0, width: 360, height: 130 } })
    await signIn(page, '/workbench/rental-orders/' + id, MERCHANT)
    const record = async (button: string, note: string) => {
      await page.getByRole('button', { name: '刷新', exact: true }).click()
      await page.getByRole('button', { name: button, exact: true }).click()
      const modal = page.getByRole('dialog')
      await modal.getByPlaceholder(/设备编号、配件/).fill(note)
      await modal.getByTestId('rental-proof-file').setInputFiles({ name: '签收单.png', mimeType: 'image/png', buffer: slip })
      await expect(modal.getByAltText('本次签收单预览')).toBeVisible()
      await page.locator('.el-dialog').screenshot({ path: info.outputPath('record.png'), animations: 'disabled' })
      await modal.getByRole('button', { name: '提交', exact: true }).click()
      await confirm(page, '提交')
      await expect(modal).toBeHidden()
    }
    await record('录入交接', '设备及配件齐全')
    const first = (await read()).handoverRecord
    expect(first.reviewState).toBe('PENDING')
    const stranger = await signUpByApi(request, randomPhone())
    const privateUrl = url + '/records/' + first.revision + '/proof'
    expect((await request.get(privateUrl, { headers: stranger.headers })).status()).toBe(404)
    expect((await request.get(privateUrl, { headers: buyer.headers })).headers()['cache-control']).toContain('no-store')
    await openSignedIn(mobile, buyer.token, '/pages/rental/order?rentalOrderId=' + id)
    await mobile.getByTestId('rental-view-proof').click()
    await expect(mobile.getByTestId('rental-proof-image')).toBeVisible()
    await mobile.getByTestId('rental-dispute').click()
    await mobile.getByTestId('rental-dispute-reason').locator('textarea').fill('少一块电池，请核实')
    await mobile.getByTestId('rental-dispute-submit').click()
    await expect(mobile.getByTestId('rental-order-handover-tag')).toHaveText('异议处理中')
    await expect(mobile.getByTestId('rental-order-action')).toHaveCount(0)
    const frozen = await request.post(url + '/handover-confirmation?revision=' + first.revision, { headers: buyer.headers })
    expect(frozen.status()).toBe(409)
    const contractNo = (await read()).contract.contractNo
    await signIn(ops, '/lookup/rental-records', 'dev-operator')
    const review = async (action: string, reason: string) => {
      await ops.getByRole('button', { name: '刷新', exact: true }).click()
      await ops.getByRole('row').filter({ hasText: contractNo }).getByText('处理', { exact: true }).click()
      const modal = ops.getByRole('dialog')
      await expect(modal.locator('.proof img')).toBeVisible()
      await modal.locator('textarea').fill(reason)
      await ops.locator('.el-dialog').screenshot({ path: info.outputPath('review.png'), animations: 'disabled' })
      await modal.getByRole('button', { name: action }).click()
      await confirm(ops, action)
      await expect(modal).toBeHidden()
    }
    await review('退回重录', '请核实电池数量并重新上传签收单')
    await record('改交接记录', '已补齐两块电池')
    const second = (await read()).handoverRecord
    expect(second.revision).not.toBe(first.revision)
    expect(second.reviewState).toBe('PENDING')
    expect((await request.post(url + '/handover-confirmation?revision=' + first.revision, { headers: buyer.headers })).ok()).toBe(false)
    await review('凭证有效', '已核实双方签收及两块电池')
    await mobile.reload()
    await expect(mobile.getByTestId('rental-auto-rule')).toContainText('签收单已核验')
    for (const width of [320, 375, 430]) {
      await mobile.setViewportSize({ width, height: 820 })
      await mobile.getByTestId('rental-order-handover').evaluate(node => node.scrollIntoView({ block: 'center' }))
      await mobile.getByTestId('rental-order-handover').screenshot({ path: info.outputPath('handover-' + width + '.png') })
      expect(await mobile.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    expect((await read()).rentStartedAt).toBeNull()
    // 仅将这条测试签收单的等待时间向前移，等真实定时任务扫描。
    expect(psql(`UPDATE rental_record SET recorded_at = now() - interval '25 hours', version=version+1
      WHERE order_id='${id}' AND revision='${second.revision}' AND review_state='VERIFIED' RETURNING kind;`)).toBe('HANDOVER')
    await expect.poll(async () => (await read()).status, { timeout: 85000, intervals: [2000, 4000] }).toBe('IN_USE')
    const used = await read()
    expect(used.handoverRecord.confirmedVia).toBe('AUTO')
    expect(used.rentStartedAt).toBe(second.occurredAt)
    await record('录入归还', '两块电池与设备完好归还')
    await mobile.reload()
    await mobile.getByTestId('rental-order-action').click()
    await mobile.getByTestId('rental-confirm-go').click()
    await expect(mobile.getByTestId('rental-order')).toHaveAttribute('data-status', 'ENDED')
    const ended = await read()
    expect(ended.endedAt).toBe(ended.returnRecord.occurredAt)
    expect(ended.returnRecord.confirmedVia).toBe('CUSTOMER')
    expect(ended.contract.totalMinor).toBe(85000)
  } finally {
    await mobile.close()
    await ops.close()
  }
})

test('商家报价、修改商品单价，App 买家比较后选定最新报价', async ({ page, context, request }) => {
  const buyer = await signUpByApi(request, randomPhone())
  const selected = offerId('203', '1')
  const { inquiryId } = await json(await request.post(API + '/api/v1/mall/inquiries', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: {
      productId: 'c2000000-0000-4000-8000-000000000203', cityCode: CITY, requirement: '测绘无人机',
      quantity: 2, expectedDate: null, offerIds: [selected] },
  }))
  await signIn(page, '/workbench/mall-inquiries/' + inquiryId, MERCHANT)
  const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: '报价', exact: true }).click()
  await dialog.getByPlaceholder('单位：元').fill('698')
  await dialog.getByPlaceholder(/M350/).fill('测绘版 RTK')
  await dialog.getByPlaceholder(/付款后几天交付/).fill('2')
  await dialog.getByRole('button', { name: '报价', exact: true }).click()
  await confirm(page, '确认报价')
  await page.getByRole('button', { name: '改价', exact: true }).click()
  await expect(dialog.getByPlaceholder('单位：元')).toHaveValue('698.00')
  await dialog.getByPlaceholder('单位：元').fill('599')
  await dialog.getByRole('button', { name: '改价', exact: true }).click()
  await confirm(page, '确认改价')
  await expect(page.getByRole('dialog', { name: /^改价：/ })).toBeHidden()
  const mobile = await context.newPage()
  await openSignedIn(mobile, buyer.token, '/pages/mall/inquiry-quotes?inquiryId=' + inquiryId)
  const card = mobile.getByTestId('inquiry-quote-' + selected)
  await expect(card.getByTestId('inquiry-quote-total')).toContainText(/1,?198/)
  await card.getByTestId('inquiry-quote-choose').click()
  await mobile.getByTestId('inquiry-confirm-go').click()
  await expect(mobile.getByTestId('inquiry-quotes')).toHaveAttribute('data-status', 'CHOSEN')
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await expect(page.getByText(/客户选中了你们的报价/)).toBeVisible()
})

test('巡检需求两家真实报价，中选机构安排进场、履约并在 App 验收', async ({ page, context, request }) => {
  // 此用例串行覆盖两家报价、预约、两次支付和完整履约；每次页面操作仍限时 15 秒。
  test.setTimeout(300_000)
  const buyer = await signUpByApi(request, randomPhone())
  const otherBuyer = await signUpByApi(request, randomPhone())
  const otherProvider = await apiLogin(request, MERCHANT)
  expect(otherProvider).toBeTruthy()
  const mobile = await context.newPage()
  mobile.setDefaultTimeout(15_000)
  page.setDefaultTimeout(15_000)
  await openSignedIn(mobile, buyer.token, '/pages/demand/publish?type=INSPECTION')
  await chooseDongying(mobile)
  await mobile.getByTestId('demand-address').locator('input').fill('东营园区架空线路')
  await mobile.getByTestId('demand-scope').locator('input').fill('两公里配电线路')
  const created = mobile.waitForResponse(r => r.url().endsWith('/api/v1/demands') && r.request().method() === 'POST')
  await mobile.getByTestId('demand-submit').click()
  const demand = await (await created).json()
  await expect(mobile.getByTestId('demand-list')).toBeVisible()
  const quotePath = '/api/v1/provider/demands/' + demand.demandId + '/quote'
  const rival = await json(await request.put(API + quotePath, { headers: otherProvider!.headers, data: {
    amountMinor: 30000, serviceMethod: 'ROBOT_DOG', method: '地面巡检', schedule: '下周进场', durationDays: 2, deliverables: '报告', validUntil: deadline(),
  } }))
  await signIn(page, '/workbench/demands/' + demand.demandId, 'dev-provider')
  await page.getByRole('button', { name: '报价', exact: true }).click()
  const quoteForm = page.getByRole('dialog')
  await quoteForm.getByPlaceholder('比如 12800').fill('205')
  await quoteForm.getByTestId('quote-method').click()
  await expect(page.getByRole('option')).toHaveText(['机器人', '机器狗', '无人机'])
  await page.getByRole('listbox').screenshot({ path: test.info().outputPath('inspection-methods.png') })
  await page.getByRole('option', { name: '无人机', exact: true }).click()
  await quoteForm.getByLabel('方案说明').fill('红外巡检')
  await quoteForm.getByPlaceholder(/3 天内进场/).fill('三天内')
  await quoteForm.getByPlaceholder(/巡检报告、隐患清单/).fill('巡检报告')
  const firstVisitDate = new Date(Date.now() + 32 * 3_600_000).toISOString().slice(0, 10) // 北京时间明天
  const firstVisit = quoteForm.getByLabel('首次进场', { exact: true })
  await firstVisit.fill(firstVisitDate)
  await firstVisit.press('Enter')
  await quoteForm.getByRole('button', { name: '提交报价' }).click()
  const quoted = page.waitForResponse(r => r.url().endsWith(quotePath) && r.request().method() === 'PUT')
  await confirm(page, '提交报价')
  const { myQuote } = await (await quoted).json()
  expect(myQuote.quoteId).not.toBe(rival.myQuote.quoteId)
  expect(myQuote.serviceMethod).toBe('UAV')
  await openSignedIn(mobile, buyer.token, '/pages/demand/quotes?demandId=' + demand.demandId)
  await expect(mobile.getByTestId('demand-summary')).toContainText('2 家已报价')
  await expect(mobile.getByTestId('demand-quote-' + rival.myQuote.quoteId)).toContainText('机器狗')
  await mobile.getByTestId('demand-compare').click()
  await expect(mobile.getByTestId('demand-compare-table')).toContainText('¥300')
  await expect(mobile.getByTestId('demand-compare-table')).toContainText('¥205')
  await mobile.getByTestId('demand-back').click()
  await mobile.getByTestId('demand-quote-choose-' + myQuote.quoteId).click()
  await mobile.getByTestId('demand-confirm-go').click()
  await mobile.getByTestId('demand-inspection-booking').click()
  const path = '/api/v1/inspection/demand-fulfillments/' + demand.demandId
  const source = await json(await request.get(API + path, { headers: buyer.headers }))
  expect(source.quoteId).toBe(myQuote.quoteId)
  expect(source.amountMinor).toBe(20500)
  expect(source.serviceMethod).toBe('UAV')
  expect(Number(psql("SELECT count(*) FROM inspection_service s JOIN inspection_service_city c ON c.service_id=s.id WHERE s.provider_id='" + source.providerId + "' AND s.status='ACTIVE' AND c.status='ACTIVE' AND c.city_code='" + CITY + "'"))).toBeGreaterThan(1)
  expect((await request.get(API + path, { headers: otherBuyer.headers })).status()).toBe(404)
  expect(source).not.toHaveProperty('services')
  await expect(mobile.getByTestId('fulfillment-chosen-quote')).toContainText('无人机')
  await expect(mobile.getByTestId('fulfillment-chosen-quote')).toContainText('红外巡检')
  await expect(mobile.getByTestId('fulfillment-chosen-quote')).toContainText('¥205')
  await expect(mobile.getByText('东营园区架空线路', { exact: true })).toBeVisible()
  await expect(mobile.locator('.booking-items')).toHaveCount(0)
  await mobile.getByTestId('fulfillment-location').click()
  await mobile.getByTestId('map-pick-place-road-88').click()
  await mobile.getByTestId('map-pick-confirm').click()
  await expect(mobile.getByTestId('fulfillment-location')).toContainText('示例路 88 号')
  await mobile.getByTestId('fulfillment-contact').locator('input').fill('验收员')
  await mobile.getByTestId('fulfillment-mobile').locator('input').fill('13800000000')
  await expect(mobile.getByTestId('booking-agreement')).toHaveCount(0)
  const blocked = mobile.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST')
  await mobile.getByTestId('fulfillment-submit').click()
  expect((await (await blocked).json()).code).toBe('ACCOUNT_AGREEMENTS_REQUIRED')
  await expect(mobile.getByTestId('account-consent-accept')).toBeVisible()
  // Race the actual App submission with an independent request carrying the same business data.
  const concurrent = mobile.waitForRequest(r => r.url().endsWith(path) && r.method() === 'POST')
    .then(sent => request.post(API + path, {
      headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: sent.postDataJSON(),
    }))
  const saved = mobile.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST')
  await mobile.getByTestId('account-consent-accept').click()
  const submitted = await saved
  expect(submitted.ok(), await submitted.text()).toBe(true)
  const reservation = await submitted.json()
  expect(reservation).toMatchObject({ serviceId: null, preferredServiceDate: null, inspectionItems: [] })
  const queue = await json(await request.get(API + '/api/v1/provider/inspection/reservations', { headers: (await apiLogin(request, 'dev-provider'))!.headers }))
  expect(queue.items.some((item: { reservationId: string }) => item.reservationId === reservation.id)).toBe(false)
  const second = await concurrent
  expect([submitted.status(), second.status()].sort()).toEqual([200, 201])
  expect((await json(second)).id).toBe(reservation.id)
  await expect(mobile.getByTestId('booking-submitted-status')).toBeVisible()
  const original = submitted.request().postDataJSON()
  const conflict = await request.post(API + path, {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: { ...original, contact: { ...original.contact, name: '更换联系人' } },
  })
  expect(conflict.status()).toBe(409)
  expect(psql("SELECT count(*) FROM demand_inspection_booking WHERE demand_id='" + demand.demandId + "'")).toBe('1')
  const detail = await json(await request.get(API + '/api/v1/inspection/reservations/' + reservation.id, { headers: buyer.headers }))
  expect(detail.demandSource).toMatchObject({ demandId: demand.demandId, quoteId: myQuote.quoteId, amountMinor: 20500 })
  expect((await request.get(API + '/api/v1/provider/inspection/reservations/' + reservation.id, { headers: otherProvider!.headers })).status()).toBe(404)
  expect((await request.post(API + path, { headers: { ...otherBuyer.headers, 'Idempotency-Key': randomUUID() }, data: submitted.request().postDataJSON() })).status()).toBe(404)
  await openSignedIn(mobile, buyer.token, '/pages/demand/quotes?demandId=' + demand.demandId)
  await expect(mobile.getByTestId('demand-inspection-booking')).toHaveText('查看履约进度')
  await mobile.getByTestId('demand-inspection-booking').click()
  await expect(mobile).toHaveURL(new RegExp(reservation.id))
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page.getByTestId('demand-linked-reservation').click()
  await expect(page.getByTestId('inspection-demand-source')).toContainText('205')
  await page.getByRole('button', { name: '安排进场', exact: true }).click()
  const planForm = page.getByRole('dialog', { name: '安排进场', exact: true })
  await expect(planForm.getByText('中选总价')).toBeVisible()
  await expect(planForm.getByPlaceholder('单价（元）')).toHaveCount(0)
  const arrival = planForm.getByRole('combobox', { name: '进场时间', exact: true })
  await planForm.getByRole('button', { name: '09:00', exact: true }).click()
  await expect(arrival).toHaveValue('09:00')
  await arrival.fill('09:30')
  await arrival.press('Enter')
  await expect(arrival).toHaveValue('09:30')
  await planForm.getByRole('button', { name: '发送进场安排' }).click()
  const posted = page.waitForResponse(r => r.url().endsWith('/plans') && r.request().method() === 'POST')
  await confirm(page, '发送')
  const plan = await (await posted).json()
  const tampered = (await posted).request().postDataJSON()
  tampered.changeNote = '验收金额校验'
  tampered.planItems[0].unitPriceMinor += 1
  const provider = (await apiLogin(request, 'dev-provider'))!
  const currentExecution = await json(await request.get(API + '/api/v1/inspection/reservations/' + reservation.id, { headers: provider.headers }))
  const mismatch = await request.post((await posted).url(), { headers: { ...provider.headers,
    'If-Match': '"' + currentExecution.version + '"', 'Idempotency-Key': randomUUID() }, data: tampered })
  expect((await mismatch.json()).code).toBe('INSPECTION_QUOTE_AMOUNT_MISMATCH')
  expect(plan.totalAmountMinor).toBe(20500)
  expect(plan.visits[0].plannedDate).toBe(firstVisitDate)
  expect(plan.visits[0].arrivalTime).toMatch(/^09:30/)
  await openSignedIn(mobile, buyer.token, '/pages/service/inspection/plan-confirmation?planId=' + plan.id)
  await expect(mobile.getByText(/09:30/, { exact: false }).first()).toBeVisible()
  await mobile.locator('uni-button.plan-confirmation__agreement').click()
  const confirmed = mobile.waitForResponse(r => r.url().endsWith('/confirm') && r.request().method() === 'POST')
  await mobile.locator('uni-button.plan-confirmation__confirm').click()
  const order = await (await confirmed).json()
  expect(psql("SELECT pilot_dispatch_eligible FROM inspection_service_order WHERE id='" + order.id + "'")).toBe('t')
  await test.step('中选服务商履约，客户验收及支付尾款', () =>
    fulfillInspectionVisit(request, page, mobile, buyer, order))
})

test('无目录服务的中选机构按报价完成现场资料，沿用需求发布时确认的地图点', async ({ page, request }) => {
  const buyer = await signUpByApi(request, randomPhone())
  const provider = await apiLogin(request, MERCHANT)
  expect(provider).toBeTruthy()
  const demand = await json(await request.post(API + '/api/v1/demands', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
    data: { submit: true, type: 'INSPECTION', cityCode: CITY, address: '东营测试园区', longitude: 118.5, latitude: 37.4, scope: '设备巡检', deliverables: ['INSPECTION_REPORT'] },
  }))
  const path = API + '/api/v1/inspection/demand-fulfillments/' + demand.demandId
  expect((await request.get(path)).status()).toBe(401)
  expect((await request.get(path, { headers: buyer.headers })).status()).toBe(409)
  const { myQuote } = await json(await request.put(API + '/api/v1/provider/demands/' + demand.demandId + '/quote', {
    headers: provider!.headers,
    data: { amountMinor: 35000, serviceMethod: 'ROBOT', method: '巡查', schedule: '一周内', durationDays: 1, deliverables: '巡检报告', validUntil: deadline() },
  }))
  const current = await json(await request.get(API + '/api/v1/demands/' + demand.demandId, { headers: buyer.headers }))
  await json(await request.post(API + '/api/v1/demands/' + demand.demandId + '/choice', {
    headers: { ...buyer.headers, 'If-Match': '"' + current.version + '"' }, data: { quoteId: myQuote.quoteId, quoteVersion: myQuote.version },
  }))
  const source = await json(await request.get(path, { headers: buyer.headers }))
  expect(source).toMatchObject({ amountMinor: 35000, longitude: 118.5, latitude: 37.4 })
  expect(source).not.toHaveProperty('services')
  expect(psql("SELECT count(*) FROM inspection_service WHERE status='ACTIVE' AND provider_id='" + source.providerId + "'")).toBe('0')
  await acceptFixtureAgreements(request, buyer.headers)
  await openSignedIn(page, buyer.token, '/pages/service/inspection/booking?demandId=' + demand.demandId)
  await expect(page.getByTestId('fulfillment-location')).toContainText('东营测试园区')
  await page.getByTestId('fulfillment-contact').locator('input').fill('验收员')
  await page.getByTestId('fulfillment-mobile').locator('input').fill('13800000000')
  const saved = page.waitForResponse(r => r.url().endsWith('/demand-fulfillments/' + demand.demandId) && r.request().method() === 'POST')
  await page.getByTestId('fulfillment-submit').click()
  const execution = await json(await saved)
  expect(execution).toMatchObject({ serviceId: null, preferredServiceDate: null, serviceTitle: '巡查',
    providerId: source.providerId, demandSource: { quoteId: source.quoteId, amountMinor: 35000 } })
  await expect(page.getByTestId('booking-submitted-status')).toBeVisible()
})

test('服务商在指定城市仅上架一项目录服务，需求履约仍沿用独立报价', async ({ page, request }) => {
  const buyer = await signUpByApi(request, randomPhone())
  const provider = await apiLogin(request, 'dev-provider')
  expect(provider).toBeTruthy()
  // 给隔离库中的真实目录服务增加一条其他城市的覆盖，最后只移除本用例添加的覆盖行。
  const serviceId = '33333333-3333-3333-3333-333333333333'
  const city = psql("SELECT c.city_code FROM platform_city c WHERE c.status='ACTIVE' AND c.city_code NOT IN ('370100','370500') AND NOT EXISTS (SELECT 1 FROM inspection_service_city sc WHERE sc.city_code=c.city_code) ORDER BY c.city_code LIMIT 1")
  expect(city).toMatch(/^[0-9]{6}$/)
  psql("INSERT INTO inspection_service_city(service_id,city_code) VALUES ('" + serviceId + "','" + city + "')")
  try {
    const demand = await json(await request.post(API + '/api/v1/demands', {
      headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
      data: { submit: true, type: 'INSPECTION', cityCode: city, address: '验收作业点', scope: '独立报价', deliverables: ['INSPECTION_REPORT'] },
    }))
    const { myQuote } = await json(await request.put(API + '/api/v1/provider/demands/' + demand.demandId + '/quote', {
      headers: provider!.headers,
      data: { amountMinor: 669900, serviceMethod: 'ROBOT_DOG', method: '机器狗巡检', schedule: '三天内进场', durationDays: 1, deliverables: '巡检报告', validUntil: deadline() },
    }))
    const current = await json(await request.get(API + '/api/v1/demands/' + demand.demandId, { headers: buyer.headers }))
    await json(await request.post(API + '/api/v1/demands/' + demand.demandId + '/choice', {
      headers: { ...buyer.headers, 'If-Match': '"' + current.version + '"' }, data: { quoteId: myQuote.quoteId, quoteVersion: myQuote.version },
    }))
    const path = API + '/api/v1/inspection/demand-fulfillments/' + demand.demandId
    const source = await json(await request.get(path, { headers: buyer.headers }))
    expect(source).toMatchObject({ amountMinor: 669900, serviceMethod: 'ROBOT_DOG', summary: '机器狗巡检', reservationId: null })
    expect(source).not.toHaveProperty('services')
    await acceptFixtureAgreements(request, buyer.headers)
    await openSignedIn(page, buyer.token, '/pages/demand/quotes?demandId=' + demand.demandId)
    await page.getByTestId('demand-inspection-booking').click()
    await expect(page.getByTestId('fulfillment-chosen-quote')).toContainText('机器狗巡检')
    await expect(page.getByTestId('fulfillment-chosen-quote')).toContainText('¥6,699')
    await expect(page.getByTestId('fulfillment-submit')).toBeVisible()
    await expect(page.locator('.booking-items')).toHaveCount(0)
    const execution = await json(await request.post(path, { headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
      data: { location: { address: '验收作业点', longitude: 117, latitude: 36 }, contact: { name: '张工', mobile: '13800000000' } } }))
    expect(execution).toMatchObject({ serviceId: null, serviceTitle: '机器狗巡检', inspectionItems: [], demandSource: { amountMinor: 669900, serviceMethod: 'ROBOT_DOG' } })
  } finally {
    psql("DELETE FROM inspection_service_city WHERE service_id='" + serviceId + "' AND city_code='" + city + "'")
  }
})

test('巡检方案修订、排班、现场进度，按已确认方案上传 PDF 后由客户在 App 验收', async ({ page, context, request }) => {
  test.setTimeout(180_000)
  const buyer = await signUpByApi(request, randomPhone())
  await acceptFixtureAgreements(request, buyer.headers)
  const provider = await apiLogin(request, 'dev-provider')
  expect(provider).toBeTruthy()
  const serviceId = '33333333-3333-3333-3333-333333333333'
  const startDate = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10)
  const days: Array<{ serviceDate: string, slots: Array<{ slotCode: string, availability: string }> }> =
    await json(await request.get(API + '/api/v1/inspection/services/' + serviceId + '/available-time-slots', {
      headers: buyer.headers, params: { cityCode: CITY, startDate, days: 10 },
    }))
  const available = days.flatMap(day => day.slots.filter(slot => slot.availability === 'AVAILABLE')
    .map(slot => ({ preferredServiceDate: day.serviceDate, preferredTimeSlotCode: slot.slotCode })))[0]
  if (!available) throw new Error('隔离测试城市未来十天没有可预约的巡检时段')
  const { preferredServiceDate, preferredTimeSlotCode } = available
  const reservation = await json(await request.post(API + '/api/v1/inspection/reservations', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
    data: { serviceId, cityCode: CITY,
      location: { address: '东营巡检园区', longitude: 118.5, latitude: 37.4 }, lineLengthMeters: 500,
      preferredServiceDate, preferredTimeSlotCode, inspectionItemCodes: ['POWER_LINE'],
      attachmentFileIds: [], contact: { name: '验收员', mobile: '13800000000' }, agreementVersion: '2026-07', agreementAccepted: true },
  }))
  const path = '/api/v1/provider/inspection/reservations/' + reservation.id + '/plans'
  const draft = { providerId: reservation.providerId, validUntil: deadline(), visits: [{ plannedDate: preferredServiceDate }],
    summary: '园区专项巡检', scopeSummary: '检查配电设备', serviceMethods: [{ code: 'THERMAL', label: '红外巡检' }],
    deliveryTerms: { reportDueHours: 25, mediaRetentionDays: 91 }, currency: 'CNY',
    planItems: [{ code: 'THERMAL', name: '设备热成像', quantity: 2, unit: '组', unitPriceMinor: 10250 }],
    deliverables: [{ code: 'REPORT', name: '设备温度报告', fileType: 'INSPECTION_REPORT' }] }
  const first = await json(await request.post(API + path, { headers: {
    ...provider!.headers, 'Idempotency-Key': randomUUID(), 'If-Match': `"${reservation.version}"`,
  }, data: draft }))
  await signIn(page, '/workbench/inspection/' + reservation.id, 'dev-provider')
  await page.getByRole('button', { name: '再发一版方案' }).click()
  const dialog = page.getByRole('dialog', { name: '再发一版方案', exact: true })
  await expect(dialog.getByPlaceholder('单价（元）')).toHaveValue('102.50')
  const note = '复核报价无变化，补充上门说明'
  await dialog.getByPlaceholder('这一版改了什么，客户会看到').fill(note)
  await dialog.getByRole('button', { name: '发布方案' }).click()
  const published = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST')
  await confirm(page, '发布')
  const revised = await published
  expect(revised.ok()).toBe(true)
  const plan = await revised.json()
  for (const field of ['validUntil', 'visits', 'summary', 'scopeSummary', 'serviceMethods', 'deliveryTerms', 'planItems', 'deliverables', 'totalAmountMinor']) {
    expect(plan[field], field).toEqual(first[field])
  }
  expect(plan.planVersion).toBe(2)
  const mobile = await context.newPage()
  await openSignedIn(mobile, buyer.token, '/pages/service/inspection/plan-confirmation?planId=' + first.id)
  await expect(mobile.getByText(note, { exact: false }).first()).toBeVisible()
  const order = await json(await request.post(API + '/api/v1/inspection/plans/' + plan.id + '/confirm', {
    headers: { ...buyer.headers, 'If-Match': `"${plan.version}"`, 'Idempotency-Key': randomUUID() },
    data: { agreementVersion: 'inspection-plan-v2', agreementAccepted: true },
  }))
  await fulfillInspectionVisit(request, page, mobile, buyer, order)
})

async function fulfillInspectionVisit(
  request: APIRequestContext, page: Page, mobile: Page, buyer: Awaited<ReturnType<typeof signUpByApi>>,
  order: { id: string; visits: Array<{ id: string }> },
) {
  await payInspectionNode(request, buyer, order.id, 1)
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page.getByRole('button', { name: '安排人员和设备' }).click()
  const team = page.getByRole('dialog', { name: '安排人员和设备' })
  await team.getByRole('button', { name: '加人员' }).click()
  await team.getByPlaceholder('姓名或班组').fill('巡检测试班组')
  await team.getByPlaceholder(/设备名称/).fill('热成像设备')
  await team.getByRole('button', { name: '保存', exact: true }).click()
  await confirm(page, '保存')
  await expect(team).toBeHidden()
  for (const action of ['排期', '开始巡检', '记一条进度', '现场完成']) {
    await page.getByRole('button', { name: action, exact: true }).click()
    const title = '第 1 次巡检：' + action
    const step = page.locator('.el-dialog').filter({ has: page.getByText(title, { exact: true }) })
    if (action === '记一条进度') await step.getByPlaceholder(/已完成一半/).fill('配电设备已复核')
    await step.getByRole('button', { name: '确认', exact: true }).click()
    await confirm(page, '确认')
    await expect(step).toBeHidden()
  }
  await publishAndAcceptInspection(request, page, mobile, buyer, order)
}

test('机构为已签到的活动参与人录入并更正成绩，客户 App 读取最终结果', async ({ page, context, request }) => {
  const buyer = await signUpByApi(request, randomPhone())
  const provider = await apiLogin(request, 'dev-provider')
  expect(provider).toBeTruthy()
  const activityId = randomUUID()
  const sessionId = randomUUID()
  // 专用场次允许测试控制“报名开放、签到、活动结束”三个时点。
  psql(`INSERT INTO activity (id, organizer_id, type, title, city_code, venue_name, venue_address, price_mode, status)
    SELECT '${activityId}', default_organization_id, 'OPEN_DAY', '成绩录入验收', '370500', '体验馆', '东营园区', 'FREE', 'PUBLISHED'
    FROM identity_user WHERE login_name='dev-provider';
    INSERT INTO activity_session (id, activity_id, starts_at, ends_at, check_in_opens_at, enrollment_closes_at, capacity)
    VALUES ('${sessionId}', '${activityId}', now()+interval '20 minutes', now()+interval '1 hour',
      now()-interval '10 minutes', now()+interval '15 minutes', 3);`)
  const people = await json(await request.get(API + '/api/v1/activity-participants', { headers: buyer.headers }))
  const enrollment = await json(await request.post(API + '/api/v1/activity-enrollments', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: {
      activityId, sessionId, participantIds: [people.items[0].participantId], noticeAgreed: true },
  }))
  const ticket = enrollment.tickets[0]
  await json(await request.post(API + '/api/v1/activity-checkins', { headers: provider!.headers, data: { ticketCode: ticket.ticketCode } }))
  psql(`UPDATE activity_session SET starts_at=now()-interval '2 hours', ends_at=now()-interval '1 hour',
    check_in_opens_at=now()-interval '3 hours', enrollment_closes_at=now()-interval '2 hours' WHERE id='${sessionId}';`)
  await signIn(page, '/workbench/activity-results/' + sessionId, 'dev-provider')
  await expect(page.getByRole('button', { name: '录入结果' })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  const retry = page.getByRole('button', { name: '重新加载' })
  await expect(retry).toBeVisible()
  await expect(page.getByRole('button', { name: '录入结果' })).toHaveCount(0)
  await context.setOffline(false)
  await retry.click()
  await page.getByRole('button', { name: '录入结果' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByPlaceholder(/完成任务/).fill('4/5')
  await dialog.getByRole('button', { name: '录入', exact: true }).click()
  await page.getByRole('button', { name: '修改结果' }).click()
  await expect(dialog.getByPlaceholder(/完成任务/)).toHaveValue('4/5')
  await dialog.getByPlaceholder(/完成任务/).fill('5/5')
  await dialog.getByPlaceholder(/完赛证书/).fill('已发放完赛证书')
  await dialog.getByRole('button', { name: '保存修改' }).click()
  await expect(dialog).toBeHidden()
  const mobile = await context.newPage()
  await openSignedIn(mobile, buyer.token, '/pages/activity/result?enrollmentId=' + enrollment.enrollmentId)
  await expect(mobile.getByTestId('activity-result-record-' + ticket.ticketId)).toContainText('5/5')
  await expect(mobile.getByTestId('activity-result-certificate')).toContainText('已发放完赛证书')
})
