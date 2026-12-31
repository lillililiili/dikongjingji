import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './support/account-fixtures'
import { createPilotReservation, json } from './support/inspection-fulfillment'
import { testAdmin, testMobile } from './support/test-stack'
import { API, apiLogin, devPassword } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

async function publishReport(page: Page, name: string, reason?: string) {
  await page.getByRole('button', { name: '上传交付并发布' }).click()
  const form = page.getByRole('dialog', { name: '第 1 次巡检：上传交付并发布' })
  if (reason) {
    await expect(form).toContainText(reason)
    await expect(form).toContainText('请重新提交本次全部文件')
  }
  await form.locator('input[type=file][accept=".pdf"]').setInputFiles({
    name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\ninspection report ' + name + '\n%%EOF'),
  })
  await form.locator('.el-form-item').filter({ hasText: '巡检结果' }).getByRole('spinbutton').first().fill('500')
  await form.getByRole('button', { name: '上传并发布', exact: true }).click()
  const confirm = page.locator('.el-message-box')
  if (reason) await expect(confirm).toContainText('本次文件将整组替换原交付')
  const published = page.waitForResponse(r => r.url().endsWith('/delivery') && r.request().method() === 'POST')
  await confirm.getByRole('button', { name: '上传并发布', exact: true }).click()
  await json(await published)
}

