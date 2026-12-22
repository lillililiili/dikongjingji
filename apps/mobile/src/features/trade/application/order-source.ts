import type { TradeOrder } from '../domain/trade-order'
import { TRADE_COMMAND_CONFIRMS } from './order-commands'
import { cashierGoodsLine, formatCountdown, formatTradeAmount, paymentRemainingMs } from './order-view'

// What the cashier and the result page say differently for a business order (contract 0.2.0).
// A paid activity enrolment or a venue booking (E10) has no goods page and ships nothing: its page
// is the enrolment's ticket or the booking's code. The order line is the business item: for an
// enrolment the activity (productName) and the session (skuName); for a venue booking "venue
// project" (productName) and the session time (skuName); quantity is the number of people. An
// equipment rental (F3) pays the confirmed contract: its first line is the rent of the device
// (productName), the period (skuName) and the units (quantity); its page is the rental order. A
// general service order (contract 0.8.0, S4-3) pays the confirmed plan at once: its only line is
// "demand title · provider" (productName) and "方案 vN" (skuName); sourceRef is the payment attempt,
// so its page is found through the line's productId, the service order id.
// An online course (S5-5, contract 0.9.0) is one line: the course (productName), 单人账号 (skuName)
// and quantity 1; its page is the course's learning page.

export type TradeOrderDestination =
  | { kind: 'GOODS_ORDER'; orderId: string }
  | { kind: 'ACTIVITY_ENROLLMENT'; enrollmentId: string }
  | { kind: 'VENUE_BOOKING'; bookingId: string }
  | { kind: 'RENTAL_ORDER'; rentalOrderId: string }
  // S4-1: an inspection payment node; its order page, or its fulfillment.
  | { kind: 'INSPECTION_ORDER'; serviceOrderId: string }
  | { kind: 'INSPECTION_FULFILLMENT'; serviceOrderId: string }
  // S4-3: a general service order.
  | { kind: 'SERVICE_ORDER'; orderId: string }
  | { kind: 'COURSE_ENROLLMENT'; enrollmentId: string }

/**
 * What the business module behind an order adds to the cashier and the result page (S4-1). The trade
 * pages ask the page host for it; the host asks the business module. Every field is optional: without
 * it the page falls back to what the trade order alone says.
 */
export interface SourceOrderView {
  // The pill under the amount (board CashierFirst: 付款节点 1 · 首付 30%（方案 v2 已确认）).
  dueChip?: string
  // Rows after 收款方, in order (付款主体, 付款节点).
  rows?: CashierRow[]
  // Rows after 收款方 on the result page (board CashierFirst's paid frame: 服务订单, 付款主体).
  resultRows?: CashierRow[]
  paidTitle?: string
  paidNote?: string
  failedNote?: string
  // After payment: the primary button, and an optional secondary one instead of 返回首页.
  next?: { label: string; destination: TradeOrderDestination }
  back?: { label: string; destination: TradeOrderDestination } | null
}

export type DescribeSourceOrder = (order: TradeOrder) => Promise<SourceOrderView | null>

export function isInspectionOrder(order: TradeOrder): boolean {
  return order.source === 'INSPECTION'
}

export function isEnrollmentOrder(order: TradeOrder): boolean {
  return order.source === 'ACTIVITY'
}

export function isVenueOrder(order: TradeOrder): boolean {
  return order.source === 'VENUE'
}

export function isRentalOrder(order: TradeOrder): boolean {
  return order.source === 'RENTAL'
}

export function isServiceOrder(order: TradeOrder): boolean {
  return order.source === 'PRO_SERVICE'
}

export function isCourseOrder(order: TradeOrder): boolean {
  return order.source === 'COURSE'
}

// Any order that pays for a business record rather than goods.
export function isSourceOrder(order: TradeOrder): boolean {
  return order.source !== 'MALL'
}

