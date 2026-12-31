import {
  publicRequest,
  ApiRequestError,
  inspectionAuthApi,
  signOutBookingSession,
} from '../inspection/data/service-flow/uni-booking-http-client'
import {
  getBookingAuthContext,
  sameBookingSessionToken,
  saveBookingAuthSession,
} from '../inspection/application/service-flow/booking-auth-context'
import { createBookingUuid } from '../inspection/application/service-flow/booking-crypto'
import { formatBeijingTime, toBeijingDate } from '../../shared/time/beijing-time'
import type { PublishedAgreement } from '../settings/domain/agreement'
import { SERVICE_ORDER_TYPE_LABELS } from '../serviceorder/application/service-order-format'
import type { ServiceOrderStatus, ServiceOrderType } from '../serviceorder/domain/service-order'

export interface PilotProfile {
  id: string
  displayName: string
  organizationName: string
  mobile: string
  licenseType?: string
  licenseNumber?: string
  licenseValidUntil?: string
  certified: boolean
}
export type PilotStatus = 'AVAILABLE' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED'
export type PilotTaskSource = 'INSPECTION' | 'PRO_SERVICE'
export interface PilotTask {
  visitId: string
  source: PilotTaskSource
  serviceType: ServiceOrderType | null
  orderStatus: ServiceOrderStatus | null
  serviceName: string
  visitNo: number
  plannedDate?: string | null
  plannedStartAt: string | null
  areaName: string | null
  inspectionItems: string[]
  deliverables: string[]
  status: PilotStatus
  version: number
  canRelease: boolean
  canStart: boolean
  siteAddress?: string
  contactName?: string
  contactMobileMasked?: string
  deviceName?: string
  progress: { message: string; occurredAt: string; eventCode: string }[]
}
export const reminderKinds = {
  ASSIGNED: '任务指派',
  RECALLED: '任务收回',
  RESCHEDULED: '排期调整',
  CANCELLED: '任务取消',
  SYSTEM: '系统通知',
} as const

export interface PilotReminder {
  kind: keyof typeof reminderKinds
  read: boolean
  id: string
  title: string
  body: string
  occurredAt: string
  visitId?: string | null
  source?: PilotTaskSource | null
}

export const statusLabels: Record<PilotStatus, string> = {
  AVAILABLE: '待接单',
  PENDING: '待开工',
  IN_PROGRESS: '进行中',
  COMPLETED: '现场已完成',
}

export const signOutPilot = signOutBookingSession
export const pilotToken = () => getBookingAuthContext().getAccessToken()
// Links sent before service-order tasks existed carry only the inspection visit id.
export function parseTaskSource(raw: unknown): PilotTaskSource | null {
  if (raw == null || raw === 'INSPECTION') return 'INSPECTION'
  return raw === 'PRO_SERVICE' ? 'PRO_SERVICE' : null
}
const taskPaths: Record<PilotTaskSource, string> = {
  INSPECTION: '/api/v1/pilot/inspection/tasks/',
  PRO_SERVICE: '/api/v1/pilot/service-order/tasks/',
}
const taskPath = (id: string, source: PilotTaskSource) => taskPaths[source] + encodeURIComponent(id)
export const detailUrl = (id: string, source: PilotTaskSource) =>
  '/pages/detail?id=' + encodeURIComponent(id) + (source === 'PRO_SERVICE' ? '&source=PRO_SERVICE' : '')
export const goDetail = (id: string, source: PilotTaskSource, form?: 'start' | 'progress') =>
  uni.navigateTo({ url: detailUrl(id, source) + (form ? '&form=' + form : '') })
// A command may finish after the originating page was closed. Visible task views re-read the API.
export const PILOT_TASK_CHANGED = 'pilot:task-changed'

export function taskSourceLabel(task: Pick<PilotTask, 'source' | 'serviceType' | 'visitNo'>) {
  if (task.source === 'PRO_SERVICE') {
    return task.serviceType ? SERVICE_ORDER_TYPE_LABELS[task.serviceType] + ' · 飞行作业' : '飞行作业'
  }
  return '第 ' + task.visitNo + ' 次巡检'
}

export function startWaitReason(task: PilotTask) {
  if (task.source === 'PRO_SERVICE') {
    return task.orderStatus === 'AWAITING_START' ? '请等待服务商操作员在工作台启动服务订单。' : '暂未开放开工，请核对服务商的作业安排。'
  }
  return task.plannedStartAt ? '请等待前一次现场巡检完成。' : '请等待操作员确认具体开工时间。'
}

export function formatPilotDate(iso?: string | null): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return '排期待确认'
  return toBeijingDate(new Date(iso)) + ' ' + formatBeijingTime(iso)
}

export function formatPilotSchedule(task?: Pick<PilotTask, 'plannedStartAt' | 'plannedDate'> | null) {
  const [date, time] = formatPilotDate(task?.plannedStartAt).split(' ')
  if (time) return { primary: time, secondary: date }
  if (task?.plannedDate) return { primary: task.plannedDate, secondary: '时段待定' }
  return { primary: '排期待确认', secondary: '' }
}

export function maskNumber(value?: string | null): string {
  return (value ?? '').replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2')
}

