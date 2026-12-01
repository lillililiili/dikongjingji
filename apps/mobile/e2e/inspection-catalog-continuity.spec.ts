import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { openSignedIn, randomPhone } from './support/account-fixtures'
import { createPilotTestOrder, json, payInspectionNode } from './support/inspection-fulfillment'
import { testAdmin, testMobile, testOrigin } from './support/test-stack'
import { API, apiLogin, fakeWechatRefunds, latestRefundNo, psql, type Session } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off' })
test.describe.configure({ timeout: 180_000 })

async function createServiceAsOperator(page: Page, request: APIRequestContext) {
  const base = API + '/api/v1/ops/inspection/services'
  await page.goto(testAdmin + '/inspection-services')
  await page.locator('input[autocomplete=username]').fill('dev-operator')
  await page.locator('input[autocomplete=current-password]').fill(process.env.DEV_OPERATOR_PASSWORD!)
  const authorized = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login'))
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  const { accessToken } = await json(await authorized)
  const headers = { Authorization: 'Bearer ' + accessToken }
  const sample = await json(await request.get(base + '/33333333-3333-3333-3333-333333333333', { headers }))
  const items = [{ title: '设备巡检' }]
  const created = await json(await request.post(base, { headers, data: {
    title: '目录调整验收' + randomUUID().slice(0, 8), summary: '测试库内的独立巡检服务',
    categoryCode: sample.categoryCode, providerId: sample.providerId, cityCodes: ['370500'],
    coverUrl: 'https://service-cover.example.test/inspection.png', priceMode: 'PROJECT_QUOTE',
    availability: 'RESERVABLE', primaryAction: 'RESERVE', includesReport: true, serviceMethods: ['UAV'],
    bookingItems: items, processSteps: items, deliverables: items,
  } }))
  const published = await json(await request.post(base + '/' + created.serviceId + '/publish', {
    headers, data: { version: created.version },
  }))
  return { serviceId: String(created.serviceId), itemCode: String(published.bookingItems[0].code), title: String(created.title) }
}

async function schedule(request: APIRequestContext, provider: Session, order: Awaited<ReturnType<typeof createPilotTestOrder>>) {
  await payInspectionNode(request, order.buyer, order.order.id, 1)
  await json(await request.put(order.visitPath + '/schedule', {
    headers: { ...provider.headers, 'If-Match': '"' + order.visit.version + '"', 'Idempotency-Key': randomUUID() },
    data: { plannedStartAt: order.date + 'T09:00:00+08:00' },
  }))
}

