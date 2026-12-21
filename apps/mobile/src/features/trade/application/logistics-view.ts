import type { LogisticsStage, LogisticsSummary, OrderLogistics } from '../domain/logistics'

const LABELS: Record<LogisticsStage, string> = {
  SHIPPED: '商家已发货',
  WAITING: '等待揽收',
  COLLECTED: '已揽收',
  IN_TRANSIT: '运输中',
  DELIVERING: '派送中',
  READY_FOR_PICKUP: '待取件',
  SIGNED: '物流已签收',
  EXCEPTION: '物流异常',
  RETURNING: '退回中',
  RETURNED: '已退回',
  UPDATED: '物流更新',
}

export function stageLabel(stage: LogisticsStage): string {
  return LABELS[stage] ?? '物流更新'
}

export function describeLogistics(summary?: LogisticsSummary | null) {
  const latest = summary?.latest
  const sync = summary?.sync ?? 'DISABLED'
  const unavailable = sync === 'DISABLED' || sync === 'UNSUPPORTED' || sync === 'INVALID'
  const alert = sync === 'FAILED' || latest?.stage === 'EXCEPTION' || latest?.stage === 'RETURNING' || latest?.stage === 'RETURNED'
  const notice = {
    DISABLED: '暂无法在线跟踪，可查看运单信息',
    UNSUPPORTED: '该承运商暂不支持在线跟踪',
    INVALID: '运单信息无法核验，请联系商家',
    FAILED: latest ? '更新失败，已保留上次的物流记录' : '物流暂时无法更新，请稍后重试',
    PENDING: '',
    ACTIVE: '',
    FINISHED: '',
  }[sync]
  return {
    title: latest ? stageLabel(latest.stage) : unavailable ? '运单信息' : '商家已发货',
    text: latest?.description || notice || '暂无揽收记录，等待快递公司更新',
    action: unavailable && !latest ? '查看运单' : '查看物流',
    notice,
    alert,
  }
}

export function timeline(detail: OrderLogistics) {
  const shipment = {
    id: 'shipment-' + detail.orderId,
    stage: 'SHIPPED' as const,
    occurredAt: detail.shippedAt,
    description: '商家已提交运单信息',
  }
  return [...detail.events, shipment].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
}
