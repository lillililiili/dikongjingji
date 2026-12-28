export type LogisticsStage =
  | 'SHIPPED' | 'WAITING' | 'COLLECTED' | 'IN_TRANSIT' | 'DELIVERING' | 'READY_FOR_PICKUP'
  | 'SIGNED' | 'EXCEPTION' | 'RETURNING' | 'RETURNED' | 'UPDATED'

export interface LogisticsEvent {
  id: string
  stage: LogisticsStage
  occurredAt: string
  description: string
}

export interface LogisticsSummary {
  sync: 'PENDING' | 'ACTIVE' | 'FINISHED' | 'FAILED' | 'INVALID' | 'UNSUPPORTED' | 'DISABLED'
  latest: LogisticsEvent | null
  syncedAt: string | null
}

export interface OrderLogistics {
  orderId: string
  orderNo: string
  merchantId: string
  carrierName: string
  trackingNo: string
  shippedAt: string
  summary: LogisticsSummary
  events: LogisticsEvent[]
}