test('运营改为地面巡检后，已开工的飞手能完工、客户能看进度，新预约不进入飞手大厅', async ({ browser, page, request }) => {
  test.skip(!process.env.E2E_PILOT_URL || !process.env.DEV_OPERATOR_PASSWORD, '需要独立测试栈的飞手端和运营账号')
  const service = await createServiceAsOperator(page, request)
  const provider = (await apiLogin(request, 'dev-provider'))!
  const original = await createPilotTestOrder(request, provider, 1, service)
  await schedule(request, provider, original)

  const mobile = randomPhone()
  const issued = await json(await request.post(API + '/api/v1/provider/pilots', {
    headers: { ...provider.headers, 'Idempotency-Key': randomUUID() }, data: { mobile, displayName: '验收飞手' },
  }))
  const pilotUrl = testOrigin(process.env.E2E_PILOT_URL, 5198)
  const pilot = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await pilot.goto(pilotUrl)
  await pilot.locator('#phone input').fill(mobile)
  await pilot.locator('#password input').fill(issued.initialPassword)
  await pilot.getByText('我已阅读并同意', { exact: true }).click()
  const loggedIn = pilot.waitForResponse(r => r.url().endsWith('/api/v1/auth/login'))
  await pilot.getByText('登录飞手端', { exact: true }).click()
  const pilotHeaders = { Authorization: 'Bearer ' + (await json(await loggedIn)).accessToken }
  await expect(pilot).toHaveURL(/pages\/hall/)
  const detailUrl = pilotUrl + '/#/pages/detail?id=' + original.visit.id
  await pilot.goto(detailUrl)
  await pilot.getByText('抢单', { exact: true }).click()
  await pilot.getByText('开工', { exact: true }).click()
  await pilot.locator('#equipment input').fill('巡检测试设备')
  await pilot.getByText('我已到达作业现场并核对设备').click()
  await pilot.getByText('确认开工', { exact: true }).click()
  await expect(pilot.getByText('记录进度', { exact: true })).toBeVisible()

  await page.getByPlaceholder('标题或服务编号').fill(service.title)
  await page.getByRole('button', { name: '查询', exact: true }).click()
  const row = page.getByRole('row').filter({ hasText: service.title })
  await expect(row).toContainText('业务录入')
  await row.getByText(service.title, { exact: true }).click()
  await expect(page).toHaveURL(url => url.pathname.endsWith('/' + service.serviceId))
  const directory = '**/api/v1/platform/cities'
  await page.route(directory, route => route.fulfill({ status: 503, json: {} }))
  await page.reload()
  const cityField = page.locator('.el-form-item').filter({ hasText: '覆盖城市' })
  await expect(cityField).toContainText('城市目录加载失败')
  await expect(cityField.locator('input').first()).toBeDisabled()
  await page.unroute(directory)
  const reloaded = page.waitForResponse(r => r.url().endsWith('/api/v1/platform/cities') && r.ok())
  await cityField.getByRole('button', { name: '重新加载' }).click()
  expect((await reloaded).status()).toBe(200)
  await expect(cityField).toContainText('东营')
  const methods = page.locator('.el-form-item').filter({ hasText: '巡检方式' })
  await methods.getByText('机器人', { exact: true }).click()
  await methods.getByText('无人机', { exact: true }).click()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  const updated = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/' + service.serviceId))
  await page.locator('.el-message-box').getByRole('button', { name: '保存', exact: true }).click()
  expect((await json(await updated)).serviceMethods).toEqual(['ROBOT'])

  await pilot.goto(pilotUrl + '/#/pages/tasks')
  await pilot.getByRole('button', { name: '进行中', exact: true }).click()
  await pilot.locator('[data-visit-id="' + original.visit.id + '"]').getByRole('button', { name: '查看详情' }).click()
  const progress = '目录修改后的现场记录'
  await pilot.getByText('记录进度', { exact: true }).click()
  await pilot.locator('textarea').fill(progress)
  await pilot.getByText('提交进度', { exact: true }).click()
  await expect(pilot.getByText(progress, { exact: true }).first()).toBeVisible()
  await pilot.getByText('现场完成', { exact: true }).click()
  await pilot.locator('.uni-modal__btn_primary').click()
  await expect(pilot.locator('.outcome')).toBeVisible()
  await pilot.reload()
  await expect(pilot.locator('.outcome')).toBeVisible()

  const customer = await browser.newPage({ baseURL: testMobile, viewport: { width: 390, height: 844 } })
  await openSignedIn(customer, original.buyer.token, '/pages/service/inspection/fulfillment?serviceOrderId=' + original.order.id)
  await expect(customer.getByTestId('visit-row-1')).toContainText(progress)
  const ground = await createPilotTestOrder(request, provider, 1, service)
  await schedule(request, provider, ground)
  const tasks = API + '/api/v1/pilot/inspection/tasks'
  expect((await request.get(tasks + '/' + ground.visit.id, { headers: pilotHeaders })).status()).toBe(404)
  const hall = await json(await request.get(tasks, { headers: pilotHeaders, params: { scope: 'HALL' } }))
  expect(hall.items.map((t: { visitId: string }) => t.visitId)).not.toContain(ground.visit.id)
  await customer.close()
  await pilot.close()
})

test('客户在 App 取消已付首付的巡检，重复取消和退款通知后数据库仍只有一次全额退款', async ({ page, request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const ctx = await createPilotTestOrder(request, provider)
  const tradeId = await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  const orderUrl = API + '/api/v1/inspection/service-orders/' + ctx.order.id
  const before = await json(await request.get(orderUrl, { headers: ctx.buyer.headers }))
  const down = before.paymentNodes.find((n: { nodeType: string }) => n.nodeType === 'DOWN_PAYMENT')
  await openSignedIn(page, ctx.buyer.token, '/pages/service/inspection/fulfillment?serviceOrderId=' + ctx.order.id)
  await page.getByTestId('fulfillment-cancel').click()
  await page.locator('.uni-modal__btn_primary').click()
  await expect(page.getByTestId('fulfillment-cancelled')).toBeVisible()
  const replay = await json(await request.post(orderUrl + '/cancel', {
    headers: { ...ctx.buyer.headers, 'If-Match': '"' + before.version + '"', 'Idempotency-Key': randomUUID() },
    data: { reason: '确认已取消' },
  }))
  expect(replay.status).toBe('CANCELLED')
  await expect.poll(() => latestRefundNo(tradeId)).not.toBe('')
  const refund = latestRefundNo(tradeId)
  await fakeWechatRefunds(request, refund)
  await fakeWechatRefunds(request, refund)
  await expect.poll(() => psql(`SELECT count(*), sum(amount_minor), min(status) FROM trade_refund WHERE order_id='${tradeId}'`))
    .toBe('1|' + down.amountMinor + '|SUCCEEDED')
})
