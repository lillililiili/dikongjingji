import type { ApiClient } from '@/core/http/api-client'
import type { ServiceOrder } from './service-order-api'

export const FLIGHT_TASK_STATUS = {
  AVAILABLE: '待接单',
  ASSIGNED: '已接单',
  IN_PROGRESS: '作业中',
  COMPLETED: '现场已完成',
  CANCELLED: '已撤销',
} as const

export interface FlightTask {
  id: string
  orderId: string
  title: string
  plannedStartAt: string
  pilotId: string | null
  pilotName: string | null
  status: keyof typeof FLIGHT_TASK_STATUS
  canTransfer: boolean
  version: number
  progress: Array<{ eventCode: string, message: string, occurredAt: string }>
}

export interface NewFlightTask {
  title: string
  plannedStartAt: string
  pilotId?: string
}

export const FLIGHT_SERVICE_ORDER_TYPES: ReadonlyArray<ServiceOrder['type']> = ['AERIAL', 'SURVEY']

type DispatchSource = Pick<ServiceOrder, 'type'> & { quote?: Pick<NonNullable<ServiceOrder['quote']>, 'serviceMethod'> | null }

export function isFlightServiceOrder(order: DispatchSource): boolean {
  return FLIGHT_SERVICE_ORDER_TYPES.includes(order.type) && order.quote?.serviceMethod !== 'GROUND_SURVEY'
}

export function canDispatchFlightTasks(order: DispatchSource & Pick<ServiceOrder, 'status' | 'payment'>): boolean {
  return isFlightServiceOrder(order)
    && Boolean(order.payment.paidAt)
    && ['AWAITING_START', 'IN_SERVICE', 'REWORK'].includes(order.status)
}

const tasksPath = (orderId: string) =>
  `/api/v1/provider/service-orders/${encodeURIComponent(orderId)}/flight-tasks`
const taskPath = (task: FlightTask) => `${tasksPath(task.orderId)}/${encodeURIComponent(task.id)}`

export function createFlightTaskApi(http: ApiClient) {
  return {
    list: (orderId: string) => http.get<{ items: FlightTask[] }>(tasksPath(orderId)),
    create: (orderId: string, input: NewFlightTask, key: string) =>
      http.post<FlightTask>(tasksPath(orderId), input, { idempotencyKey: key }),
    assign: (task: FlightTask, pilotId: string, key: string) =>
      http.put<FlightTask>(taskPath(task) + '/pilot', { pilotId }, { ifMatch: task.version, idempotencyKey: key }),
    recall: (task: FlightTask, key: string) =>
      http.delete<FlightTask>(taskPath(task) + '/pilot', { ifMatch: task.version, idempotencyKey: key }),
    cancel: (task: FlightTask, key: string) =>
      http.delete<FlightTask>(taskPath(task), { ifMatch: task.version, idempotencyKey: key }),
  }
}
