import { charCount, formatMoney, yuanToMinor } from '@/core/ui/format'

import type {
  DeliveryFileType,
  ReservationStage,
  ReservationStatus,
  ReservationSummary,
  ServiceOrder,
  ServiceVisit,
} from './inspection-workbench-api'

// 服务商巡检工作台的页面规则。都和后端服务层的校验一致（PlanApplicationService、OrderApplicationService、
// DeliveryApplicationService）；后端仍会再校验一次，这里只决定按钮能不能点、提交前提示哪里不对。

export type VisitAction = 'SCHEDULE' | 'SERVICE_STARTED' | 'SERVICE_PROGRESS' | 'SERVICE_COMPLETED' | 'DELIVER'

export const VISIT_ACTION_LABELS: Record<VisitAction, string> = {
  SCHEDULE: '排期',
  SERVICE_STARTED: '开始巡检',
  SERVICE_PROGRESS: '记一条进度',
  SERVICE_COMPLETED: '现场完成',
  DELIVER: '上传交付并发布',
}

export function visitServiceCompleted(visit: Pick<ServiceVisit, 'status' | 'progress'>): boolean {
  return visit.status === 'DELIVERED' || visit.status === 'ACCEPTED'
    || visit.progress.some((event) => event.eventCode === 'SERVICE_COMPLETED')
}

export function hasTeamAndDevice(order: Pick<ServiceOrder, 'assignments' | 'visits'>, visit: ServiceVisit): boolean {
  // 服务单汇总也包含其他巡检次绑定的飞手和飞手现场登记的设备。
  const hasTeam = !!visit.pilot || order.assignments.some(item => item.type === 'TEAM_MEMBER'
    && !order.visits.some(other => other.pilot?.pilotId === item.resourceId))
  const hasDevice = order.assignments.some(item => item.type === 'DEVICE'
    && !order.visits.some(other => other.id !== visit.id && other.id === item.resourceId))
  return hasTeam && hasDevice
}

export interface VisitActionState {
  action: VisitAction
  enabled: boolean
  /** 不能点时说明原因。 */
  reason: string | null
}

/**
 * 某一次巡检现在能做的服务商动作（照 infra/scripts/dev-advance-reservation.cjs 的 pendingActions，
 * 加上后端的前置条件）：
 * - 待排期：排期；已排期：可以改排期，安排好人员和设备、上一次现场完成后能开始；
 * - 巡检中、现场没完成：记进度、现场完成；现场完成后：上传交付并发布；
 * - 已交付、已验收：没有动作（等客户验收 / 已结束）。
 */
export function visitActions(
  order: Pick<ServiceOrder, 'assignments' | 'visits'> & Partial<Pick<ServiceOrder, 'status'>>,
  visit: ServiceVisit,
): VisitActionState[] {
  const ok = (action: VisitAction): VisitActionState => ({ action, enabled: true, reason: null })
  const blocked = (action: VisitAction, reason: string): VisitActionState => ({ action, enabled: false, reason })
  // S4-1：首付到账之前、客户取消之后，服务端不让排期和推进。
  if (order.status === 'AWAITING_PAYMENT') return [blocked('SCHEDULE', '客户付首付后才能排期')]
  if (order.status === 'CANCELLED') return []
  switch (visit.status) {
    case 'PENDING_SCHEDULE':
      return [ok('SCHEDULE'), blocked('SERVICE_STARTED', '先排期')]
    case 'SCHEDULED': {
      const previous = order.visits.find((other) => other.visitNo === visit.visitNo - 1)
      // 客户的改期申请还没处理时先不开工：开工后就不能再同意改期了。
      const start = visit.reschedule?.status === 'REQUESTED'
        ? blocked('SERVICE_STARTED', '客户申请了改期，先同意或拒绝')
        : !hasTeamAndDevice(order, visit)
          ? blocked('SERVICE_STARTED', '先安排人员和设备（各至少一项）')
          : previous && !visitServiceCompleted(previous)
            ? blocked('SERVICE_STARTED', `第 ${previous.visitNo} 次巡检现场还没完成`)
            : ok('SERVICE_STARTED')
      return [ok('SCHEDULE'), start]
    }
    // 客户退回整改（B2）：重新上传交付并发布，客户再验收。
    case 'REWORK':
      return [ok('DELIVER')]
    case 'IN_PROGRESS':
      return visitServiceCompleted(visit)
        ? [ok('DELIVER')]
        : [ok('SERVICE_PROGRESS'), ok('SERVICE_COMPLETED'), blocked('DELIVER', '现场完成后才能发布交付')]
    default:
      return []
  }
}

/**
 * 客户的改期申请在“每次巡检”一行里的说明（C3）：待处理时写申请的新日期和原因，处理过的写结果；没申请过返回 null。
 */