// Where "查看订单" leads: the goods order, the ticket of the enrolment, or the code of the booking.
export function orderDestination(order: TradeOrder): TradeOrderDestination {
  if (order.source === 'ACTIVITY' && order.sourceRef) {
    return { kind: 'ACTIVITY_ENROLLMENT', enrollmentId: order.sourceRef }
  }
  if (order.source === 'VENUE' && order.sourceRef) {
    return { kind: 'VENUE_BOOKING', bookingId: order.sourceRef }
  }
  if (order.source === 'RENTAL' && order.sourceRef) {
    return { kind: 'RENTAL_ORDER', rentalOrderId: order.sourceRef }
  }
  // The line's productId is the inspection service order (the sourceRef is the payment attempt).
  if (order.source === 'INSPECTION' && order.lines[0]?.productId) {
    return { kind: 'INSPECTION_ORDER', serviceOrderId: order.lines[0].productId }
  }
  // Not sourceRef: that is the payment attempt, one of many for the same service order.
  const serviceOrderId = order.source === 'PRO_SERVICE' ? order.lines[0]?.productId : null
  if (serviceOrderId) return { kind: 'SERVICE_ORDER', orderId: serviceOrderId }
  if (order.source === 'COURSE' && order.sourceRef) {
    return { kind: 'COURSE_ENROLLMENT', enrollmentId: order.sourceRef }
  }
  return { kind: 'GOODS_ORDER', orderId: order.orderId }
}

export interface CashierRow {
  key: string
  label: string
  value: string
}

// The rows under 订单号 / 收款方 on the cashier (board Cashier for goods, CashierEnroll for a
// sign-up, CashierVenue for a venue booking, CashierRental for a rental contract).
export function cashierRows(order: TradeOrder): CashierRow[] {
  const line = order.lines[0]
  if (!isSourceOrder(order) || !line) {
    return [{ key: 'goods', label: '商品', value: cashierGoodsLine(order) }]
  }
  if (isServiceOrder(order)) {
    return [
      { key: 'service-item', label: '服务项目', value: line.productName },
      { key: 'service-plan', label: '服务方案', value: line.skuName },
      { key: 'service-node', label: '付款节点', value: `一次付清 ${formatTradeAmount(order.amounts.payableMinor)} · 确认方案后支付` },
    ]
  }
  if (isInspectionOrder(order)) {
    return [
      { key: 'inspection-order', label: '服务订单', value: line.productName },
      { key: 'inspection-node', label: '付款节点', value: `${line.skuName} ${formatTradeAmount(order.amounts.payableMinor)}` },
    ]
  }
  if (isRentalOrder(order)) {
    return [
      { key: 'rental-contract', label: '租赁合同', value: `${line.productName} ×${line.quantity} · ${line.skuName}` },
      { key: 'rental-node', label: '付款节点', value: `租金 ${formatTradeAmount(order.amounts.payableMinor)} · 合同确认后一次付清` },
    ]
  }
  if (isCourseOrder(order)) {
    return [
      { key: 'course', label: '课程', value: line.productName },
      { key: 'course-option', label: '开通时间', value: '支付后立即开通' },
    ]
  }
  if (isVenueOrder(order)) {
    return [
      { key: 'venue-item', label: '预约内容', value: `${line.productName} · ${line.skuName}` },
      { key: 'people', label: '人数', value: `${line.quantity} 人` },
    ]
  }
  return [
    { key: 'activity', label: '活动', value: line.productName },
    { key: 'session', label: '场次', value: line.skuName },
    // Board CashierEnroll names the people (trade 0.6.0 participantNames); an older server only
    // says how many.
    order.participantNames
      ? { key: 'participants', label: '参与人', value: order.participantNames }
      : { key: 'people', label: '人数', value: `${line.quantity} 人` },
  ]
}

/**
 * The extra rows of the payment result (board CashierEnroll, paid frame): a sign-up's people, and
 * once paid the channel's transaction id. Each only when the server has it.
 */
export function payResultExtraRows(order: TradeOrder, paid: boolean): CashierRow[] {
  const rows: CashierRow[] = []
  if (isEnrollmentOrder(order) && order.participantNames) {
    rows.push({ key: 'participants', label: '参与人', value: order.participantNames })
  }
  if (paid && order.channelTransactionId) {
    rows.push({ key: 'transaction', label: '渠道交易号', value: order.channelTransactionId })
  }
  return rows
}

// The order of the cashier's rows, as each board draws them: goods and a sign-up start with the
// order number and the payee; a venue booking starts with what is booked and ends with the order
// number; a rental starts with the contract, then the payee and the payment node.
export type CashierLine = { key: 'order-no' } | { key: 'payee' } | CashierRow