async function call<T>(
  url: string,
  method: 'GET' | 'POST' | 'PUT' = 'GET',
  data?: unknown,
  headers?: Record<string, string>,
) {
  const token = pilotToken()
  if (!token) throw new ApiRequestError('请先登录飞手端', 401, 'LOGIN_REQUIRED')
  const checkOwner = () => {
    if (!sameBookingSessionToken(token, pilotToken())) {
      throw new ApiRequestError('登录账号已变更，请重新操作', 409, 'AUTH_SESSION_CHANGED')
    }
  }
  let result: T
  try {
    result = await publicRequest<T>({
      url,
      method,
      data,
      headers: { ...headers, Authorization: 'Bearer ' + token },
    })
  } catch (error) {
    // A refused refresh already cleared the initiating session and still needs the login screen.
    if (!(error instanceof ApiRequestError && error.status === 401 && !pilotToken())) checkOwner()
    throw error
  }
  checkOwner()
  return result
}

export const getPilotProfile = () => call<PilotProfile>('/api/v1/pilot/me')
export async function loginPilot(phone: string, password: string) {
  const session = await inspectionAuthApi.login(phone.trim(), password)
  try {
    await publicRequest<PilotProfile>({
      url: '/api/v1/pilot/me',
      method: 'GET',
      authMode: 'captured',
      headers: { Authorization: 'Bearer ' + session.accessToken },
    })
  } catch (error) {
    if (session.refreshToken) {
      void publicRequest({
        url: '/api/v1/auth/logout',
        method: 'POST',
        data: { refreshToken: session.refreshToken },
      }).catch(() => undefined)
    }
    if (error instanceof ApiRequestError && error.status === 403)
      throw new Error('请使用所属服务商开通的在职飞手账号')
    throw error
  }
  saveBookingAuthSession(session)
}

export function handlePilotError(error: unknown): string {
  if (error instanceof ApiRequestError && error.status === 401) {
    signOutPilot()
    uni.reLaunch({ url: '/pages/login' })
    return '登录已过期，请重新登录'
  }
  return error instanceof Error ? error.message : '请求失败，请稍后重试'
}

export async function getTaskList(scope: 'HALL' | 'MINE', status: PilotStatus, page: number) {
  const params =
    'scope=' + scope + '&page=' + page + '&pageSize=20' + (scope === 'MINE' ? '&status=' + status : '')
  try {
    return await call<{ items: PilotTask[]; total: number; page: number; pageSize: number }>(
      '/api/v1/pilot/tasks?' + params,
    )
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404 && error.code === 'COMMON_NOT_FOUND') {
      throw new ApiRequestError(
        '飞手任务列表接口不可用，请联系管理员检查服务版本。', error.status, error.code, error.details,
      )
    }
    throw error
  }
}
export const getTask = (id: string, source: PilotTaskSource) => call<PilotTask>(taskPath(id, source))
export const getContact = (inspectionVisitId: string) =>
  call<{ contactMobile: string }>(taskPath(inspectionVisitId, 'INSPECTION') + '/contact-access', 'POST')
const reminderPath = '/api/v1/pilot/reminders'

export interface ReminderPage {
  items: PilotReminder[]
  total: number
  unreadCount: number
  page: number
  pageSize: number
}

export function getReminders(unreadOnly = false, page = 1) {
  const query = page === 1 && !unreadOnly ? '' : '?unreadOnly=' + unreadOnly + '&page=' + page
  return call<ReminderPage>(reminderPath + query)
}

export async function unreadCount() {
  const data = await call<{ unreadCount: number }>(reminderPath + '/unread-count')
  return data.unreadCount
}

// Keep the original receipt on a network retry. A second click after success is a new command.
export function reminderCommands() {
  let receipt: { target: string; key: string } | undefined
  return async (id?: string) => {
    const target = JSON.stringify([getBookingAuthContext().getPrincipalId(), id])
    if (receipt?.target !== target) receipt = { target, key: createBookingUuid() }
    const key = receipt.key
    const path = id == null ? '/read-all' : '/' + encodeURIComponent(id) + '/read'
    await call<void>(reminderPath + path, 'PUT', undefined, { 'Idempotency-Key': key })
    if (receipt?.key === key) receipt = undefined
  }
}

export const changePassword = (currentPassword: string, newPassword: string) =>
  call('/api/v1/pilot/me/password', 'PUT', { currentPassword, newPassword })
export const getAgreement = (doc: 'USER_AGREEMENT' | 'PRIVACY_POLICY') =>
  publicRequest<PublishedAgreement>({ url: '/api/v1/platform/agreements/' + doc, method: 'GET' })

// Keep one key for a repeated submission of the same command after an ambiguous network failure.
export function taskCommands() {
  let lastSignature = ''
  let key = ''
  return (
    task: PilotTask,
    action: 'claim' | 'release' | 'progress-events',
    body?: { eventCode: string; message: string; deviceName?: string },
  ) => {
    const signature = JSON.stringify([
      getBookingAuthContext().getPrincipalId(),
      task.source,
      task.visitId,
      task.version,
      action,
      body,
    ])
    if (signature !== lastSignature) {
      key = createBookingUuid()
      lastSignature = signature
    }
    return call<void>(taskPath(task.visitId, task.source) + '/' + action, 'POST', body, {
      'If-Match': '"' + task.version + '"',
      'Idempotency-Key': key,
    })
  }
}

export function requirePilotLogin(): boolean {
  if (pilotToken()) return true
  uni.reLaunch({ url: '/pages/login' })
  return false
}

export const confirmPilotAction = (title: string, content: string) =>
  new Promise<boolean>((resolve) => {
    uni.showModal({
      title,
      content,
      confirmText: '确认',
      cancelText: '取消',
      success: (result) => resolve(result.confirm),
      fail: () => resolve(false),
    })
  })