export function rescheduleNotice(visit: Pick<ServiceVisit, 'reschedule'>): string | null {
  const request = visit.reschedule
  if (!request) return null
  switch (request.status) {
    case 'REQUESTED':
      return `客户申请改到 ${request.requestedDate} · 原因：${request.reason}`
    case 'APPROVED':
      return `已同意改期：${request.fromDate} → ${request.requestedDate}${request.decisionNote ? `（${request.decisionNote}）` : ''}`
    case 'REJECTED':
      return `已拒绝改到 ${request.requestedDate}${request.decisionNote ? `：${request.decisionNote}` : ''}`
    default:
      return null
  }
}

/** 客户退回整改、还没重新交付时，要改的地方（客户原话）；其他时候为 null。 */
export function reworkNotice(visit: Pick<ServiceVisit, 'status' | 'rework'>): string | null {
  return visit.status === 'REWORK' && visit.rework ? `客户退回整改：${visit.rework.reason}` : null
}

/**
 * 能不能处理改期申请：有待处理的申请且服务单没取消。同意时后端还要求这次巡检没开工、新日期合规，
 * 不合规的只能拒绝，页面不预判，由后端的 409 说明。
 */
export function canDecideReschedule(
  order: Partial<Pick<ServiceOrder, 'status'>>,
  visit: Pick<ServiceVisit, 'reschedule'>,
): boolean {
  return visit.reschedule?.status === 'REQUESTED' && order.status !== 'CANCELLED'
}

export interface AssignmentDraft {
  type: 'TEAM_MEMBER' | 'DEVICE'
  displayName: string
  roleLabel: string
  contactMobile: string
  certifiedPilot: boolean
}

/**
 * 团队和设备安排的检查（后端 validAssignments）：1–30 项，至少一台设备，补充人员时可填手机号；
 * 持证飞手只能勾在人员上（2.6.0）。
 */
export function arrangementProblem(list: readonly AssignmentDraft[]): string | null {
  if (list.length === 0 || list.length > 30) return '要有 1–30 项'
  if (!list.some((row) => row.type === 'DEVICE')) return '至少安排一台设备'
  for (const [index, row] of list.entries()) {
    if (!row.displayName.trim() || charCount(row.displayName.trim()) > 120) return `第 ${index + 1} 项要填名称（≤120 字）`
    if (charCount(row.roleLabel.trim()) > 80) return `第 ${index + 1} 项的角色最多 80 个字`
    if (row.contactMobile.trim() && !/^1[3-9]\d{9}$/.test(row.contactMobile.trim())) {
      return `第 ${index + 1} 项的手机号格式不对`
    }
    if (row.type === 'DEVICE' && row.certifiedPilot) return `第 ${index + 1} 项是设备，不能标持证飞手`
  }
  return null
}

/** 履约页会显示的“持证飞手 N 名”：勾了持证的人员数（负责人勾了也算）。 */
export function certifiedPilotCount(list: readonly Pick<AssignmentDraft, 'type' | 'certifiedPilot'>[]): number {
  return list.filter((row) => row.type === 'TEAM_MEMBER' && row.certifiedPilot).length
}

/** 缺失首付记录的在线单不能按线下单放行。机构、巡检方式及每次排期另行校验。 */
export function canDispatchPilot(order: Pick<ServiceOrder, 'status' | 'paymentMode' | 'paymentNodes'>): boolean {
  if (order.status === 'AWAITING_PAYMENT' || order.status === 'CANCELLED') return false
  return order.paymentMode === 'NONE' || (order.paymentMode === 'NODES'
    && !!order.paymentNodes?.some(node => node.nodeType === 'DOWN_PAYMENT' && node.paidAt && !node.refund))
}

/** 服务单还没全部验收时都能改团队和设备安排。 */
export function canArrange(order: Pick<ServiceOrder, 'status'>): boolean {
  // S4-1：首付没到账、客户已取消时服务端也不让安排。
  return order.status === 'ARRANGING' || order.status === 'IN_PROGRESS' || order.status === 'DELIVERED'
}

/** 列表的“付款状态”（S4-1）：客户现在该付哪一笔；没有要付的显示“—”。来源是服务单的付款节点（列表摘要的 paymentDue*）。 */
export function paymentStateText(
  summary: Pick<ReservationSummary, 'paymentDueNodeNo' | 'paymentDueNodeType' | 'paymentDueVisitNo' | 'paymentDueAmountMinor'>,
): string {
  if (!summary.paymentDueNodeNo) return '—'
  const amount = formatMoney(summary.paymentDueAmountMinor ?? null)
  return summary.paymentDueNodeType === 'DOWN_PAYMENT'
    ? `待付首付 ${amount}`
    : `第 ${summary.paymentDueVisitNo ?? ''} 次服务费待付 ${amount}`
}

