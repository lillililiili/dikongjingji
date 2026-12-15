import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { openSignedIn, randomPhone } from './support/account-fixtures'
import { createPilot, createPilotReservation, createPilotTestOrder, json, payInspectionNode, publishAndAcceptInspection } from './support/inspection-fulfillment'
import { testAdmin, testMobile, testOrigin } from './support/test-stack'
import { API, MERCHANT, apiLogin, devPassword, type Session } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off' })
test.describe.configure({ timeout: 180_000 })
const pilotWeb = testOrigin(process.env.E2E_PILOT_URL, 5198)
const pilots = API + '/api/v1/provider/pilots'
const tasks = API + '/api/v1/pilot/inspection/tasks'
const command = (session: Session, version: number, key = randomUUID()) =>
  ({ ...session.headers, 'If-Match': '"' + version + '"', 'Idempotency-Key': key })

async function operatorPage(page: Page) {
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto(testAdmin + '/workbench/pilots')
  await page.locator('input[autocomplete=username]').fill('dev-provider')
  await page.locator('input[autocomplete=current-password]').fill(devPassword())
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  await expect(page).toHaveURL(/workbench\/pilots$/)
}

async function publishAndSchedule(page: Page, mobile: Page, request: APIRequestContext, mode: '线下结算' | '在线支付') {
  const { buyer, address, reservation } = await createPilotReservation(request)
  await page.goto(testAdmin + '/workbench/inspection/' + reservation.id)
  await page.getByRole('button', { name: '出方案', exact: true }).click()
  const form = page.getByRole('dialog', { name: '出方案' })
  await form.getByPlaceholder('单价（元）').first().fill('68')
  const files = form.locator('.el-form-item').filter({ has: page.getByText('交付物', { exact: true }) })
  for (let i = 0; i < 3; i++) await files.getByRole('button', { name: '删除' }).first().click()
  await form.getByText(mode, { exact: true }).click()
  await form.getByRole('button', { name: '发布方案', exact: true }).click()
  const confirmation = page.locator('.el-message-box')
  await expect(confirmation).toContainText(mode)
  const published = page.waitForResponse(r => r.url().endsWith('/plans') && r.request().method() === 'POST')
  await confirmation.getByRole('button', { name: '发布', exact: true }).click()
  const plan = await json(await published)
  const online = mode === '在线支付'
  expect(plan.paymentNodes.map((node: { amountMinor: number }) => node.amountMinor)).toEqual(online ? [2040, 4760] : [])
  await openSignedIn(mobile, buyer.token, '/pages/service/inspection/plan-confirmation?planId=' + plan.id)
  await expect(mobile.getByText(mode, { exact: true })).toBeVisible()
  await mobile.locator('uni-button.plan-confirmation__agreement').click()
  const confirmed = mobile.waitForResponse(r => r.url().endsWith('/confirm') && r.request().method() === 'POST')
  await mobile.locator('uni-button.plan-confirmation__confirm').click()
  const order = await json(await confirmed)
  expect(order).toMatchObject(online ? { paymentMode: 'NODES', status: 'AWAITING_PAYMENT' }
    : { paymentMode: 'NONE', status: 'ARRANGING' })
  const visit = order.visits[0]
  await page.reload()
  const schedule = page.getByRole('button', { name: '排期', exact: true })
  if (online) {
    await expect(schedule).toBeDisabled()
    await expect(page.getByRole('button', { name: '指定飞手' })).toHaveCount(0)
    await payInspectionNode(request, buyer, order.id, 1)
    await page.reload()
  }
  await expect(schedule).toBeEnabled()
  await expect(page.getByRole('button', { name: '指定飞手' })).toHaveCount(0)
  await schedule.click()
  await page.getByRole('dialog', { name: /第 1 次巡检：排期/ }).getByRole('button', { name: '确认' }).click()
  await confirmation.getByRole('button', { name: '确认' }).click()
  await expect(page.getByText('待接单', { exact: true })).toBeVisible()
  return { buyer, address, order, visit, reservationId: reservation.id }
}

