import { describe, expect, it } from 'vitest'

import {
  cancelUnpaidConfirm,
  cancelledToast,
  cashierClosedNote,
  cashierCountdownLine,
  cashierDueNote,
  cashierLayout,
  cashierPayeeSuffix,
  cashierRows,
  payResultExtraRows,
  failedNote,
  isSourceOrder,
  orderDestination,
  orderLinkLabel,
  paidFrame,
  payerRow,
  resultRows,
} from '../application/order-source'
import { TRADE_COMMAND_CONFIRMS } from '../application/order-commands'
import { describeOrderStatus, listCardGoods } from '../application/order-view'
import { toTradeOrder } from '../data/trade-api'
import { NOW, courseTradeOrder, enrollmentOrder, inspectionTradeOrder, paidOrder, rentalTradeOrder, serviceTradeOrder, tradeOrder, venueOrder } from './trade-fixtures'

describe('order source (contract 0.2.0)', () => {
  it('reads a sign-up order without delivery or merchant type, and an older order as a mall order', () => {
    const dto = { ...enrollmentOrder(), merchant: { organizationId: 'org-2', name: '示例研学机构', kind: null } }
    const order = toTradeOrder(dto as never)
    expect(order).toMatchObject({ source: 'ACTIVITY', sourceRef: 'e-1', delivery: null })
    expect(order.merchant.kind).toBeNull()

    const older = { ...tradeOrder(), source: undefined, sourceRef: undefined }
    expect(toTradeOrder(older as never)).toMatchObject({ source: 'MALL', sourceRef: null })
    // A mall order never carries a business reference, whatever is sent.
    expect(toTradeOrder({ ...tradeOrder(), sourceRef: 'x' } as never).sourceRef).toBeNull()
  })

  it('leads a sign-up order to its ticket and a goods order to the order page', () => {
    expect(orderDestination(enrollmentOrder())).toEqual({ kind: 'ACTIVITY_ENROLLMENT', enrollmentId: 'e-1' })
    expect(orderDestination(tradeOrder())).toEqual({ kind: 'GOODS_ORDER', orderId: 'o-1' })
    // Without its reference a sign-up order has nowhere else to go.
    expect(orderDestination(enrollmentOrder({ sourceRef: null }))).toEqual({ kind: 'GOODS_ORDER', orderId: 'o-1' })
  })

  it('describes a sign-up on the cashier like the board CashierEnroll', () => {
    const order = enrollmentOrder()
    expect(cashierRows(order)).toEqual([
      { key: 'activity', label: '活动', value: '机器人研学体验' },
      { key: 'session', label: '场次', value: '11月28日 09:30 上午' },
      { key: 'people', label: '人数', value: '2 人' },
    ])
    expect(cashierDueNote(order)).toBe('报名费 2 人 × ¥168')
    expect(cashierCountdownLine(order, NOW)).toBe('名额保留 14:45 · 超时自动释放')
    expect(cashierClosedNote(order)).toBe('没有扣款，名额已释放')
    expect(cancelUnpaidConfirm(order).title).toBe('取消报名')
  })

  it('names the people of a sign-up (trade 0.6.0) and, once paid, the channel transaction', () => {
    const named = enrollmentOrder({ participantNames: '王小禾、王小川' })
    expect(cashierRows(named)[2]).toEqual({ key: 'participants', label: '参与人', value: '王小禾、王小川' })
    expect(payResultExtraRows(named, false)).toEqual([{ key: 'participants', label: '参与人', value: '王小禾、王小川' }])
    const paid = enrollmentOrder({ participantNames: '王小禾、王小川', channelTransactionId: '4200000001' })
    expect(payResultExtraRows(paid, true)).toEqual([
      { key: 'participants', label: '参与人', value: '王小禾、王小川' },
      { key: 'transaction', label: '渠道交易号', value: '4200000001' },
    ])
    // A goods order has no people; an unpaid one no transaction.
    expect(payResultExtraRows(tradeOrder({ channelTransactionId: '4200000002' }), false)).toEqual([])
  })

  it('keeps the goods wording of E07 on mall orders', () => {
    const order = tradeOrder()
    expect(cashierRows(order)).toEqual([{ key: 'goods', label: '商品', value: '编程机器人探索套装 · 标准版 × 1' }])
    expect(cashierLayout(order).map((line) => line.key)).toEqual(['order-no', 'payee', 'goods'])
    expect(cashierPayeeSuffix(order)).toBeNull()
    expect(cashierDueNote(order)).toBeNull()
    expect(cashierCountdownLine(order, NOW)).toBe('剩余支付时间 29:45 · 超时订单自动取消')
    expect(cashierClosedNote(order)).toBe('没有扣款，可以重新下单')
    expect(cancelUnpaidConfirm(order)).toBe(TRADE_COMMAND_CONFIRMS.CANCEL)
    expect(orderLinkLabel(paidOrder())).toBe('查看订单')
    expect(paidFrame(paidOrder())).toEqual({ title: '已支付', note: null })
  })

  it('names the way on from the result page by what the order is', () => {
    expect(orderLinkLabel(enrollmentOrder())).toBe('查看报名')
    expect(orderLinkLabel(enrollmentOrder({ status: 'CLOSED' }))).toBe('查看报名')
    expect(orderLinkLabel(enrollmentOrder({ status: 'PAID' }))).toBe('查看凭证')
    expect(paidFrame(enrollmentOrder({ status: 'PAID' }))).toEqual({ title: '报名成功', note: '2 个名额已确认 · 一人一码' })
  })

  it('lists and labels an order without delivery', () => {
    const order = enrollmentOrder({ status: 'PAID' })
    expect(describeOrderStatus(order, NOW)).toEqual({ label: '已付款', tone: 'DONE' })
    expect(listCardGoods(order)).toEqual({ name: '机器人研学体验', spec: '11月28日 09:30 上午 × 2' })
  })

  it('reads a venue booking order and leads it to the booking\'s code (E10)', () => {
    const order = toTradeOrder({ ...venueOrder(), merchant: { organizationId: 'org-4', name: '东营低空与机器人体验馆', kind: null } } as never)
    expect(order).toMatchObject({ source: 'VENUE', sourceRef: 'b-1', delivery: null })
    expect(isSourceOrder(order)).toBe(true)
    expect(orderDestination(order)).toEqual({ kind: 'VENUE_BOOKING', bookingId: 'b-1' })
    expect(orderDestination(venueOrder({ sourceRef: null }))).toEqual({ kind: 'GOODS_ORDER', orderId: 'o-1' })
  })

  it('describes a venue booking on the cashier like the board CashierVenue', () => {
    const order = venueOrder()
    expect(cashierRows(order)).toEqual([
      { key: 'venue-item', label: '预约内容', value: '东营低空与机器人体验馆 机器人避障闯关 · 11月21日 10:00' },
      { key: 'people', label: '人数', value: '1 人' },
    ])
    // Board CashierVenue: nothing under the amount; what is booked first, the order number last.
    expect(cashierDueNote(order)).toBeNull()
    expect(cashierLayout(order).map((line) => line.key)).toEqual(['venue-item', 'people', 'payee', 'order-no'])
    expect(cashierPayeeSuffix(order)).toBe(' · 经平台支付渠道')
    expect(cashierCountdownLine(order, NOW)).toBe('剩余支付时间 14:45 · 超时释放场次名额')
    expect(cashierClosedNote(order)).toBe('没有扣款，名额已释放')
    expect(cancelUnpaidConfirm(order).title).toBe('取消预约')
    expect(cancelledToast(order)).toBe('预约已取消')
    expect(failedNote(order)).toBe('预约仍为待支付，超时释放场次名额')
    expect(orderLinkLabel(order)).toBe('查看预约')
    expect(orderLinkLabel(venueOrder({ status: 'PAID' }))).toBe('查看核销码')
    expect(paidFrame(venueOrder({ status: 'PAID' }))).toEqual({ title: '预约成功 · 已支付', note: '核销码已生成，到馆时出示' })
  })

  it('keeps the wording of mall and sign-up orders on the shared messages', () => {
    expect(cancelledToast(tradeOrder())).toBe('订单已取消')
    expect(cancelledToast(enrollmentOrder())).toBe('报名已取消')
    expect(failedNote(tradeOrder())).toBe('订单仍为待付款，超时订单自动取消')
    expect(failedNote(enrollmentOrder())).toBe('名额仍为你保留，超时自动释放')
    expect(isSourceOrder(tradeOrder())).toBe(false)
  })

  it('reads a rental order and leads it to the rental order page (F3)', () => {
    const order = toTradeOrder({ ...rentalTradeOrder(), merchant: { organizationId: 'org-1', name: '示例机器人商家', kind: null } } as never)
    expect(order).toMatchObject({ source: 'RENTAL', sourceRef: 'r-1', delivery: null })
    expect(isSourceOrder(order)).toBe(true)
    expect(orderDestination(order)).toEqual({ kind: 'RENTAL_ORDER', rentalOrderId: 'r-1' })
    expect(orderDestination(rentalTradeOrder({ sourceRef: null }))).toEqual({ kind: 'GOODS_ORDER', orderId: 'o-1' })
  })

  it('describes a rental on the cashier like the board CashierRental', () => {
    const order = rentalTradeOrder()
    expect(cashierRows(order)).toEqual([
      { key: 'rental-contract', label: '租赁合同', value: '巡检机器狗 ×1 · 11/22–11/26 共 5 天' },
      { key: 'rental-node', label: '付款节点', value: '租金 ¥1,950 · 合同确认后一次付清' },
    ])
    expect(cashierLayout(order).map((line) => line.key)).toEqual(['rental-contract', 'payee', 'rental-node', 'order-no'])
    expect(cashierDueNote(order)).toBe('租金 · 合同确认后一次付清')
    expect(cashierCountdownLine(order, NOW)).toBe('剩余支付时间 29:45 · 超时订单自动关闭')
    expect(cashierClosedNote(order)).toBe('没有扣款，本次租赁订单已关闭')
    expect(cancelUnpaidConfirm(order).title).toBe('取消支付')
    expect(cancelledToast(order)).toBe('租赁订单已关闭')
    expect(failedNote(order)).toBe('租金仍为待支付，超时订单自动关闭')
    expect(orderLinkLabel(order)).toBe('查看租赁订单')
    expect(paidFrame(rentalTradeOrder({ status: 'PAID' }))).toEqual({ title: '租金已支付', note: '商家将按约定时间交接设备，交接后由你确认' })
  })

  it('reads a service order and leads it to the service order, not the payment attempt (0.6.0)', () => {
    const order = toTradeOrder({ ...serviceTradeOrder(), merchant: { organizationId: 'org-5', name: '云翼科技', kind: null } } as never)
    expect(order).toMatchObject({ source: 'PRO_SERVICE', sourceRef: 'attempt-1', delivery: null })
    expect(isSourceOrder(order)).toBe(true)
    expect(orderDestination(order)).toEqual({ kind: 'SERVICE_ORDER', orderId: 'so-1' })
    // Without its line there is nowhere else to go.
    expect(orderDestination(serviceTradeOrder({ lines: [] }))).toEqual({ kind: 'GOODS_ORDER', orderId: 'o-1' })
  })

  it('describes a service order on the cashier and the result page: payee, item, 方案 vN, one payment', () => {
    const order = serviceTradeOrder()
    expect(cashierRows(order)).toEqual([
      { key: 'service-item', label: '服务项目', value: '设备维护需求 · 云翼科技' },
      { key: 'service-plan', label: '服务方案', value: '方案 v2' },
      { key: 'service-node', label: '付款节点', value: '一次付清 ¥3,860 · 确认方案后支付' },
    ])
    expect(cashierLayout(order).map((line) => line.key)).toEqual(['service-item', 'service-plan', 'payee', 'service-node', 'order-no'])
    expect(cashierPayeeSuffix(order)).toBe(' · 经平台支付渠道')
    expect(cashierDueNote(order)).toBe('方案 v2 · 确认方案后一次付清')
    expect(cashierCountdownLine(order, NOW)).toBe('剩余支付时间 14:45 · 超时可在订单里重新发起')
    expect(cashierClosedNote(order)).toBe('没有扣款，服务订单仍待付款，可以重新发起')
    expect(cancelUnpaidConfirm(order).content).toBe('只关闭这次付款，服务订单仍待付款，之后可以重新发起，确定取消吗？')
    expect(cancelledToast(order)).toBe('这次付款已取消')
    expect(failedNote(order)).toBe('服务订单仍为待付款，可以重新发起')
    expect(orderLinkLabel(order)).toBe('查看订单')
    expect(paidFrame(serviceTradeOrder({ status: 'PAID' }))).toEqual({ title: '已支付', note: '服务商将按方案安排开工，完成后由你验收' })
    expect(resultRows(order)).toEqual([
      { key: 'service-item', label: '服务项目', value: '设备维护需求 · 云翼科技' },
      { key: 'service-plan', label: '服务方案', value: '方案 v2' },
    ])
    expect(resultRows(rentalTradeOrder())).toEqual([])
  })

  it('reads a course order and leads it to the learning page (S5-5)', () => {
    const order = courseTradeOrder()
    expect(isSourceOrder(order)).toBe(true)
    expect(orderDestination(order)).toEqual({ kind: 'COURSE_ENROLLMENT', enrollmentId: 'e-1' })
    expect(cashierRows(order)).toEqual([
      { key: 'course', label: '课程', value: '无人机飞行原理 线上课' },
      { key: 'course-option', label: '开通时间', value: '支付后立即开通' },
    ])
    const companyOrder = courseTradeOrder({ payer: { type: 'ENTERPRISE', name: '泉城机器人实验室' } })
    expect(cashierLayout(companyOrder).map((row) => row.key))
      .toEqual(['course', 'payee', 'payer', 'course-option', 'order-no'])
    expect(resultRows(companyOrder)).toEqual([
      { key: 'course', label: '课程', value: '无人机飞行原理 线上课' },
      { key: 'payer', label: '购买身份', value: '泉城机器人实验室' },
    ])
    expect(resultRows(courseTradeOrder({ payer: undefined }))).toEqual([cashierRows(order)[0]])
    expect(cashierDueNote(order)).toBe('课程费用')
    expect(cashierClosedNote(order)).toBe('没有扣款，可以重新购买')
    expect(cancelledToast(order)).toBe('购课订单已取消')
    expect(orderLinkLabel(order)).toBe('查看课程')
    expect(orderLinkLabel(courseTradeOrder({ status: 'PAID' }))).toBe('开始学习')
    expect(paidFrame(courseTradeOrder({ status: 'PAID' }))).toEqual({ title: '课程已开通', note: '可在「我的课程」随时学习' })
    expect(failedNote(order)).toBe('订单仍为待付款，超时订单自动取消')
  })
})

