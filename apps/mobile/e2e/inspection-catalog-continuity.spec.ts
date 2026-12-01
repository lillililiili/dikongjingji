import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { openSignedIn } from './support/account-fixtures'
import { createPilotTestOrder, json, payInspectionNode } from './support/inspection-fulfillment'
import { API, apiLogin, fakeWechatRefunds, latestRefundNo, psql } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off' })
test.describe.configure({ timeout: 180_000 })

test('客户在 App 取消已付首付的巡检，重复取消和退款通知后数据库仍只有一次全额退款', async ({ page, request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const ctx = await createPilotTestOrder(request, provider)
  const tradeId = await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  const orderUrl = API + '/api/v1/inspection/service-orders/' + ctx.order.id
  const before = await json(await request.get(orderUrl, { headers: ctx.buyer.headers }))
  const down = before.paymentNodes.find((n: { nodeType: string }) => n.nodeType === 'DOWN_PAYMENT')
  await openSignedIn(page, ctx.buyer.token, '/pages/service/inspection/fulfillment?serviceOrderId=' + ctx.order.id)
  await page.getByTestId('fulfillment-cancel').click()
  await page.locator('.uni-modal__btn_primary').click()
  await expect(page.getByTestId('fulfillment-cancelled')).toBeVisible()
  const replay = await json(await request.post(orderUrl + '/cancel', {
    headers: { ...ctx.buyer.headers, 'If-Match': '"' + before.version + '"', 'Idempotency-Key': randomUUID() },
    data: { reason: '确认已取消' },
  }))
  expect(replay.status).toBe('CANCELLED')
  await expect.poll(() => latestRefundNo(tradeId)).not.toBe('')
  const refund = latestRefundNo(tradeId)
  await fakeWechatRefunds(request, refund)
  await fakeWechatRefunds(request, refund)
  await expect.poll(() => psql(`SELECT count(*), sum(amount_minor), min(status) FROM trade_refund WHERE order_id='${tradeId}'`))
    .toBe('1|' + down.amountMinor + '|SUCCEEDED')
})
