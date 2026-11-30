import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { createPilot, createPilotTestOrder, json, payInspectionNode } from './support/inspection-fulfillment'
import { API, apiLogin, type Session } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off' })
test.describe.configure({ timeout: 90_000 })
const tasks = API + '/api/v1/pilot/inspection/tasks'
const headers = (session: Session, version: number, key = randomUUID()) =>
  ({ ...session.headers, 'If-Match': '"' + version + '"', 'Idempotency-Key': key })
const task = (request: APIRequestContext, pilot: Session, id: string) =>
  request.get(tasks + '/' + id, { headers: pilot.headers }).then(json)

test('多次巡检按次校验人员、设备和开工顺序，飞手进度重试只记一次', async ({ request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const ctx = await createPilotTestOrder(request, provider, 2)
  const first = await createPilot(request, provider)
  const second = await createPilot(request, provider)
  const [v1, v2] = ctx.order.visits
  const orderPath = API + '/api/v1/inspection/service-orders/' + ctx.order.id
  const secondPath = ctx.visitPath.replace(v1.id, v2.id)
  await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  for (const [visit, path] of [[v1, ctx.visitPath], [v2, secondPath]]) {
    await json(await request.put(path + '/schedule', {
      headers: headers(provider, visit.version), data: { plannedStartAt: visit.plannedDate + 'T09:00:00+08:00' },
    }))
  }
  const secondOpen = await task(request, second.session, v2.id)
  const binding = await json(await request.put(secondPath + '/pilot', {
    headers: headers(provider, secondOpen.version), data: { pilotId: second.id },
  }))
  expect((await task(request, second.session, v2.id)).canStart).toBe(false)
  const startSecond = { eventCode: 'SERVICE_STARTED', message: '到场检查', deviceName: '第二次现场设备' }
  expect((await request.post(tasks + '/' + v2.id + '/progress-events', {
    headers: headers(second.session, binding.version), data: startSecond,
  })).status()).toBe(409)
  expect((await task(request, second.session, v2.id)).deviceName ?? null).toBeNull()
  await json(await request.delete(secondPath + '/pilot', { headers: headers(provider, binding.version) }))
  const open = await task(request, first.session, v1.id)
  expect((await request.post(tasks + '/' + v1.id + '/claim', { headers: headers(first.session, open.version) })).status()).toBe(204)
  for (const [eventCode, message] of [['SERVICE_STARTED', '开工检查'], ['SERVICE_PROGRESS', '设备复核'], ['SERVICE_COMPLETED', '现场完成']]) {
    const current = await task(request, first.session, v1.id)
    const input = { headers: headers(first.session, current.version), data: {
      eventCode, message, ...(eventCode === 'SERVICE_STARTED' ? { deviceName: '第一次现场设备' } : {}),
    } }
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await request.post(tasks + '/' + v1.id + '/progress-events', input)).status()).toBe(204)
    }
  }
  const customer = await json(await request.get(orderPath, { headers: ctx.buyer.headers }))
  expect(customer.visits[0].progress.map((p: {eventCode: string}) => p.eventCode)).toEqual([
    'SERVICE_STARTED', 'SERVICE_PROGRESS', 'SERVICE_COMPLETED',
  ])
  expect(customer.visits[1].progress).toHaveLength(0)
  await expect.poll(async () => {
    const inbox = await json(await request.get(API + '/api/v1/notifications', { headers: ctx.buyer.headers }))
    return inbox.items.filter((m: { eventCode: string, target: { id: string, subId?: string } }) =>
      m.target.id === ctx.order.id && m.target.subId === v1.id && m.eventCode === 'INSPECTION_PILOT_SERVICE_PROGRESS').length
  }, { timeout: 20_000 }).toBe(1)
  const vacant = await task(request, second.session, v2.id)
  const operatorStart = (version: number) => request.post(secondPath + '/progress-events', {
    headers: headers(provider, version),
    data: { eventCode: 'SERVICE_STARTED', occurredAt: new Date().toISOString(), message: '开始第二次巡检' },
  })
  // 第一次巡检由飞手带来的现场设备和人员，只能覆盖第一次。
  expect((await operatorStart(vacant.version)).status()).toBe(409)
  const assigned = await json(await request.put(secondPath + '/pilot', {
    headers: headers(provider, vacant.version), data: { pilotId: second.id },
  }))
  expect((await operatorStart(assigned.version)).status()).toBe(409)
  expect((await task(request, second.session, v2.id)).canStart).toBe(true)
  expect((await request.post(tasks + '/' + v2.id + '/progress-events', {
    headers: headers(second.session, assigned.version), data: startSecond,
  })).status()).toBe(204)
  const active = await task(request, second.session, v2.id)
  expect(active).toMatchObject({ status: 'IN_PROGRESS', deviceName: startSecond.deviceName })
  expect((await request.delete(secondPath + '/pilot', { headers: headers(provider, active.version) })).status()).toBe(409)
})

