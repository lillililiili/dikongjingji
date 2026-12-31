import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { createPilot, json } from './support/inspection-fulfillment'
import { createPaidFlightOrder, taskCommand as headers } from './support/service-flight-fixtures'
import { API, apiLogin, fakeWechatRefunds, latestRefundNo, MERCHANT, type Session } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off' })
test.describe.configure({ timeout: 120_000 })

const taskUrl = (id: string) => API + '/api/v1/pilot/service-order/tasks/' + id
const start = { eventCode: 'SERVICE_STARTED', message: '完成开工检查', deviceName: '实训无人机' }

async function publish(request: APIRequestContext, path: string, provider: Session, pilotId?: string) {
  return json(await request.post(path, {
    headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
    data: { title: '核对园区作业', plannedStartAt: new Date(Date.now() + 5 * 3600000).toISOString(), pilotId },
  }))
}

async function disable(request: APIRequestContext, provider: Session, pilot: Awaited<ReturnType<typeof createPilot>>) {
  await json(await request.put(API + '/api/v1/provider/pilots/' + pilot.id + '/status', {
    headers: headers(provider, pilot.version), data: { status: 'DISABLED' },
  }))
}

test('整单未开工时客户仍可取消已派作业的已付款订单，全额退款并撤销各次作业', async ({ request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const { buyer, orderPath, providerPath } = await createPaidFlightOrder(request, provider)
  const pilot = await createPilot(request, provider)
  const path = providerPath + '/flight-tasks'
  const assigned = await publish(request, path, provider, pilot.id)
  const open = await publish(request, path, provider)
  const reminders = () => request.get(API + '/api/v1/pilot/reminders', { headers: pilot.session.headers }).then(json)
  expect((await reminders()).items).toMatchObject([
    { source: 'PRO_SERVICE', kind: 'ASSIGNED', visitId: assigned.id, read: false },
  ])
  const before = await json(await request.get(orderPath, { headers: buyer.headers }))
  expect(before.status).toBe('AWAITING_START')
  expect(before.payment.paidAt).toBeTruthy()
  expect(before.amountMinor).toBeGreaterThan(0)
  expect((await request.post(taskUrl(assigned.id) + '/progress-events', {
    headers: headers(pilot.session, assigned.version), data: start,
  })).status()).toBe(409)

  const cancelled = await json(await request.post(orderPath + '/cancel', {
    headers: headers(buyer, before.version), data: { reason: '现场安排取消' },
  }))
  expect(cancelled).toMatchObject({ status: 'CANCELLED', closedBy: 'CUSTOMER' })
  expect(cancelled.payment.refunds).toHaveLength(1)
  expect(cancelled.payment.refunds[0]).toMatchObject({ kind: 'CANCEL', amountMinor: before.amountMinor })
  await fakeWechatRefunds(request, latestRefundNo(before.payment.paidTradeOrderId))
  await expect.poll(async () => {
    const latest = await json(await request.get(orderPath, { headers: buyer.headers }))
    return latest.payment.refunds[0].status
  }).toBe('SUCCEEDED')
  const tasks = await json(await request.get(path, { headers: provider.headers }))
  expect(tasks.items).toHaveLength(2)
  for (const row of tasks.items) expect(row.status).toBe('CANCELLED')
  const notices = await reminders()
  expect(notices.items).toMatchObject([
    { source: 'PRO_SERVICE', kind: 'CANCELLED' },
    { source: 'PRO_SERVICE', kind: 'ASSIGNED' },
  ])
  expect(notices.items.every((item: { visitId?: string }) => !item.visitId)).toBe(true)
  expect((await request.get(taskUrl(assigned.id), { headers: pilot.session.headers })).status()).toBe(404)
  expect([404, 409, 412]).toContain((await request.post(taskUrl(assigned.id) + '/progress-events', {
    headers: headers(pilot.session, assigned.version), data: start,
  })).status())
  expect([404, 409, 412]).toContain((await request.post(taskUrl(open.id) + '/claim', {
    headers: headers(pilot.session, open.version),
  })).status())
})

test('跨机构隔离、并发抢单、停用后重新开放及进行中移交', async ({ request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const foreign = (await apiLogin(request, MERCHANT))!
  const { buyer, providerPath } = await createPaidFlightOrder(request, provider)
  const [a, b, other] = await Promise.all([createPilot(request, provider), createPilot(request, provider), createPilot(request, foreign)])
  const path = providerPath + '/flight-tasks'
  const open = await publish(request, path, provider)
  const url = taskUrl(open.id)
  const get = (s: Session) => request.get(url, { headers: s.headers })
  const claim = (s: Session, v: number) => request.post(url + '/claim', { headers: headers(s, v) })
  const workbench = async () => (await json(await request.get(path, { headers: provider.headers }))).items[0]
  expect((await request.get(path, { headers: foreign.headers })).status()).toBe(404)
  expect((await get(other.session)).status()).toBe(404)
  expect((await claim(other.session, open.version)).status()).toBe(404)
  expect((await get(buyer)).status()).toBe(403)
  expect((await request.get(path, { headers: a.session.headers })).status()).toBe(403)
  const publicDetail = await json(await get(a.session))
  expect(publicDetail.siteAddress ?? null).toBeNull()
  expect(publicDetail.contactName ?? null).toBeNull()
  expect(publicDetail.contactMobileMasked ?? null).toBeNull()

  const claims = await Promise.all([claim(a.session, open.version), claim(b.session, open.version)])
  expect(claims.filter((result) => result.status() === 204)).toHaveLength(1)
  expect([409, 412]).toContain(claims.find((result) => !result.ok())?.status())
  const winner = claims[0].ok() ? a : b
  const runnerUp = claims[0].ok() ? b : a
  expect((await get(runnerUp.session)).status()).toBe(404)
  expect(await workbench()).toMatchObject({ status: 'ASSIGNED', pilotId: winner.id })
  await disable(request, provider, winner)
  const reopened = await json(await get(runnerUp.session))
  expect(reopened.status).toBe('AVAILABLE')
  expect((await claim(runnerUp.session, reopened.version)).status()).toBe(204)

  const order = await json(await request.get(providerPath, { headers: provider.headers }))
  await json(await request.post(providerPath + '/start', { headers: headers(provider, order.version) }))
  const claimed = await json(await get(runnerUp.session))
  expect((await request.post(url + '/progress-events', { headers: headers(runnerUp.session, claimed.version), data: start })).status()).toBe(204)
  expect(await workbench()).toMatchObject({ status: 'IN_PROGRESS', canTransfer: false })
  await disable(request, provider, runnerUp)
  expect((await get(runnerUp.session)).status()).toBe(401)
  const stalled = await workbench()
  expect(stalled).toMatchObject({ status: 'IN_PROGRESS', canTransfer: true, pilotId: runnerUp.id })
  const replacement = await createPilot(request, provider)
  const moved = await json(await request.put(path + '/' + open.id + '/pilot', {
    headers: headers(provider, stalled.version), data: { pilotId: replacement.id },
  }))
  expect(moved).toMatchObject({ status: 'IN_PROGRESS', canTransfer: false, pilotId: replacement.id })
  expect((await request.post(url + '/progress-events', {
    headers: headers(replacement.session, moved.version), data: { eventCode: 'SERVICE_COMPLETED', message: '接续完成现场作业' },
  })).status()).toBe(204)
  const done = await workbench()
  expect(done.status).toBe('COMPLETED')
  expect(done.progress.filter((event: { eventCode: string }) => event.eventCode === 'SERVICE_STARTED')).toHaveLength(1)
})