for (const mode of ['在线支付', '线下结算'] as const) test(mode + '：工作台开通与指定，飞手抢单登记现场，客户看到人员并验收报告', async ({ page, browser, request }) => {
  test.skip(!process.env.E2E_PILOT_URL, '需要独立飞手 H5，由测试栈的 E2E_PILOT_PORT 启动')
  await operatorPage(page)
  const customer = await browser.newPage({ viewport: { width: 390, height: 844 }, baseURL: testMobile })
  const ctx = await publishAndSchedule(page, customer, request, mode)
  await page.goto(testAdmin + '/workbench/pilots')
  await page.getByRole('button', { name: '开通飞手账号' }).click()
  const form = page.getByRole('dialog', { name: '开通飞手账号' })
  const mobile = randomPhone()
  const name = '验收飞手' + mobile.slice(-6)
  const field = (label: string) => form.locator('.el-form-item').filter({ hasText: label }).locator('input')
  await field('姓名').fill(name)
  await field('登录手机号').fill(mobile)
  await field('执照类型').fill('机构登记')
  await field('执照编号').fill('TEST-' + mobile)
  await field('有效期').fill('2032-12-31')
  await field('有效期').press('Enter')
  await form.getByRole('button', { name: '确认开通' }).click()
  const issued = page.getByRole('dialog', { name: '飞手账号已开通' })
  const password = await issued.locator('code').innerText()
  await issued.getByRole('button', { name: '已保存登录信息' }).click()
  await page.goto(testAdmin + '/workbench/inspection/' + ctx.reservationId)
  await page.getByRole('button', { name: '指定飞手' }).click()
  const allocation = page.getByRole('dialog', { name: /指定飞手/ })
  await allocation.getByRole('combobox').fill(name)
  await page.getByRole('option', { name: new RegExp(name) }).click()
  await allocation.getByRole('button', { name: '确认指定' }).click()
  await page.getByRole('button', { name: '收回', exact: true }).click()
  await page.locator('.el-message-box').getByRole('button', { name: '确认收回' }).click()
  await expect(page.getByText('待接单', { exact: true })).toBeVisible()

  const pilot = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await pilot.goto(pilotWeb)
  await pilot.locator('#phone input').fill(mobile)
  await pilot.locator('#password input').fill(password)
  await pilot.getByText('我已阅读并同意', { exact: true }).click()
  await pilot.getByText('登录飞手端', { exact: true }).click()
  await expect(pilot).toHaveURL(/pages\/hall/)
  const task = pilot.locator('[data-visit-id="' + ctx.visit.id + '"]')
  await expect(pilot.locator('.ticket').first()).toBeVisible()
  while (!await task.count()) {
    const count = await pilot.locator('.ticket').count()
    await pilot.getByRole('button', { name: '加载更多' }).click()
    await expect.poll(() => pilot.locator('.ticket').count()).toBeGreaterThan(count)
  }
  await task.getByRole('button', { name: '查看详情' }).click()
  await expect(pilot.getByText(ctx.address)).toHaveCount(0)
  await pilot.getByText('抢单', { exact: true }).click()
  await expect(pilot.getByText(ctx.address)).toBeVisible()
  await pilot.getByText('查看电话', { exact: true }).click()
  await pilot.locator('.uni-modal__btn_primary').click()
  await expect(pilot.getByText(/13800000000/)).toBeVisible()
  await openSignedIn(customer, ctx.buyer.token, '/pages/service/inspection/fulfillment?serviceOrderId=' + ctx.order.id)
  await expect(customer.getByText(name, { exact: false }).first()).toBeVisible()
  await pilot.getByText('开工', { exact: true }).click()
  await pilot.locator('#equipment input').fill('现场验收设备')
  await pilot.getByText('我已到达作业现场并核对设备').click()
  await pilot.getByText('确认开工', { exact: true }).click()
  await pilot.getByText('记录进度', { exact: true }).click()
  await pilot.locator('textarea').fill('设备检查完成')
  await pilot.getByText('提交进度', { exact: true }).click()
  await expect(pilot.getByText('设备检查完成', { exact: true }).first()).toBeVisible()
  await customer.bringToFront()
  await expect(customer.getByTestId('visit-row-1').getByText('设备检查完成', { exact: true })).toBeVisible({ timeout: 20_000 })
  await pilot.getByText('现场完成', { exact: true }).click()
  const completed = pilot.waitForResponse(r => r.url().endsWith('/' + ctx.visit.id + '/progress-events') && r.request().method() === 'POST')
  await pilot.locator('.uni-modal__btn_primary').click()
  expect((await completed).status()).toBe(204)
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await publishAndAcceptInspection(request, page, customer, ctx.buyer, ctx.order)
  await customer.close()
  await pilot.close()
})

