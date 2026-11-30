import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { openSignedIn } from './support/account-fixtures'
import { createPilot, createPilotTestOrder, json, payInspectionNode } from './support/inspection-fulfillment'
import { createPaidFlightOrder, taskCommand } from './support/service-flight-fixtures'
import { testAdmin, testOrigin } from './support/test-stack'
import { API, apiLogin, devPassword } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off', viewport: { width: 1366, height: 900 } })
test.skip(!process.env.E2E_PILOT_URL, '需要独立测试库与飞手 H5')

test('服务商发布航拍作业与开工，飞手接单并完成，服务商交付后客户验收', async ({ page, browser, request }, testInfo) => {
  test.setTimeout(150_000)
  const provider = (await apiLogin(request, 'dev-provider'))!
  const { buyer, orderId, orderPath, providerPath } = await createPaidFlightOrder(request, provider)
  const pilot = await createPilot(request, provider)
  const pilotWeb = testOrigin(process.env.E2E_PILOT_URL, 5199)
  const readOrder = () => request.get(orderPath, { headers: buyer.headers }).then(json)

  await page.goto(testAdmin + '/workbench/service-orders/' + orderId)
  await page.locator('input[autocomplete=username]').fill('dev-provider')
  await page.locator('input[autocomplete=current-password]').fill(devPassword())
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  await page.getByRole('button', { name: '添加飞行作业' }).click()
  const dialog = page.getByRole('dialog', { name: '添加飞行作业' })
  const title = '园区外业采集 ' + orderId.slice(-8)
  await dialog.getByPlaceholder('例如：园区东区航拍').fill(title)
  const date = dialog.getByPlaceholder('选择日期与时间')
  await date.fill(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) + ' 09:30')
  await date.press('Enter')
  const created = page.waitForResponse(r => r.url().endsWith('/flight-tasks') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: '创建作业' }).click()
  const response = await created
  expect(response.status()).toBe(201)
  const task = await response.json()

  const phone = await browser.newPage({ viewport: { width: 375, height: 812 } })
  try {
    await phone.addInitScript(token => localStorage.setItem('pilot.accessToken', token), pilot.session.token)
    await phone.goto(pilotWeb + '/#/pages/hall')
    const ticket = phone.locator('[data-visit-id="' + task.id + '"]')
    await expect(phone.locator('.ticket').first()).toBeVisible()
    while (!await ticket.count()) {
      const count = await phone.locator('.ticket').count()
      await phone.getByRole('button', { name: '加载更多' }).click()
      await expect.poll(() => phone.locator('.ticket').count()).toBeGreaterThan(count)
    }
    await expect(ticket).toContainText(title)
    await expect(ticket).not.toContainText('验收园区东门')
    for (const width of [320, 375, 430]) {
      await phone.setViewportSize({ width, height: 812 })
      await ticket.scrollIntoViewIfNeeded()
      await expect(ticket.getByRole('button', { name: '抢单' })).toBeInViewport()
      expect(await ticket.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      await ticket.screenshot({ path: testInfo.outputPath('flight-hall-' + width + '.png') })
    }
    await ticket.getByRole('button', { name: '抢单' }).click()
    const current = phone.locator('uni-page:visible')
    await expect(current.getByText('验收园区东门', { exact: true })).toBeVisible()
    await expect(current.getByRole('button', { name: '开工', exact: true })).toBeDisabled()
    const taskPath = API + '/api/v1/pilot/service-order/tasks/' + task.id
    const claimed = await json(await request.get(taskPath, { headers: pilot.session.headers }))
    expect((await request.post(taskPath + '/progress-events', {
      headers: taskCommand(pilot.session, claimed.version),
      data: { eventCode: 'SERVICE_STARTED', message: '现场确认', deviceName: '采集设备' },
    })).status()).toBe(409)
    expect(await readOrder()).toMatchObject({ status: 'AWAITING_START', actions: { cancel: true } })

    await page.getByRole('button', { name: '标记开工', exact: true }).click()
    await page.locator('.el-message-box').getByRole('button', { name: '标记开工' }).click()
    await expect.poll(async () => (await readOrder()).status).toBe('IN_SERVICE')
    const inService = await readOrder()
    expect((await request.post(providerPath + '/delivery', { headers: taskCommand(provider, inService.version),
      data: { fileIds: [], note: '尚有未完成的采集' } })).status()).toBe(409)
    await phone.reload()
    await current.getByRole('button', { name: '开工', exact: true }).click()
    await current.locator('#equipment input').fill('航拍设备 1')
    await current.getByText('我已到达作业现场并核对设备').click()
    await current.getByRole('button', { name: '确认开工' }).click()
    await current.getByRole('button', { name: '记录进度' }).click()
    await current.locator('textarea').fill('东区采集完成')
    await current.getByRole('button', { name: '提交进度' }).click()
    await expect(current.getByText('东区采集完成').first()).toBeVisible()
    await current.getByRole('button', { name: '现场完成' }).click()
    const finished = phone.waitForResponse(r => r.url().endsWith('/progress-events') && r.request().method() === 'POST')
    await phone.locator('.uni-modal__btn_primary').click()
    expect((await finished).status()).toBe(204)
    expect((await readOrder()).status).toBe('IN_SERVICE')

    const file = await json(await request.post(providerPath + '/files', { headers: provider.headers, multipart: {
      file: { name: '航拍成果.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nfield result\n%%EOF') },
    } }))
    const delivered = await json(await request.post(providerPath + '/delivery', {
      headers: taskCommand(provider, (await readOrder()).version), data: { fileIds: [file.fileId], note: '影像整理完毕' },
    }))
    expect(delivered.status).toBe('DELIVERED')
    await openSignedIn(page, buyer.token, '/pages/service-order/delivery?orderId=' + orderId)
    await page.getByTestId('service-order-accept').click()
    await page.getByTestId('service-order-accept-sheet-go').click()
    await expect.poll(async () => (await readOrder()).status).toBe('COMPLETED')
  } finally {
    await phone.close()
  }
})

