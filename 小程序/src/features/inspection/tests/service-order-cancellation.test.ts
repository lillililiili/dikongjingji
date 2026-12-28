import { describe, expect, it } from 'vitest'

import {
  hasPaidDownPayment,
  requestServiceOrderCancellation,
} from '../application/service-flow/service-order-cancellation'
import type { InspectionServiceOrder } from '../data/service-flow/inspection-plan-api'
import fulfillmentPageSource from '../presentation/fulfillment/pages/InspectionFulfillmentPage.vue?raw'
import submittedPageSource from '../presentation/booking/pages/InspectionBookingSubmittedPage.vue?raw'
import { createInspectionPlanApi } from '../data/service-flow/inspection-plan-api'

// F17（链路 1C-2）：确认方案后、第 1 次巡检开始前，买家在履约页按服务端 cancellable 取消订单，首付原路退。

type OrderInput = Parameters<typeof requestServiceOrderCancellation>[0]['order']

function order(overrides: Partial<OrderInput> = {}): OrderInput {
  return {
    id: 'order-1',
    version: 4,
    cancellable: true,
    paymentNodes: [
      { nodeNo: 1, nodeType: 'DOWN_PAYMENT', amountMinor: 30_000, payable: false, paidAt: '2026-11-28T02:00:00Z' },
      { nodeNo: 2, nodeType: 'PER_VISIT', visitNo: 1, amountMinor: 70_000, payable: false, paidAt: null },
    ],
    ...overrides,
  }
}

const cancelled = { id: 'order-1', status: 'CANCELLED', version: 5 } as unknown as InspectionServiceOrder

describe('service order cancellation (F17)', () => {
  it('asks once, saying the paid down payment comes back, then cancels with the order version', async () => {
    const calls: Array<[string, number]> = []
    const asked: boolean[] = []

    const result = await requestServiceOrderCancellation({
      order: order(),
      confirm: async (downPaymentPaid) => { asked.push(downPaymentPaid); return true },
      cancelServiceOrder: async (id, version) => { calls.push([id, version]); return cancelled },
    })

    expect(asked).toEqual([true])
    expect(calls).toEqual([['order-1', 4]])
    expect(result).toEqual({ kind: 'cancelled', order: cancelled })
  })

  it('does nothing when the customer backs out, and never calls the server when the flag is off', async () => {
    let called = 0
    const cancel = async (): Promise<InspectionServiceOrder> => { called += 1; return cancelled }

    expect(await requestServiceOrderCancellation({ order: order(), confirm: async () => false, cancelServiceOrder: cancel }))
      .toEqual({ kind: 'dismissed' })
    expect(await requestServiceOrderCancellation({ order: order({ cancellable: false }), confirm: async () => true, cancelServiceOrder: cancel }))
      .toMatchObject({ kind: 'refresh-required' })
    expect(await requestServiceOrderCancellation({ order: order({ cancellable: undefined }), confirm: async () => true, cancelServiceOrder: cancel }))
      .toMatchObject({ kind: 'refresh-required' })
    expect(called).toBe(0)
    expect(hasPaidDownPayment(order({ paymentNodes: [] }))).toBe(false)
  })

  it('asks for a refresh when the server says the order moved on, and reports other failures', async () => {
    const failing = (status: number, code: string, message: string) => async (): Promise<InspectionServiceOrder> => {
      throw Object.assign(new Error(message), { status, code })
    }

    expect(await requestServiceOrderCancellation({
      order: order(), confirm: async () => true,
      cancelServiceOrder: failing(409, 'INS_ORDER_NOT_CANCELLABLE', '巡检已开始，不能在线取消，请联系客服协商'),
    })).toEqual({ kind: 'refresh-required', message: '巡检已开始，不能在线取消，请联系客服协商' })
    expect(await requestServiceOrderCancellation({
      order: order(), confirm: async () => true, cancelServiceOrder: failing(412, 'INS_VERSION_CONFLICT', '版本冲突'),
    })).toMatchObject({ kind: 'refresh-required' })
    expect(await requestServiceOrderCancellation({
      order: order(), confirm: async () => true, cancelServiceOrder: failing(0, 'NETWORK_ERROR', '网络连接失败'),
    })).toEqual({ kind: 'failed', message: '取消失败，请检查网络后重试' })
  })

  it('posts cancelInspectionServiceOrder with If-Match and the bearer token', async () => {
    const sent: Array<{ url: string; method: string; data?: unknown; headers?: Record<string, string> }> = []
    const api = createInspectionPlanApi(
      { request: async (input) => { sent.push(input); return cancelled as never }, putFile: async () => ({ etag: 'unused' }) },
      { getAccessToken: () => 'token-1' },
    )

    await api.cancelServiceOrder('order-1', 4)

    expect(sent).toEqual([{
      url: '/api/v1/inspection/service-orders/order-1/cancel',
      method: 'POST',
      data: { reason: null },
      headers: { Authorization: 'Bearer token-1', 'If-Match': '"4"' },
    }])
  })

  it('is on the fulfillment page behind the server flag, and the booking result page points there', () => {
    expect(fulfillmentPageSource).toContain("order.value?.cancellable === true")
    expect(fulfillmentPageSource).toContain('data-testid="fulfillment-cancel"')
    expect(fulfillmentPageSource).toContain('await confirmInspectionServiceOrderCancellation(downPaymentPaid)')
    // 按钮只在客户确认之后才显示“取消中…”，确认框弹着时不变。
    expect(fulfillmentPageSource).toContain('cancelling.value = confirmed')
    expect(submittedPageSource).toContain('data-testid="submitted-fulfillment"')
    expect(submittedPageSource).toContain("plan.value?.status === 'CONFIRMED' ? plan.value.serviceOrderId : null")
  })
})
