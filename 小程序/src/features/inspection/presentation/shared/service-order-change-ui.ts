// Second confirmations for the confirmed-order changes (service flow 2.5.0). Kept apart from
// inspection-cancellation-ui.ts, whose reservation modal must not speak of payments.

// F17 (C3): a confirmed order, before the first visit starts. The server decides whether it can be
// cancelled (ServiceOrder.cancellable); this only asks the customer once more.
export function confirmInspectionServiceOrderCancellation(downPaymentPaid: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: '确认取消订单？',
      content: downPaymentPaid
        ? '取消后将停止安排本次服务，已付的首付整笔原路退回。'
        : '取消后将停止安排本次服务，进行中的付款会一并关闭。',
      cancelText: '暂不取消',
      confirmText: '确认取消',
      success: (result) => resolve(result.confirm),
      fail: () => resolve(false),
    })
  })
}

// F19 (B2): returning a delivery for rework does not refund anything; the provider delivers again.
export function confirmInspectionVisitRework(visitNo: number): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: `确认退回第 ${visitNo} 次交付？`,
      content: '退回后服务商按你的意见整改并重新交付，再由你验收；退回不自动退款。',
      cancelText: '再想想',
      confirmText: '确认退回',
      success: (result) => resolve(result.confirm),
      fail: () => resolve(false),
    })
  })
}
