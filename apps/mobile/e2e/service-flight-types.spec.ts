import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { createPilot, json } from './support/inspection-fulfillment'
import { createPaidFlightOrder, taskCommand } from './support/service-flight-fixtures'
import { API, apiLogin } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off' })

// 航拍的完整跨端流程见 service-flight.spec.ts，测绘根据中选的实际方式决定。
for (const [type, title, method] of [
  ['SURVEY', '园区航测外业采集', 'UAV_SURVEY'],
  ['SURVEY', '空地协同测绘', 'HYBRID_SURVEY'],
] as const) {
  test(`已付款的 ${method} 服务可按实际需要安排飞行作业`, async ({ request }) => {
    test.setTimeout(90_000)
    const provider = (await apiLogin(request, 'dev-provider'))!
    const { orderId, providerPath } = await createPaidFlightOrder(request, provider, type, method)
    const flightTasks = providerPath + '/flight-tasks'
    expect(await json(await request.get(flightTasks, { headers: provider.headers }))).toEqual({ items: [] })
    const pilot = await createPilot(request, provider)
    const published = await json(await request.post(flightTasks, {
      headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
      data: { title, plannedStartAt: new Date(Date.now() + 86_400_000).toISOString(), pilotId: pilot.id },
    }))
    expect(published).toMatchObject({ orderId, status: 'ASSIGNED', pilotId: pilot.id })
    const mine = await json(await request.get(API + '/api/v1/pilot/tasks', {
      headers: pilot.session.headers, params: { scope: 'MINE', status: 'PENDING' },
    }))
    expect(mine.total).toBe(1)
    expect(mine.items).toMatchObject([{
      source: 'PRO_SERVICE', visitId: published.id, orderId, serviceType: type, serviceName: title,
      status: 'PENDING', orderStatus: 'AWAITING_START', canStart: false,
    }])
  })
}

for (const [type, title] of [
  ['SURVEY', '纯地面测绘'],
  ['MAINTENANCE', '维修后的试飞确认'],
  ['TECH_SUPPORT', '现场操作带飞'],
] as const) {
  test(`已付款的 ${type} 服务不能安排飞行作业`, async ({ request }) => {
    test.setTimeout(90_000)
    const provider = (await apiLogin(request, 'dev-provider'))!
    const { providerPath } = await createPaidFlightOrder(request, provider, type, 'GROUND_SURVEY')
    const flightTasks = providerPath + '/flight-tasks'
    const refused = await request.post(flightTasks, {
      headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
      data: { title, plannedStartAt: new Date(Date.now() + 86_400_000).toISOString() },
    })
    expect(refused.status()).toBe(409)
    expect((await refused.json()).code).toBe('PILOT_STATE_CONFLICT')
    expect(await json(await request.get(flightTasks, { headers: provider.headers }))).toEqual({ items: [] })
  })
}

test('无需飞手的技术支持订单可直接由服务商开工交付、客户验收', async ({ request }) => {
  test.setTimeout(90_000)
  const provider = (await apiLogin(request, 'dev-provider'))!
  const { buyer, orderPath, providerPath } = await createPaidFlightOrder(request, provider, 'TECH_SUPPORT')
  const listTasks = () => request.get(providerPath + '/flight-tasks', { headers: provider.headers }).then(json)
  expect(await listTasks()).toEqual({ items: [] })
  const paid = await json(await request.get(orderPath, { headers: buyer.headers }))
  expect(paid).toMatchObject({ type: 'TECH_SUPPORT', status: 'AWAITING_START' })
  const started = await json(await request.post(providerPath + '/start', {
    headers: taskCommand(provider, paid.version),
  }))
  const delivered = await json(await request.post(providerPath + '/delivery', {
    headers: taskCommand(provider, started.version),
    data: { note: '已远程指导操作并提交本次服务记录', fileIds: [] },
  }))
  expect(delivered.status).toBe('DELIVERED')
  const accepted = await json(await request.post(orderPath + '/acceptance', {
    headers: taskCommand(buyer, delivered.version), data: { round: 1 },
  }))
  expect(accepted.status).toBe('COMPLETED')
  expect(await listTasks()).toEqual({ items: [] })
})