test('工作台预先安排的公用人员和设备仍可开工，已开工的无飞手任务退出大厅', async ({ request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const ctx = await createPilotTestOrder(request, provider)
  const pilot = await createPilot(request, provider)
  await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  const order = await json(await request.get(API + '/api/v1/inspection/service-orders/' + ctx.order.id, { headers: ctx.buyer.headers }))
  const assignments = [
    { type: 'TEAM_MEMBER', resourceId: randomUUID(), displayName: '巡检班组' },
    { type: 'DEVICE', resourceId: randomUUID(), displayName: '公用巡检设备' },
  ]
  await json(await request.put(API + '/api/v1/provider/inspection/service-orders/' + ctx.order.id + '/arrangement', {
    headers: headers(provider, order.version), data: { assignments },
  }))
  const scheduled = await json(await request.put(ctx.visitPath + '/schedule', {
    headers: headers(provider, ctx.visit.version), data: { plannedStartAt: ctx.date + 'T09:00:00+08:00' },
  }))
  expect((await task(request, pilot.session, ctx.visit.id)).status).toBe('AVAILABLE')
  const started = await json(await request.post(ctx.visitPath + '/progress-events', {
    headers: headers(provider, scheduled.version),
    data: { eventCode: 'SERVICE_STARTED', occurredAt: new Date().toISOString(), message: '工作台开工' },
  }))
  expect(started.status).toBe('IN_PROGRESS')
  expect((await request.get(tasks + '/' + ctx.visit.id, { headers: pilot.session.headers })).status()).toBe(404)
})

test('客户申请改期经服务商确认，飞手看到新日期、收到一次通知并可退回等待重排的任务', async ({ request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const ctx = await createPilotTestOrder(request, provider)
  const pilot = await createPilot(request, provider)
  await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  const scheduled = await json(await request.put(ctx.visitPath + '/schedule', {
    headers: headers(provider, ctx.visit.version), data: { plannedStartAt: ctx.date + 'T09:00:00+08:00' },
  }))
  const assigned = await json(await request.put(ctx.visitPath + '/pilot', {
    headers: headers(provider, scheduled.version), data: { pilotId: pilot.id },
  }))
  const nextDate = new Date(ctx.date)
  nextDate.setUTCDate(nextDate.getUTCDate() + 3)
  const requestedDate = nextDate.toISOString().slice(0, 10)
  const customerPath = ctx.visitPath.replace('/v1/provider/', '/v1/')
  const change = await json(await request.post(customerPath + '/reschedule-requests', {
    headers: headers(ctx.buyer, assigned.version), data: { requestedDate, reason: '现场施工调整' },
  }))
  for (let attempt = 0; attempt < 2; attempt++) {
    await json(await request.post(ctx.visitPath + '/reschedule-requests/' + change.id + '/decision', {
      headers: provider.headers, data: { decision: 'APPROVE' },
    }))
  }
  const after = await task(request, pilot.session, ctx.visit.id)
  expect(after).toMatchObject({ plannedDate: requestedDate, status: 'PENDING', canStart: false, canRelease: true })
  expect(after.plannedStartAt ?? null).toBeNull()
  const mine = await json(await request.get(tasks, { headers: pilot.session.headers, params: { scope: 'MINE', status: 'PENDING' } }))
  expect(mine.items).toEqual(expect.arrayContaining([expect.objectContaining({ visitId: ctx.visit.id, plannedDate: requestedDate })]))
  const reminders = () => request.get(API + '/api/v1/pilot/reminders', { headers: pilot.session.headers }).then(json)
  const messages = (await reminders()).items.filter((m: { body: string }) => m.body.includes('排期已变更'))
  expect(messages).toHaveLength(1)
  expect(messages[0].visitId).toBe(ctx.visit.id)
  expect((await request.post(tasks + '/' + ctx.visit.id + '/release', { headers: headers(pilot.session, after.version) })).status()).toBe(204)
  expect((await request.get(tasks + '/' + ctx.visit.id, { headers: pilot.session.headers })).status()).toBe(404)
  expect((await reminders()).items.every((m: {visitId?: string}) => !m.visitId)).toBe(true)
  const order = await json(await request.get(API + '/api/v1/inspection/service-orders/' + ctx.order.id, { headers: ctx.buyer.headers }))
  expect(order.visits[0].plannedDate).toBe(requestedDate)
  expect(order.visits[0].pilot ?? null).toBeNull()
  await json(await request.put(ctx.visitPath + '/schedule', {
    headers: headers(provider, order.visits[0].version), data: { plannedStartAt: requestedDate + 'T13:30:00+08:00' },
  }))
  expect((await task(request, pilot.session, ctx.visit.id)).status).toBe('AVAILABLE')
})