export function cashierLayout(order: TradeOrder): CashierLine[] {
  const rows = cashierRows(order)
  const orderNo = { key: 'order-no' } as const
  const payee = { key: 'payee' } as const
  // Show the owner captured on this order alongside its payee.
  const payer = payerRow(order)
  const afterPayee = payer ? [payee, payer] : [payee]
  if ((isCourseOrder(order) || isRentalOrder(order)) && rows.length === 2) return [rows[0], ...afterPayee, rows[1], orderNo]
  if (isServiceOrder(order) && rows.length === 3) return [rows[0], rows[1], ...afterPayee, rows[2], orderNo]
  // Boards CashierFirst / CashierFinal: 服务订单, 收款方, then 付款主体 and 付款节点.
  if (isInspectionOrder(order) && rows.length === 2) return [rows[0], ...afterPayee, rows[1]]
  if (isVenueOrder(order)) return [...rows, ...afterPayee, orderNo]
  return [orderNo, ...afterPayee, ...rows]
}

/** Read the payer captured when the order was created, including when the user has since switched. */
export function payerRow(order: TradeOrder): CashierRow | null {
  if (!order.payer) return null
  return {
    key: 'payer',
    label: isCourseOrder(order) ? '购买身份' : '本单归属',
    value: order.payer.type === 'ENTERPRISE' ? order.payer.name || '企业采购' : '个人',
  }
}

// The money of a business order goes to the organization through the platform's channel (C2); the
// boards CashierEnroll, CashierVenue and CashierRental say so after the payee, Cashier does not.
export function cashierPayeeSuffix(order: TradeOrder): string | null {
  return isSourceOrder(order) ? ' · 经平台支付渠道' : null
}

// "报名费 2 人 × ¥120" under the amount (board CashierEnroll); a rental says when its rent is paid.
// Goods and a venue booking (board CashierVenue) have nothing there.
export function cashierDueNote(order: TradeOrder): string | null {
  const line = order.lines[0]
  if (!isSourceOrder(order) || !line || isVenueOrder(order) || isInspectionOrder(order)) return null
  if (isRentalOrder(order)) return '租金 · 合同确认后一次付清'
  if (isCourseOrder(order)) return '课程费用'
  if (isServiceOrder(order)) return `${line.skuName} · 确认方案后一次付清`
  return `报名费 ${line.quantity} 人 × ${formatTradeAmount(line.unitAmountMinor)}`
}

export function cashierCountdownLine(order: TradeOrder, now: number): string {
  const countdown = formatCountdown(paymentRemainingMs(order, now))
  if (isVenueOrder(order)) return `剩余支付时间 ${countdown} · 超时释放场次名额`
  if (isRentalOrder(order)) return `剩余支付时间 ${countdown} · 超时订单自动关闭`
  if (isInspectionOrder(order)) return `剩余支付时间 ${countdown} · 超时可重新发起`
  if (isCourseOrder(order)) return `剩余支付时间 ${countdown} · 超时订单自动取消`
  if (isServiceOrder(order)) return `剩余支付时间 ${countdown} · 超时可在订单里重新发起`
  return isEnrollmentOrder(order)
    ? `名额保留 ${countdown} · 超时自动释放`
    : `剩余支付时间 ${countdown} · 超时订单自动取消`
}

// The grey line of the closed frame.
export function cashierClosedNote(order: TradeOrder): string {
  if (isRentalOrder(order)) return '没有扣款，本次租赁订单已关闭'
  if (isInspectionOrder(order)) return '没有扣款，这一笔仍待支付，可以重新发起'
  if (isCourseOrder(order)) return '没有扣款，可以重新购买'
  if (isServiceOrder(order)) return '没有扣款，服务订单仍待付款，可以重新发起'
  return isSourceOrder(order) ? '没有扣款，名额已释放' : '没有扣款，可以重新下单'
}