describe('inspection payment nodes (contract 0.4.0, S4-1)', () => {
  const order = inspectionTradeOrder()

  it('is read as a business order that leads to its service order', () => {
    expect(toTradeOrder({ ...order } as never).source).toBe('INSPECTION')
    expect(isSourceOrder(order)).toBe(true)
    expect(orderDestination(order)).toEqual({ kind: 'INSPECTION_ORDER', serviceOrderId: 'service-order-1' })
    expect(orderLinkLabel(order)).toBe('查看服务订单')
  })

  it('draws the cashier rows of board CashierFirst without the business view', () => {
    expect(cashierRows(order)).toEqual([
      { key: 'inspection-order', label: '服务订单', value: '物流园区季度安防巡检 · 方案 v2' },
      { key: 'inspection-node', label: '付款节点', value: '首付 30% ¥5,580' },
    ])
    expect(cashierLayout(order).map((line) => line.key)).toEqual(['inspection-order', 'payee', 'inspection-node'])
    expect(cashierPayeeSuffix(order)).toBe(' · 经平台支付渠道')
    expect(cashierDueNote(order)).toBeNull()
  })

  it('keeps the node unpaid when the payment is cancelled or runs out', () => {
    expect(cashierCountdownLine(order, NOW)).toContain('超时可重新发起')
    expect(cashierClosedNote(order)).toBe('没有扣款，这一笔仍待支付，可以重新发起')
    expect(cancelUnpaidConfirm(order).content).toBe('取消后这一笔仍为待支付，可以稍后再付，确定取消吗？')
    expect(cancelledToast(order)).toBe('已取消支付')
    expect(failedNote(order)).toBe('首付 30%仍为待支付')
    expect(paidFrame(order)).toEqual({ title: '首付 30%已支付', note: null })
  })
})