test('巡检退回整改后须重新交付，客户只验收替换后的报告', async ({ browser, page, request }) => {
  test.setTimeout(120_000)
  const provider = (await apiLogin(request, 'dev-provider'))!
  const command = (version: number) => ({
    ...provider.headers, 'If-Match': '"' + version + '"', 'Idempotency-Key': randomUUID(),
  })
  // 独立预约，线下结算，使用本单临时人员和设备，不占用飞手账号。
  const { reservation, buyer, available } = await createPilotReservation(request)
  const date = available.preferredServiceDate
  const plan = await json(await request.post(API + '/api/v1/provider/inspection/reservations/' + reservation.id + '/plans', {
    headers: command(reservation.version), data: {
      providerId: reservation.providerId, paymentMode: 'NONE', validUntil: new Date(Date.now() + 48 * 3600000).toISOString(),
      visits: [{ plannedDate: date }], summary: '巡检整改验收', scopeSummary: '线路设备检查',
      serviceMethods: [{ code: 'THERMAL', label: '红外巡检' }], deliveryTerms: { reportDueHours: 24, mediaRetentionDays: 90 },
      currency: 'CNY', planItems: [{ code: 'THERMAL', name: '设备检查', quantity: 1, unit: '组', unitPriceMinor: 20000 }],
      deliverables: [{ code: 'REPORT', name: '检查报告', fileType: 'INSPECTION_REPORT' }],
    },
  }))
  const mobile = await browser.newPage({ baseURL: testMobile, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
  try {
    await openSignedIn(mobile, buyer.token, '/pages/service/inspection/plan-confirmation?planId=' + plan.id)
    await mobile.locator('uni-button.plan-confirmation__agreement').click()
    const confirmed = mobile.waitForResponse(r => r.url().endsWith('/confirm') && r.request().method() === 'POST')
    await mobile.locator('uni-button.plan-confirmation__confirm').click()
    const order = await json(await confirmed)
    expect(order).toMatchObject({ paymentMode: 'NONE', status: 'ARRANGING' })
    const visit = order.visits[0]
    const providerOrder = API + '/api/v1/provider/inspection/service-orders/' + order.id
    const visitPath = providerOrder + '/visits/' + visit.id
    const orderPath = API + '/api/v1/inspection/service-orders/' + order.id
    const customerVisit = orderPath + '/visits/' + visit.id
    const read = async (path: string) => json(await request.get(path, { headers: buyer.headers }))
    const attemptAcceptance = (version: number) => request.post(customerVisit + '/acceptance', {
      headers: { ...buyer.headers, 'If-Match': '"' + version + '"', 'Idempotency-Key': randomUUID() },
      data: { confirmed: true },
    })
    await json(await request.put(providerOrder + '/arrangement', {
      headers: command(order.version), data: { assignments: [
        { type: 'TEAM_MEMBER', resourceId: randomUUID(), displayName: '验收班组' },
        { type: 'DEVICE', resourceId: randomUUID(), displayName: '巡检设备' },
      ] },
    }))
    let current = await json(await request.put(visitPath + '/schedule', {
      headers: command(visit.version), data: { plannedStartAt: date + 'T09:00:00+08:00' },
    }))
    for (const [eventCode, message] of [['SERVICE_STARTED', '开始作业'], ['SERVICE_COMPLETED', '现场完成']]) {
      current = await json(await request.post(visitPath + '/progress-events', {
        headers: command(current.version), data: { eventCode, occurredAt: new Date().toISOString(), message },
      }))
    }

    await page.setViewportSize({ width: 1440, height: 960 })
    await page.goto(testAdmin + '/workbench/inspection/' + reservation.id)
    await page.locator('input[autocomplete=username]').fill('dev-provider')
    await page.locator('input[autocomplete=current-password]').fill(devPassword())
    await page.locator('form').getByRole('button', { name: '登录' }).click()
    await publishReport(page, '初次报告.pdf')
    const initial = await read(customerVisit + '/delivery')
    expect(initial).toMatchObject({ status: 'PUBLISHED', files: [{ displayName: '初次报告.pdf' }] })

    await openSignedIn(mobile, buyer.token, '/pages/service/inspection/delivery?serviceOrderId=' + order.id + '&visitId=' + visit.id)
    await expect(mobile.getByTestId('delivery-file-title-' + initial.files[0].fileId)).toBeVisible()
    const initialVersion = (await read(orderPath)).visits[0].version
    await mobile.getByTestId('delivery-rework').click()
    const reason = '请补充第 12 号塔红外检查记录'
    await mobile.locator('.rework-sheet__panel textarea').fill(reason)
    await mobile.getByTestId('rework-submit').click()
    const returned = mobile.waitForResponse(r => r.url() === customerVisit + '/rework' && r.request().method() === 'POST')
    await mobile.locator('.uni-modal__btn_primary').click()
    const ticket = await json(await returned)
    expect(ticket).toMatchObject({ reason, visitId: visit.id, deliveryRevision: 1 })
    await expect(mobile.getByTestId('delivery-returned')).toContainText(reason)
    await expect(mobile.locator('.delivery__accept')).toHaveCount(0)
    const rework = (await read(orderPath)).visits[0]
    expect(rework).toMatchObject({ status: 'REWORK', rework: { id: ticket.id, reason } })
    expect(rework.rework.resolvedAt ?? null).toBeNull()
    expect((await read(customerVisit + '/delivery')).status).toBe('RETURNED')
    // 同一退回请求重试不重复生成工单，整改期间即使拿到最新版本也不能验收。
    const replay = await json(await request.post(customerVisit + '/rework', {
      headers: { ...buyer.headers, 'If-Match': '"' + initialVersion + '"' }, data: { reason },
    }))
    expect(replay.id).toBe(ticket.id)
    expect((await attemptAcceptance(rework.version)).status()).toBe(409)

    await page.reload()
    await expect(page.getByText('客户退回整改：' + reason)).toBeVisible()
    await publishReport(page, '整改报告.pdf', reason)
    const replacement = await read(customerVisit + '/delivery')
    expect(replacement).toMatchObject({ status: 'PUBLISHED', files: [{ displayName: '整改报告.pdf' }] })
    expect(replacement.files[0].fileId).not.toBe(initial.files[0].fileId)
    expect((await read(orderPath)).visits[0].rework).toMatchObject({ id: ticket.id, resolvedAt: expect.any(String) })

    // 停留在初次交付页面的客户不能用旧版本直接验收新报告。
    expect((await attemptAcceptance(initialVersion)).status()).toBe(412)
    await mobile.reload()
    await expect(mobile.getByTestId('delivery-file-title-' + replacement.files[0].fileId)).toBeVisible()
    await expect(mobile.getByTestId('delivery-file-title-' + initial.files[0].fileId)).toHaveCount(0)
    await mobile.locator('.delivery__accept').click()
    await mobile.locator('.acceptance-sheet__confirm').click()
    await expect.poll(async () => (await read(orderPath)).status).toBe('ACCEPTED')
    const accepted = await read(customerVisit + '/delivery')
    expect(accepted).toMatchObject({ status: 'ACCEPTED', files: [{ fileId: replacement.files[0].fileId }] })
    await expect(mobile.locator('.delivery__accepted')).toBeVisible()
    await expect(mobile.getByTestId('delivery-rework')).toHaveCount(0)
    await expect(mobile.getByTestId('delivery-pay')).toHaveCount(0)
  } finally {
    await mobile.close()
  }
})
