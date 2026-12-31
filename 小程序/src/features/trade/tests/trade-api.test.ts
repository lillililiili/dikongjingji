import { describe, expect, it, vi } from 'vitest'

import { createTradeApi, toTradeOrder } from '../data/trade-api'
import { tradeOrder } from './trade-fixtures'

function recorder(response: unknown) {
  const request = vi.fn(async (_input: unknown) => response)
  return { request, api: createTradeApi(request as never) }
}

describe('trade api', () => {
  it('物流仅读本人订单，URL 不带手机号、运单号或买家 ID', async () => {
    const { request, api } = recorder({ events: [] })
    await api.logistics('token', 'order/test')
    expect(request).toHaveBeenCalledWith({
      url: '/api/v1/trade/orders/order%2Ftest/logistics', method: 'GET',
      headers: { Authorization: 'Bearer token' },
    })
  })

  it('submits a buy-now order with the expected amount, the address and a trimmed note', async () => {
    const { request, api } = recorder(tradeOrder())
    await api.submit('token', {
      cityCode: '370500',
      source: { kind: 'OFFER', offerId: 'f-1', quantity: 2 },
      deliveryMode: 'EXPRESS',
      addressId: 'a-1',
      buyerNote: '  工作日送货 ',
      expectedPayableMinor: 259800,
    }, 'key-1')
    expect(request).toHaveBeenCalledWith({
      url: '/api/v1/trade/orders',
      method: 'POST',
      data: {
        cityCode: '370500',
        deliveryMode: 'EXPRESS',
        expectedPayableMinor: 259800,
        offerId: 'f-1',
        quantity: 2,
        addressId: 'a-1',
        buyerNote: '工作日送货',
      },
      headers: { Authorization: 'Bearer token', 'Idempotency-Key': 'key-1' },
    })
  })

  it('sends cart lines, and neither an address nor an empty note for pickup', async () => {
    const { request, api } = recorder(tradeOrder())
    await api.submit('token', {
      cityCode: '370500',
      source: { kind: 'CART', cartItemIds: ['c1', 'c2'] },
      deliveryMode: 'PICKUP',
      addressId: 'a-1',
      buyerNote: '   ',
      expectedPayableMinor: 175900,
    }, 'key-2')
    expect(request.mock.calls[0][0]).toMatchObject({
      data: {
        cityCode: '370500',
        deliveryMode: 'PICKUP',
        expectedPayableMinor: 175900,
        cartItemIds: ['c1', 'c2'],
      },
    })
    const data = (request.mock.calls[0][0] as { data: Record<string, unknown> }).data
    expect(data).not.toHaveProperty('agreementAccepted')
    expect(data).not.toHaveProperty('addressId')
    expect(data).not.toHaveProperty('buyerNote')
    expect(data).not.toHaveProperty('offerId')
  })

  it('only sends the return restrictions confirmed for these offers', async () => {
    const { request, api } = recorder(tradeOrder())
    await api.submit('token', {
      cityCode: '370500', source: { kind: 'CART', cartItemIds: ['a', 'b'] },
      deliveryMode: 'PICKUP', addressId: null, buyerNote: '', expectedPayableMinor: 1200,
      confirmedReturnRestrictionOfferIds: ['offer-b'],
    }, 'key')
    expect(request.mock.calls[0][0]).toMatchObject({ data: { confirmedReturnRestrictionOfferIds: ['offer-b'] } })
  })

  it('sends the order version as a quoted If-Match with a fresh key on cancel and receipt', async () => {
    const { request, api } = recorder(tradeOrder())
    await api.cancel('token', 'o/1', { idempotencyKey: 'k-cancel', version: 7 })
    await api.confirmReceipt('token', 'o-1', { idempotencyKey: 'k-receipt', version: 8 })
    expect(request.mock.calls[0][0]).toEqual({
      url: '/api/v1/trade/orders/o%2F1/cancel',
      method: 'POST',
      headers: { Authorization: 'Bearer token', 'Idempotency-Key': 'k-cancel', 'If-Match': '"7"' },
    })
    expect(request.mock.calls[1][0]).toEqual({
      url: '/api/v1/trade/orders/o-1/receipt',
      method: 'POST',
      headers: { Authorization: 'Bearer token', 'Idempotency-Key': 'k-receipt', 'If-Match': '"8"' },
    })
  })

  it('lists by tab and page, and asks the server to check the payment', async () => {
    const { request, api } = recorder({ items: [tradeOrder()], hasMore: true, total: 11, page: 1, size: 10 })
    const page = await api.list('token', 'TO_PAY', 2, 10)
    expect(request.mock.calls[0][0]).toMatchObject({ url: '/api/v1/trade/orders?tab=TO_PAY&page=2&size=10', method: 'GET' })
    expect(page).toMatchObject({ hasMore: true, total: 11 })
    expect(page.items[0].orderNo).toBe('MO2026111812345678')

    const check = recorder(tradeOrder())
    await check.api.checkPayment('token', 'o-1')
    expect(check.request.mock.calls[0][0]).toEqual({
      url: '/api/v1/trade/orders/o-1/payment-check',
      method: 'POST',
      headers: { Authorization: 'Bearer token' },
    })
  })

  it('launches a WeChat App payment with the key it is given', async () => {
    const appCall = {
      appId: 'wx1', partnerId: '1900000100', prepayId: 'wx201', packageValue: 'Sign=WXPay',
      nonceStr: 'n1', timeStamp: '1700000000', sign: 's1',
    }
    const { request, api } = recorder({ paymentId: 'p-1', channel: 'WECHAT_APP', expiresAt: '2026-11-18T02:29:45Z', appCall })
    const launched = await api.launchPayment('token', 'o-1', 'k-pay')
    expect(request.mock.calls[0][0]).toEqual({
      url: '/api/v1/trade/orders/o-1/payments',
      method: 'POST',
      data: { channel: 'WECHAT_APP' },
      headers: { Authorization: 'Bearer token', 'Idempotency-Key': 'k-pay' },
    })
    expect(launched).toEqual({ paymentId: 'p-1', expiresAt: '2026-11-18T02:29:45Z', channel: 'WECHAT_APP', appCall })
  })

  it('launches a WeChat Mini Program JSAPI payment and accepts either package or packageValue', async () => {
    const { request, api } = recorder({
      paymentId: 'p-2',
      channel: 'WECHAT_JSAPI',
      expiresAt: '2026-11-18T02:29:45Z',
      jsapiCall: {
        timeStamp: '1700000000',
        nonceStr: 'n2',
        package: 'prepay_id=wx999',
        paySign: 'sig-2',
      },
    })
    const launched = await api.launchPayment('token', 'o-1', 'k-jsapi', {
      channel: 'WECHAT_JSAPI',
      loginCode: 'wx-code-123',
    })
    expect(request.mock.calls[0][0]).toEqual({
      url: '/api/v1/trade/orders/o-1/payments',
      method: 'POST',
      data: { channel: 'WECHAT_JSAPI', loginCode: 'wx-code-123' },
      headers: { Authorization: 'Bearer token', 'Idempotency-Key': 'k-jsapi' },
    })
    expect(launched).toEqual({
      paymentId: 'p-2',
      channel: 'WECHAT_JSAPI',
      expiresAt: '2026-11-18T02:29:45Z',
      jsapiCall: {
        timeStamp: '1700000000',
        nonceStr: 'n2',
        packageValue: 'prepay_id=wx999',
        signType: 'RSA',
        paySign: 'sig-2',
      },
    })
  })

  it('maps missing optional fields to null and leaves out the full phone number', () => {
    const dto = {
      ...tradeOrder(),
      refunds: undefined,
      buyerNote: undefined,
      lines: [{ ...tradeOrder().lines[0], coverImage: undefined }],
      delivery: { mode: 'PICKUP', pickupPoint: '体验馆自提点', pickupCode: '123456', recipientPhone: '13800002026' },
      amounts: { goodsMinor: 100, shippingMinor: 0, payableMinor: 100, currency: 'CNY' },
    }
    const order = toTradeOrder(dto as never)
    expect(order.refunds).toEqual([])
    expect(order.buyerNote).toBeNull()
    expect(order.lines[0].coverImage).toBeNull()
    expect(order.amounts).toEqual({ goodsMinor: 100, shippingMinor: 0, payableMinor: 100, paidMinor: 0, refundedMinor: 0 })
    expect(order.delivery).toEqual({
      mode: 'PICKUP',
      recipientName: null,
      phoneMasked: null,
      addressLine: null,
      pickupPoint: '体验馆自提点',
      pickupCode: '123456',
      carrierName: null,
      trackingNo: null,
      shippedAt: null,
      logistics: null,
    })
    expect(JSON.stringify(order)).not.toContain('13800002026')
    // An older server sends no close reason.
    expect(order.closeReason).toBeNull()
  })

  it('keeps the close reason of a closed order and only the two the contract names', () => {
    const closed = { ...tradeOrder(), status: 'CLOSED', payBefore: null, closedAt: '2026-11-18T02:30:00Z' }
    expect(toTradeOrder({ ...closed, closeReason: 'BUYER_CANCEL' } as never).closeReason).toBe('BUYER_CANCEL')
    expect(toTradeOrder({ ...closed, closeReason: 'TIMEOUT' } as never).closeReason).toBe('TIMEOUT')
    expect(toTradeOrder({ ...closed, closeReason: null } as never).closeReason).toBeNull()
    expect(toTradeOrder({ ...closed, closeReason: 'SOMETHING_NEW' } as never).closeReason).toBeNull()
    // Only a closed order has one, whatever is sent.
    expect(toTradeOrder({ ...tradeOrder(), closeReason: 'BUYER_CANCEL' } as never).closeReason).toBeNull()
  })

  it('maps the 0.6.0 fields: parties, channel transaction id, participants and the after-sales entry', () => {
    const dto = {
      ...tradeOrder(),
      parties: { fulfilledFrom: '示例机器人商家 东营仓', invoiceIssuer: '示例机器人商家', aftersaleParty: '示例机器人商家 · 厂家保修' },
      channelTransactionId: '4200000000202611020001',
      participantNames: '王小禾、王小川',
      aftersale: { latestAftersaleId: 'as-1', latestStatus: 'AWAITING_RETURN', applicable: false },
    }
    const order = toTradeOrder(dto as never)
    expect(order.parties).toEqual({ fulfilledFrom: '示例机器人商家 东营仓', invoiceIssuer: '示例机器人商家', aftersaleParty: '示例机器人商家 · 厂家保修' })
    expect(order.channelTransactionId).toBe('4200000000202611020001')
    expect(order.participantNames).toBe('王小禾、王小川')
    expect(order.aftersale).toEqual({ latestAftersaleId: 'as-1', latestStatus: 'AWAITING_RETURN', applicable: false })
  })

  it('reads an older server (before 0.6.0) as having none of them, and blank texts as none', () => {
    const older = { ...tradeOrder(), parties: undefined, channelTransactionId: undefined, participantNames: undefined, aftersale: undefined }
    const order = toTradeOrder(older as never)
    expect(order.parties).toEqual({ fulfilledFrom: null, invoiceIssuer: null, aftersaleParty: null })
    expect(order.channelTransactionId).toBeNull()
    expect(order.participantNames).toBeNull()
    expect(order.aftersale).toEqual({ latestAftersaleId: null, latestStatus: null, applicable: false })
    expect(toTradeOrder({ ...tradeOrder(), parties: { fulfilledFrom: '  ', invoiceIssuer: null, aftersaleParty: '' } } as never).parties)
      .toEqual({ fulfilledFrom: null, invoiceIssuer: null, aftersaleParty: null })
  })
})
