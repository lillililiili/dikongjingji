import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { openSignedIn, randomPhone } from './support/account-fixtures'
import { createPilotTestOrder, json, payInspectionNode, publishAndAcceptInspection } from './support/inspection-fulfillment'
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
async function createPilot(request: APIRequestContext, operator: Session) {
  const mobile = randomPhone()
  const created = await json(await request.post(pilots, { headers: { ...operator.headers, 'Idempotency-Key': randomUUID() },
    data: { displayName: '飞手' + mobile.slice(-5), mobile, licenseType: '机构登记', licenseNumber: 'TEST-' + mobile, licenseValidUntil: '2032-12-31' } }))
  const auth = await json(await request.post(API + '/api/v1/auth/login', { data: { loginName: mobile, password: created.initialPassword } }))
  const session = { token: auth.accessToken, headers: { Authorization: 'Bearer ' + auth.accessToken } }
  return { session, id: created.pilot.id }
}

test('工作台开通与指定，飞手抢单登记现场，客户看到人员并验收报告', async ({ page, browser, request }) => {
  test.skip(!process.env.E2E_PILOT_URL, '需要独立飞手 H5，由测试栈的 E2E_PILOT_PORT 启动')
  const provider = (await apiLogin(request, 'dev-provider'))!
  const ctx = await createPilotTestOrder(request, provider)
  await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  await json(await request.put(ctx.visitPath + '/schedule', { headers: command(provider, ctx.visit.version),
    data: { plannedStartAt: ctx.date + 'T09:00:00+08:00' } }))
  await operatorPage(page)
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
  await pilot.goto(pilotWeb + '/#/pages/detail?id=' + ctx.visit.id)
  await expect(pilot.getByText(ctx.address)).toHaveCount(0)
  await pilot.getByText('抢单', { exact: true }).click()
  await expect(pilot.getByText(ctx.address)).toBeVisible()
  await pilot.getByText('查看电话', { exact: true }).click()
  await pilot.locator('.uni-modal__btn_primary').click()
  await expect(pilot.getByText(/13800000000/)).toBeVisible()
  const customer = await browser.newPage({ viewport: { width: 390, height: 844 }, baseURL: testMobile })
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
  const { items } = await json(await request.get(pilots, { headers: provider.headers }))
  const current = items.find((p: {id: string}) => p.id === loser.id)
  await json(await request.put(pilots + '/' + loser.id + '/status', { headers: command(provider, current.version), data: { status: 'DISABLED' } }))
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