test('两人同时接单、跨机构隔离、临期开工退单与改期、停用回收和失效会话', async ({ request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const ctx = await createPilotTestOrder(request, provider)
  const [a,b,other] = await Promise.all([createPilot(request, provider), createPilot(request, provider),
    createPilot(request, (await apiLogin(request, MERCHANT))!)])
  const detail = tasks + '/' + ctx.visit.id
  const get = (s: Session) => request.get(detail, { headers: s.headers })
  expect((await get(a.session)).status()).toBe(404)
  await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  const inOneHour = new Date(Date.now() + 3600000).toISOString()
  await json(await request.put(ctx.visitPath + '/schedule', { headers: command(provider, ctx.visit.version), data: { plannedStartAt: inOneHour } }))
  expect((await get(other.session)).status()).toBe(404)
  const available = await json(await get(a.session))
  expect(JSON.stringify(available)).not.toContain(ctx.address)
  expect(available.contactName ?? null).toBeNull()
  const claims = await Promise.all([a,b].map(p => request.post(detail + '/claim', { headers: command(p.session, available.version) })))
  expect(claims.filter(r => r.ok())).toHaveLength(1)
  const winner = claims[0].ok() ? a : b
  const loser = claims[0].ok() ? b : a
  expect((await get(loser.session)).status()).toBe(404)
  let active = await json(await get(winner.session))
  expect(active.canRelease).toBe(false)
  expect((await request.post(detail + '/release', { headers: command(winner.session, active.version) })).status()).toBe(409)
  await json(await request.put(ctx.visitPath + '/schedule', { headers: command(provider, active.version),
    data: { plannedStartAt: new Date(Date.now() + 5400000).toISOString() } }))
  active = await json(await get(winner.session))
  expect(active.canRelease).toBe(true)
  expect((await request.post(detail + '/release', { headers: command(winner.session, active.version) })).ok()).toBe(true)
  const reopened = await json(await get(loser.session))
  const claimHeaders = command(loser.session, reopened.version)
  expect((await request.post(detail + '/claim', { headers: claimHeaders })).ok()).toBe(true)
  expect((await request.post(detail + '/claim', { headers: claimHeaders })).ok()).toBe(true)
  await json(await request.put(pilots + '/' + loser.id + '/status', { headers: command(provider, loser.version), data: { status: 'DISABLED' } }))
  expect((await get(loser.session)).status()).toBe(401)
  expect((await json(await get(winner.session))).status).toBe('AVAILABLE')
  expect((await request.get(pilots, { headers: winner.session.headers })).status()).toBe(403)
  expect((await request.get(tasks, { headers: ctx.buyer.headers })).status()).toBe(403)
  const next = await json(await get(winner.session))
  await json(await request.put(ctx.visitPath + '/pilot', {
    headers: command(provider, next.version), data: { pilotId: winner.id },
  }))
  const orderUrl = API + '/api/v1/inspection/service-orders/' + ctx.order.id
  const currentOrder = await json(await request.get(orderUrl, { headers: ctx.buyer.headers }))
  await json(await request.post(orderUrl + '/cancel', {
    headers: command(ctx.buyer, currentOrder.version), data: { reason: '客户变更安排' },
  }))
  expect((await get(winner.session)).status()).toBe(404)
  const mine = await json(await request.get(tasks, { headers: winner.session.headers, params: { scope: 'MINE' } }))
  expect(mine.items.some((t: { visitId: string }) => t.visitId === ctx.visit.id)).toBe(false)
  const reminders = await json(await request.get(API + '/api/v1/pilot/reminders', { headers: winner.session.headers }))
  const cancelled = reminders.items.find((r: { body: string }) => r.body.includes('已取消'))
  expect(cancelled).toBeTruthy()
  expect(cancelled.visitId ?? null).toBeNull()
})