export function cancelUnpaidConfirm(order: TradeOrder): {
  title: string
  content: string
  confirmText: string
  cancelText: string
} {
  if (isVenueOrder(order)) {
    return { title: '取消预约', content: '取消后预约关闭、名额释放，确定取消吗？', confirmText: '取消预约', cancelText: '再想想' }
  }
  if (isServiceOrder(order)) {
    return {
      title: '取消支付',
      content: '只关闭这次付款，服务订单仍待付款，之后可以重新发起，确定取消吗？',
      confirmText: '取消支付',
      cancelText: '再想想',
    }
  }
  if (isInspectionOrder(order)) {
    return {
      title: '取消支付',
      content: '取消后这一笔仍为待支付，可以稍后再付，确定取消吗？',
      confirmText: '取消支付',
      cancelText: '再想想',
    }
  }
  if (isCourseOrder(order)) {
    return { title: '取消支付', content: '取消后将关闭本次购课订单，确定取消吗？', confirmText: '取消支付', cancelText: '再想想' }
  }
  if (isRentalOrder(order)) {
    return {
      title: '取消支付',
      content: '取消后本次租赁订单将关闭，确定取消吗？',
      confirmText: '取消支付',
      cancelText: '再想想',
    }
  }
  return isEnrollmentOrder(order)
    ? { title: '取消报名', content: '取消后报名关闭、名额释放，确定取消吗？', confirmText: '取消报名', cancelText: '再想想' }
    : TRADE_COMMAND_CONFIRMS.CANCEL
}

// The toast after the buyer closed an unpaid order on the cashier.
export function cancelledToast(order: TradeOrder): string {
  if (isVenueOrder(order)) return '预约已取消'
  if (isRentalOrder(order)) return '租赁订单已关闭'
  if (isInspectionOrder(order)) return '已取消支付'
  if (isCourseOrder(order)) return '购课订单已取消'
  if (isServiceOrder(order)) return '这次付款已取消'
  return isEnrollmentOrder(order) ? '报名已取消' : '订单已取消'
}

// The button that leaves for the order's own page.
export function orderLinkLabel(order: TradeOrder): string {
  if (!isSourceOrder(order)) return '查看订单'
  if (isRentalOrder(order)) return '查看租赁订单'
  if (isInspectionOrder(order)) return '查看服务订单'
  if (isCourseOrder(order)) return order.status === 'PAID' ? '开始学习' : '查看课程'
  if (isServiceOrder(order)) return '查看订单'
  const unpaid = order.status === 'PENDING_PAYMENT' || order.status === 'CLOSED'
  if (isVenueOrder(order)) return unpaid ? '查看预约' : '查看核销码'
  return unpaid ? '查看报名' : '查看凭证'
}

// The paid frame of the result page: "已支付", "报名成功" with how many places it holds, or the
// venue booking's "预约成功 · 已支付".
export function paidFrame(order: TradeOrder): { title: string; note: string | null } {
  const line = order.lines[0]
  if (!isSourceOrder(order) || !line) return { title: '已支付', note: null }
  if (isVenueOrder(order)) return { title: '预约成功 · 已支付', note: '核销码已生成，到馆时出示' }
  if (isRentalOrder(order)) return { title: '租金已支付', note: '商家将按约定时间交接设备，交接后由你确认' }
  if (isInspectionOrder(order)) return { title: `${line.skuName}已支付`, note: null }
  if (isCourseOrder(order)) return { title: '课程已开通', note: '可在「我的课程」随时学习' }
  if (isServiceOrder(order)) return { title: '已支付', note: '服务商将按方案安排开工，完成后由你验收' }
  return { title: '报名成功', note: `${line.quantity} 个名额已确认 · 一人一码` }
}

// The note of the failed frame: what is still held while the order waits for payment.
export function failedNote(order: TradeOrder): string {
  if (isVenueOrder(order)) return '预约仍为待支付，超时释放场次名额'
  if (isRentalOrder(order)) return '租金仍为待支付，超时订单自动关闭'
  if (isInspectionOrder(order)) return `${line0Name(order)}仍为待支付`
  if (isCourseOrder(order)) return '订单仍为待付款，超时订单自动取消'
  if (isServiceOrder(order)) return '服务订单仍为待付款，可以重新发起'
  return isEnrollmentOrder(order) ? '名额仍为你保留，超时自动释放' : '订单仍为待付款，超时订单自动取消'
}

function line0Name(order: TradeOrder): string {
  return order.lines[0]?.skuName ?? '这一笔'
}

// Read the same line and payer snapshot as the cashier, including after an account switch.
export function resultRows(order: TradeOrder): CashierRow[] {
  const line = order.lines[0]
  if (!line) return []
  if (isCourseOrder(order)) {
    const course = { key: 'course', label: '课程', value: line.productName }
    const payer = payerRow(order)
    return payer ? [course, payer] : [course]
  }
  if (!isServiceOrder(order)) return []
  return [
    { key: 'service-item', label: '服务项目', value: line.productName },
    { key: 'service-plan', label: '服务方案', value: line.skuName },
  ]
}
