import type { InspectionServiceOrder } from '../../data/service-flow/inspection-plan-api'

// F17 (service flow 2.5.0, C3): cancelling a confirmed service order from the App. Whether the order
// can still be cancelled is the server's call (ServiceOrder.cancellable); the page only shows the
// button when that flag is true and reloads the order afterwards.

export type ServiceOrderCancellationResult =
  | { kind: 'dismissed' }
  | { kind: 'cancelled'; order: InspectionServiceOrder }
  // The order moved on (the first visit started, or someone else changed it): read it again.
  | { kind: 'refresh-required'; message: string }
  | { kind: 'failed'; message: string }

interface ServiceOrderCancellationInput {
  order: Pick<InspectionServiceOrder, 'id' | 'version' | 'cancellable' | 'paymentNodes'>
  cancelServiceOrder(serviceOrderId: string, version: number): Promise<InspectionServiceOrder>
  confirm(downPaymentPaid: boolean): Promise<boolean>
}

const REFRESH_CODES = new Set(['INS_ORDER_NOT_CANCELLABLE', 'INS_VERSION_CONFLICT', 'INS_ORDER_STATE_INVALID'])

/** The down payment node has been paid, so cancelling refunds it. */
export function hasPaidDownPayment(order: Pick<InspectionServiceOrder, 'paymentNodes'>): boolean {
  return (order.paymentNodes ?? []).some((node) => node.nodeType === 'DOWN_PAYMENT' && Boolean(node.paidAt))
}

export async function requestServiceOrderCancellation(
  input: ServiceOrderCancellationInput,
): Promise<ServiceOrderCancellationResult> {
  if (input.order.cancellable !== true) {
    return { kind: 'refresh-required', message: '订单状态已更新，请刷新后再看' }
  }
  if (!await input.confirm(hasPaidDownPayment(input.order))) return { kind: 'dismissed' }

  try {
    const order = await input.cancelServiceOrder(input.order.id, input.order.version)
    return { kind: 'cancelled', order }
  } catch (error) {
    const { status, code, message } = (error ?? {}) as { status?: unknown; code?: unknown; message?: unknown }
    if (status === 412 || (typeof code === 'string' && REFRESH_CODES.has(code))) {
      return {
        kind: 'refresh-required',
        message: typeof message === 'string' && message ? message : '订单状态已更新，请刷新后再看',
      }
    }
    return { kind: 'failed', message: '取消失败，请检查网络后重试' }
  }
}