test('同一飞手的巡检与航拍按计划时间统一分页，旧巡检接口仍只列巡检', async ({ request }) => {
  test.setTimeout(90_000)
  const provider = (await apiLogin(request, 'dev-provider'))!
  const pilot = await createPilot(request, provider)
  const inspection = await createPilotTestOrder(request, provider)
  await payInspectionNode(request, inspection.buyer, inspection.order.id, 1)
  const scheduled = await json(await request.put(inspection.visitPath + '/schedule', {
    headers: taskCommand(provider, inspection.visit.version),
    data: { plannedStartAt: inspection.date + 'T09:00:00+08:00' },
  }))
  await json(await request.put(inspection.visitPath + '/pilot', {
    headers: taskCommand(provider, scheduled.version), data: { pilotId: pilot.id },
  }))
  const { providerPath } = await createPaidFlightOrder(request, provider)
  const flight = await json(await request.post(providerPath + '/flight-tasks', {
    headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
    data: { title: '外业分段采集', plannedStartAt: inspection.date + 'T08:00:00+08:00', pilotId: pilot.id },
  }))
  const list = (route: string, page: number) => request.get(API + '/api/v1/pilot/' + route,
    { headers: pilot.session.headers, params: { scope: 'MINE', status: 'PENDING', pageSize: 1, page } }).then(json)
  expect(await list('tasks', 1)).toMatchObject({ total: 2, items: [{ source: 'PRO_SERVICE', visitId: flight.id }] })
  expect(await list('tasks', 2)).toMatchObject({ total: 2, items: [{ source: 'INSPECTION', visitId: inspection.visit.id }] })
  expect(await list('inspection/tasks', 1)).toMatchObject({ total: 1, items: [{ visitId: inspection.visit.id }] })
})
