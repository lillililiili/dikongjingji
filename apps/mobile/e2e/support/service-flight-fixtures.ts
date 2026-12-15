import { randomUUID } from 'node:crypto'
import type { APIRequestContext } from '@playwright/test'
import { randomPhone, signUpByApi } from './account-fixtures'
import { json } from './inspection-fulfillment'
import { API, CITY, fakeWechatPays, openPaymentNo, type Session } from './trade-fixtures'

const providerId = '22222222-2222-2222-2222-222222222222'
const futureDay = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
export const taskCommand = (session: Session, version: number) => ({
  ...session.headers, 'If-Match': '"' + version + '"', 'Idempotency-Key': randomUUID(),
})

// Each scenario owns its buyer and order. Pay with the isolated, signed test callback.
export async function createPaidFlightOrder(
  request: APIRequestContext,
  provider: Session,
  type: 'AERIAL' | 'SURVEY' | 'MAINTENANCE' | 'TECH_SUPPORT' = 'AERIAL',
  surveyMethod = 'UAV_SURVEY',
) {
  const work = {
    AERIAL: { scope: '园区宣传片素材采集', deliverable: 'PHOTOS', result: '影像资料' },
    SURVEY: { scope: '园区地形测绘', deliverable: 'SURVEY_REPORT', result: '测绘报告' },
    MAINTENANCE: { scope: '园区设备维护', deliverable: 'REPAIR_RECORD', result: '维修记录' },
    TECH_SUPPORT: { scope: '设备操作技术支持', deliverable: 'SERVICE_RECORD', result: '服务记录' },
  }[type]
  const buyer = await signUpByApi(request, randomPhone())
  const demand = await json(await request.post(API + '/api/v1/demands', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
    data: { type, cityCode: CITY, address: '验收园区东门', scope: work.scope,
      dueDate: futureDay(10), deliverables: [work.deliverable], quoteScope: 'INVITE', invitedProviderIds: [providerId], submit: true },
  }))
  const demandPath = API + '/api/v1/demands/' + demand.demandId
  await json(await request.put(API + '/api/v1/provider/demands/' + demand.demandId + '/quote', {
    headers: provider.headers, data: {
      serviceMethod: { AERIAL: 'UAV_AERIAL', SURVEY: surveyMethod, MAINTENANCE: 'ON_SITE_REPAIR', TECH_SUPPORT: 'REMOTE_SUPPORT' }[type],
      amountMinor: 10000, method: work.scope, schedule: '半天', durationDays: 1, deliverables: work.result,
      validUntil: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      lines: [{ name: work.scope, amountMinor: 10000 }],
    },
  }))
  const quotes = await json(await request.get(demandPath + '/quotes', { headers: buyer.headers }))
  const chosen = await json(await request.post(demandPath + '/choice', {
    headers: taskCommand(buyer, quotes.demandVersion),
    data: { quoteId: quotes.items[0].quoteId, quoteVersion: quotes.items[0].version },
  }))
  const orderId: string = chosen.serviceOrderId
  const orderPath = API + '/api/v1/service-orders/' + orderId
  const providerPath = API + '/api/v1/provider/service-orders/' + orderId
  const order = await json(await request.get(providerPath, { headers: provider.headers }))
  const planned = await json(await request.put(providerPath + '/plan', {
    headers: taskCommand(provider, order.version), data: { schedule: '按约定排期履约', terms: ['提交' + work.result] },
  }))
  await json(await request.post(orderPath + '/plan-confirmation', {
    headers: taskCommand(buyer, planned.version), data: { planVersion: planned.plan.version, agreed: true },
  }))
  const payment = await json(await request.post(orderPath + '/payments', { headers: buyer.headers }))
  await json(await request.post(API + '/api/v1/trade/orders/' + payment.tradeOrderId + '/payments', {
    headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() }, data: { channel: 'WECHAT_APP' },
  }))
  await fakeWechatPays(request, openPaymentNo(payment.tradeOrderId))
  return { buyer, orderId, orderPath, providerPath }
}
