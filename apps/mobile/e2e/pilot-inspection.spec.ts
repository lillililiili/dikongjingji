import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { acceptFixtureAgreements } from './support/consent'
import { openSignedIn, randomPhone, signUpByApi } from './support/account-fixtures'
import { createPilot, createPilotReservation, createPilotTestOrder, json, payInspectionNode, publishAndAcceptInspection } from './support/inspection-fulfillment'
import { testAdmin, testMobile, testOrigin } from './support/test-stack'
import { API, CITY, MERCHANT, apiLogin, devPassword, type Session } from './support/trade-fixtures'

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
  // 登录页的 redirect 参数也以 /workbench/pilots 结尾，等工作台加载后再打开订单。
  await expect(page.getByRole('button', { name: '开通飞手账号' })).toBeVisible()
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
    await pilot.getByRole('button', { name: '加载更多' }).press('Enter')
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
  await pilot.getByRole('button', { name: '现场完成', exact: true }).click()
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

for (const [serviceMethod, label, preferred] of [
  ['ROBOT', '机器人', undefined],
  ['ROBOT_DOG', '机器狗', undefined],
  ['UAV', '无人机', undefined],
  ['ROBOT', '机器人', 'ROBOT'],
] as const) {
  test('中选方式决定飞手派工，不能从方案说明推断 ' + serviceMethod + (preferred ? ' 旧需求' : ' 客户未指定'), async ({ request, page }) => {
    const provider = (await apiLogin(request, 'dev-provider'))!
    const buyer = await signUpByApi(request, randomPhone())
    await acceptFixtureAgreements(request, buyer.headers)
    const pilot = await createPilot(request, provider)
    const post = (type: string, method?: string) => request.post(API + '/api/v1/demands', {
      headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
      data: { submit: true, type, serviceMethod: method, cityCode: CITY, address: '东营测试园区',
        longitude: 118.5, latitude: 37.4, scope: '设备巡检', deliverables: ['INSPECTION_REPORT'] },
    })
    expect((await post('MAINTENANCE', 'UAV')).status()).toBe(400)
    const demand = await json(await post('INSPECTION', preferred))
    expect(demand.serviceMethod ?? null).toBe(preferred ?? null)
    const validUntil = new Date(Date.now() + 36 * 3_600_000).toISOString()
    const quote = (actual?: string) => request.put(API + '/api/v1/provider/demands/' + demand.demandId + '/quote', {
      headers: provider.headers,
      data: { amountMinor: 20000, serviceMethod: actual, method: '检查停放的无人机', schedule: '三天内进场',
        durationDays: 1, deliverables: '巡检报告', validUntil },
    })
    expect((await quote()).status()).toBe(400)
    expect((await quote('UAV_ROBOT')).status()).toBe(400)
    expect((await quote(preferred ? 'UAV' : 'ON_SITE_REPAIR')).status()).toBe(400)
    const { myQuote } = await json(await quote(serviceMethod))
    expect(myQuote.serviceMethod).toEqual(serviceMethod)
    const path = API + '/api/v1/demands/' + demand.demandId
    const current = await json(await request.get(path, { headers: buyer.headers }))
    await json(await request.post(path + '/choice', {
      headers: { ...buyer.headers, 'If-Match': '"' + current.version + '"' },
      data: { quoteId: myQuote.quoteId, quoteVersion: myQuote.version },
    }))
    const r = await json(await request.post(API + '/api/v1/inspection/demand-fulfillments/' + demand.demandId, {
      headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
      data: { location: { address: '验收作业点', longitude: 118.5, latitude: 37.4 }, contact: { name: '张工', mobile: '13800000000' } },
    }))
    const date = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
    const plan = await json(await request.post(API + '/api/v1/provider/inspection/reservations/' + r.id + '/plans', {
      headers: command(provider, r.version), data: {
        providerId: r.providerId, validUntil, paymentMode: 'NONE', visits: [{ plannedDate: date, arrivalTime: '14:00' }],
        summary: '设备巡检', scopeSummary: '检查设备', serviceMethods: [{ code: 'THERMAL', label: '红外巡检' }],
        deliveryTerms: { reportDueHours: 24, mediaRetentionDays: 90 }, currency: 'CNY',
        planItems: [{ code: 'THERMAL', name: '设备检查', quantity: 1, unit: '组', unitPriceMinor: 20000 }],
        deliverables: [{ code: 'REPORT', name: '检查报告', fileType: 'INSPECTION_REPORT' }],
      },
    }))
    expect(plan.serviceMethods[0].label).toEqual(label)
    expect(plan.serviceMethods.map((method: { code: string }) => method.code)).toEqual([serviceMethod, 'THERMAL'])
    const order = await json(await request.post(API + '/api/v1/inspection/plans/' + plan.id + '/confirm', {
      headers: command(buyer, plan.version), data: { agreementVersion: 'inspection-plan-v2', agreementAccepted: true },
    }))
    const visit = order.visits[0]
    const visitPath = API + '/api/v1/provider/inspection/service-orders/' + order.id + '/visits/' + visit.id
    const scheduled = await json(await request.put(visitPath + '/schedule', {
      headers: command(provider, visit.version), data: { plannedStartAt: date + 'T14:00:00+08:00' },
    }))
    const flying = serviceMethod === 'UAV'
    for (const url of [tasks, API + '/api/v1/pilot/tasks']) {
      const hall = await json(await request.get(url, { headers: pilot.session.headers, params: { scope: 'HALL', page: 1, pageSize: 100 } }))
      expect(hall.items.some((item: { visitId: string }) => item.visitId === visit.id)).toBe(flying)
    }
    await operatorPage(page)
    const assignments = await json(await request.get(
      API + '/api/v1/provider/inspection/service-orders/' + order.id + '/visit-pilots', { headers: provider.headers },
    ))
    expect(assignments.items.some((item: { visitId: string }) => item.visitId === visit.id)).toBe(flying)
    await page.goto(testAdmin + '/workbench/inspection/' + r.id)
    await expect(page.getByTestId('inspection-demand-source')).toContainText(label)
    await expect(page.getByRole('button', { name: '开始巡检', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '指定飞手' })).toHaveCount(flying ? 1 : 0)
    const detail = tasks + '/' + visit.id
    if (flying) {
      const task = await json(await request.get(detail, { headers: pilot.session.headers }))
      expect((await request.post(detail + '/claim', { headers: command(pilot.session, task.version) })).ok()).toBe(true)
    } else {
      expect((await request.get(detail, { headers: pilot.session.headers })).status()).toBe(404)
      expect((await request.post(detail + '/claim', { headers: command(pilot.session, scheduled.version) })).status()).toBe(404)
      expect((await request.put(visitPath + '/pilot', {
        headers: command(provider, scheduled.version), data: { pilotId: pilot.id },
      })).status()).toBe(409)
    }
  })
}
