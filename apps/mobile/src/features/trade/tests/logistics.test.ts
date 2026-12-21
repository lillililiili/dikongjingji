import { describe, expect, it } from 'vitest'
import { describeLogistics, stageLabel, timeline } from '../application/logistics-view'
import { detailActions, listCardActions, listCardHint } from '../application/order-view'
import type { LogisticsEvent, LogisticsSummary, OrderLogistics } from '../domain/logistics'
import { EXPRESS_DELIVERY, NOW, tradeOrder } from './trade-fixtures'

const latest: LogisticsEvent = {
  id: 'scan', stage: 'SIGNED', occurredAt: '2026-11-18T04:00:00Z', description: '承运商已记录签收，请核对包裹',
}
const summary: LogisticsSummary = { latest, sync: 'FINISHED', syncedAt: '2026-11-18T04:01:30Z' }
const detail: OrderLogistics = {
  orderId: 'o1', orderNo: 'M1', merchantId: 'm1', carrierName: '顺丰速运', trackingNo: 'TEST123456',
  shippedAt: '2026-11-18T02:00:00Z', summary, events: [latest],
}

describe('商城订单物流', () => {
  it('承运商签收后仍由买家确认，列表显示最新扫描，时间线保留商家发货', () => {
    const order = tradeOrder({
      status: 'SHIPPED',
      delivery: { ...EXPRESS_DELIVERY, shippedAt: detail.shippedAt, logistics: summary, trackingNo: detail.trackingNo },
    })
    expect(describeLogistics(summary).title).toBe('物流已签收')
    expect(listCardActions(order, NOW)).toEqual(['LOGISTICS', 'CONFIRM_RECEIPT'])
    expect(detailActions(order, NOW)).toEqual(['CONFIRM_RECEIPT'])
    expect(listCardHint(order, NOW)?.text).toBe('11/18 12:00 承运商已记录签收，请核对包裹')
    expect(timeline(detail).map(row => row.stage)).toEqual(['SIGNED', 'SHIPPED'])
    expect(timeline({ ...detail, events: [] }).map(row => row.stage)).toEqual(['SHIPPED'])
  })

  it('没有揽收记录时不提前报揽收，同步失败保留上次轨迹', () => {
    const pending = describeLogistics({ sync: 'PENDING', latest: null, syncedAt: null })
    expect(pending.title).toBe('商家已发货')
    expect(pending.text).toContain('暂无揽收记录')
    const failed = describeLogistics({ ...summary, sync: 'FAILED' })
    expect(failed.text).toBe(latest.description)
    expect(failed.notice).toContain('更新失败')
    expect(describeLogistics({ sync: 'FAILED', latest: null, syncedAt: null }).title).not.toBe('物流异常')
    expect(stageLabel('READY_FOR_PICKUP')).toBe('待取件')
    expect(stageLabel('RETURNING')).toBe('退回中')
    expect(stageLabel('RETURNED')).toBe('已退回')
  })

  it.each(['DISABLED', 'UNSUPPORTED', 'INVALID'] as const)('未开通或无法核验 %s 可查看运单', sync => {
    expect(describeLogistics({ sync, latest: null, syncedAt: null }).action).toBe('查看运单')
  })
})