/** 能不能出方案：预约没取消，客户还没确认（待出方案，或已出方案、客户没确认时再发一版）。 */
export function canPublishPlan(stage: ReservationStage | null, status: ReservationStatus): boolean {
  if (status === 'CANCELLED') return false
  return stage === null ? status === 'SUBMITTED' : stage === 'AWAITING_PLAN' || stage === 'AWAITING_CONFIRMATION'
}

export interface PlanItemDraft {
  code: string
  name: string
  quantity: number
  unit: string
  /** 单价（元，输入框里的文字）。 */
  unitPrice: string
}

/** 方案合计（分）：每行数量 × 单价相加；有一行单价填得不对返回 null。 */
export function planTotalMinor(items: readonly PlanItemDraft[]): number | null {
  let total = 0
  for (const item of items) {
    const unit = yuanToMinor(item.unitPrice)
    if (unit === null || !Number.isInteger(item.quantity) || item.quantity < 1) return null
    total += unit * item.quantity
  }
  return total
}

/**
 * 巡检日期：1–52 个，严格升序，不早于今天（today 是 yyyy-MM-dd）。返回第一条问题，没有问题返回 null。
 */
export function visitDatesError(dates: readonly string[], today: string): string | null {
  if (dates.length === 0) return '至少安排一次巡检'
  if (dates.length > 52) return '最多安排 52 次巡检'
  let previous = ''
  for (const [index, date] of dates.entries()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return `第 ${index + 1} 次巡检没选日期`
    if (date < today) return `第 ${index + 1} 次巡检的日期早于今天`
    if (previous && date <= previous) return `第 ${index + 1} 次巡检要晚于第 ${index} 次（日期严格往后排）`
    previous = date
  }
  return null
}

/** 北京时间的今天（yyyy-MM-dd）。 */
export function beijingToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(now)
}

/** 交付文件名的扩展名要和类型对上（后端按扩展名和 Content-Type 核对）。 */
export function fileMatchesType(fileName: string, extension: string): boolean {
  return fileName.toLowerCase().endsWith(`.${extension}`)
}

/** 发布交付的指标里，指标、塔数、巡检长度至少有一项（后端 validatePublish）。 */
export function deliveryMeasuresError(input: {
  towerCount: number | null
  inspectedLengthMeters: number | null
  metricCount: number
}): string | null {
  if (input.metricCount === 0 && input.towerCount === null && input.inspectedLengthMeters === null) {
    return '巡检长度、塔数和结果指标至少填一项'
  }
  return null
}

/**
 * 发布交付时 KML 的点位数要和塔数一致（后端 validatedFiles，422 INS_DELIVERY_POINT_COUNT_MISMATCH）：
 * 填了塔数就必须填点位数且相等；没填塔数时点位数随意。返回提交前的提示，没有问题返回 null。
 */
export function deliveryPointCountError(towerCount: number | null, pointCount: number | null): string | null {
  if (towerCount === null || towerCount === pointCount) return null
  return `KML 点位数必须和塔数一致（塔数 ${towerCount}，点位数 ${pointCount === null ? '未填' : pointCount}）`
}

/** 默认的交付物（四类文件各一份，和开发脚本一致）。 */
export const DEFAULT_DELIVERABLES: ReadonlyArray<{ code: string, name: string, fileType: DeliveryFileType }> = [
  { code: 'HD_MEDIA', name: '高清影像', fileType: 'IMAGE_ARCHIVE' },
  { code: 'DEFECT_LIST', name: '缺陷清单', fileType: 'DEFECT_LIST' },
  { code: 'POINT_MARKS', name: '点位标注', fileType: 'POINT_KML' },
  { code: 'REPORT', name: '巡检报告', fileType: 'INSPECTION_REPORT' },
]

export const SERVICE_METHOD_OPTIONS: ReadonlyArray<{ code: string, label: string }> = [
  { code: 'ROBOT_DOG', label: '机器狗巡检' },
  { code: 'THERMAL', label: '红外热成像' },
  { code: 'MANUAL_REVIEW', label: '人工复核' },
  { code: 'DRONE', label: '无人机巡检' },
]

/**
 * 一份交付文件上传失败（对象存储校验不过、网络中断）后再试要换一对幂等键：
 * 服务端对同一个键只认第一次建的文件对象，文件已被拒时沿用旧键会回 409“文件状态不允许当前操作”。
 */
export function freshUploadKeys<T extends { idempotencyKey: string; completeKey: string }>(
  pending: T,
  newKey: () => string,
): T {
  return { ...pending, idempotencyKey: newKey(), completeKey: newKey() }
}