describe('payer (contract 0.10.0, S5-7)', () => {
  it('reads the payer, and an older order without one as a person', () => {
    const enterpriseDto = { ...tradeOrder(), payer: { type: 'ENTERPRISE', name: '东营港务物流' } }
    expect(toTradeOrder(enterpriseDto as never).payer).toEqual({ type: 'ENTERPRISE', name: '东营港务物流' })
    const olderDto = { ...tradeOrder() } as Record<string, unknown>
    delete olderDto.payer
    expect(toTradeOrder(olderDto as never).payer).toEqual({ type: 'PERSONAL', name: null })
  })

  it('shows the original purchaser for both corporate and personal orders', () => {
    const enterprise = { type: 'ENTERPRISE' as const, name: '东营港务物流' }
    expect(cashierLayout(tradeOrder({ payer: enterprise })).map((line) => line.key)).toEqual(['order-no', 'payee', 'payer', 'goods'])
    expect(cashierLayout(rentalTradeOrder({ payer: enterprise })).map((line) => line.key))
      .toEqual(['rental-contract', 'payee', 'payer', 'rental-node', 'order-no'])
    expect(cashierLayout(tradeOrder({ payer: { type: 'PERSONAL', name: null } })).map((line) => line.key))
      .toEqual(['order-no', 'payee', 'payer', 'goods'])
    expect(payerRow(tradeOrder({ payer: enterprise }))).toEqual({ key: 'payer', label: '本单归属', value: '东营港务物流' })
    expect(cashierLayout(inspectionTradeOrder({ payer: enterprise })).map((line) => line.key))
      .toEqual(['inspection-order', 'payee', 'payer', 'inspection-node'])
  })
})
