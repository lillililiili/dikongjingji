import { acceptFixtureAgreements } from './consent'
import { randomUUID } from 'node:crypto'
import { expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test'
import { openSignedIn, randomPhone, signUpByApi } from './account-fixtures'
import { API, CITY, fakeWechatPays, openPaymentNo, type Session } from './trade-fixtures'

export async function json(response: Pick<APIResponse, 'json' | 'ok' | 'status' | 'url'>) {
  const body = await response.json()
  expect(response.ok(), response.status() + ' ' + new URL(response.url()).pathname + ' ' + (body?.code ?? '')).toBe(true)
  return body
}

export async function payInspectionNode(request: APIRequestContext, buyer: Session, orderId: string, node: number) {
  const orderPath = API + '/api/v1/inspection/service-orders/' + orderId
  const { tradeOrderId } = await json(await request.post(orderPath + '/payment-nodes/' + node + '/payment', { headers: buyer.headers }))
  await json(await request.post(API + '/api/v1/trade/orders/' + tradeOrderId + '/payments', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: { channel: 'WECHAT_APP' },
  }))
  await fakeWechatPays(request, openPaymentNo(tradeOrderId))
  return tradeOrderId as string
}

export async function publishAndAcceptInspection(
  request: APIRequestContext, page: Page, mobile: Page, buyer: Session,
  order: { id: string; visits: Array<{ id: string }>; paymentMode?: 'NONE' | 'NODES' },
) {
  await page.getByRole('button', { name: '上传交付并发布' }).click()
  const delivery = page.getByRole('dialog', { name: '第 1 次巡检：上传交付并发布' })
  await expect(delivery.locator('input[type=file]')).toHaveCount(1)
  await delivery.locator('input[type=file][accept=".pdf"]').setInputFiles({
    name: '温度报告.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\ninspection report\n%%EOF'),
  })
  await delivery.locator('.el-form-item').filter({ hasText: '巡检结果' }).getByRole('spinbutton').first().fill('500')
  await delivery.getByRole('button', { name: '上传并发布', exact: true }).click()
  const publishDelivery = page.waitForResponse(r => r.url().endsWith('/delivery') && r.request().method() === 'POST')
  await page.locator('.el-message-box').getByRole('button', { name: '上传并发布', exact: true }).click()
  expect((await publishDelivery).ok()).toBe(true)
  await openSignedIn(mobile, buyer.token, '/pages/service/inspection/delivery?serviceOrderId=' + order.id + '&visitId=' + order.visits[0].id)
  await mobile.locator('.delivery__accept').click()
  await mobile.locator('.acceptance-sheet__confirm').click()
  if (order.paymentMode !== 'NONE') {
    await expect(mobile.getByTestId('delivery-pay')).toBeVisible()
    await payInspectionNode(request, buyer, order.id, 2)
  }
  await expect.poll(async () => (await json(await request.get(API + '/api/v1/inspection/service-orders/' + order.id, { headers: buyer.headers }))).status).toBe('ACCEPTED')
  if (order.paymentMode === 'NONE') await expect(mobile.getByTestId('delivery-pay')).toHaveCount(0)
}

export async function createPilot(request: APIRequestContext, operator: Session) {
  const mobile = randomPhone()
  const created = await json(await request.post(API + '/api/v1/provider/pilots', {
    headers: { ...operator.headers, 'Idempotency-Key': randomUUID() },
    data: { displayName: '飞手' + mobile.slice(-5), mobile, licenseType: '机构登记', licenseNumber: 'TEST-' + mobile, licenseValidUntil: '2032-12-31' },
  }))
  const auth = await json(await request.post(API + '/api/v1/auth/login', { data: { loginName: mobile, password: created.initialPassword } }))
  const session = { token: auth.accessToken, headers: { Authorization: 'Bearer ' + auth.accessToken } }
  return { session, id: created.pilot.id, version: created.pilot.version }
}

export async function createPilotReservation(request: APIRequestContext,
  service = { serviceId: '99999999-9999-4999-8999-999999999999', itemCode: 'POLE_TOWER' }) {
  const buyer = await signUpByApi(request, randomPhone())
  const { serviceId, itemCode } = service
  const startDate = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10)
  const days: { serviceDate: string, slots: { slotCode: string, availability: string }[] }[] = await json(
    await request.get(API + '/api/v1/inspection/services/' + serviceId + '/available-time-slots', {
      headers: buyer.headers, params: { cityCode: CITY, startDate, days: 9 },
    }))
  const available = days.flatMap(d => d.slots.filter(s => s.availability === 'AVAILABLE')
    .map(s => ({ preferredServiceDate: d.serviceDate, preferredTimeSlotCode: s.slotCode })))[0]
  if (!available) throw new Error('独立测试库缺少可预约巡检时段')
  const address = '验收园区私有现场 ' + randomUUID().slice(0, 8)
  await acceptFixtureAgreements(request, buyer.headers)
  const r = await json(await request.post(API + '/api/v1/inspection/reservations', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: {
      ...available, serviceId, cityCode: CITY, location: { address, longitude: 118.5, latitude: 37.4 },
      lineLengthMeters: 500, inspectionItemCodes: [itemCode], attachmentFileIds: [],
      contact: { name: '现场验收员', mobile: '13800000000' },
    },
  }))
  return { buyer, address, available, reservation: r }
}

export async function createPilotTestOrder(request: APIRequestContext, provider: Session, visitCount = 1,
  service?: { serviceId: string; itemCode: string }) {
  const { buyer, address, available, reservation: r } = await createPilotReservation(request, service)
  const plan = await json(await request.post(API + '/api/v1/provider/inspection/reservations/' + r.id + '/plans', {
    headers: { ...provider.headers, 'If-Match': '"' + r.version + '"', 'Idempotency-Key': randomUUID() }, data: {
      providerId: r.providerId, validUntil: new Date(Date.now() + 48 * 3600000).toISOString(),
      visits: Array.from({ length: visitCount }, (_, day) => {
        const date = new Date(available.preferredServiceDate)
        date.setUTCDate(date.getUTCDate() + day)
        return { plannedDate: date.toISOString().slice(0, 10) }
      }), summary: '巡检作业测试', scopeSummary: '检查设备',
      serviceMethods: [{ code: 'THERMAL', label: '红外巡检' }], deliveryTerms: { reportDueHours: 24, mediaRetentionDays: 90 },
      currency: 'CNY', planItems: [{ code: 'THERMAL', name: '设备检查', quantity: 1, unit: '组', unitPriceMinor: 20000 }],
      deliverables: [{ code: 'REPORT', name: '检查报告', fileType: 'INSPECTION_REPORT' }],
    },
  }))
  const order = await json(await request.post(API + '/api/v1/inspection/plans/' + plan.id + '/confirm', {
    headers: { ...buyer.headers, 'If-Match': '"' + plan.version + '"', 'Idempotency-Key': randomUUID() }, data: { agreementVersion: 'inspection-plan-v2', agreementAccepted: true },
  }))
  const visit = order.visits[0]
  const visitPath = API + '/api/v1/provider/inspection/service-orders/' + order.id + '/visits/' + visit.id
  return { buyer, address, order, visitPath, visit, reservationId: r.id, date: available.preferredServiceDate }
}
