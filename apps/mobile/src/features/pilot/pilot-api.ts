import {
  publicRequest,
  ApiRequestError,
  inspectionAuthApi,
  signOutBookingSession,
} from '../inspection/data/service-flow/uni-booking-http-client'
import {
  getBookingAuthContext,
  saveBookingAuthSession,
} from '../inspection/application/service-flow/booking-auth-context'
import { createBookingUuid } from '../inspection/application/service-flow/booking-crypto'
import { formatBeijingTime, toBeijingDate } from '../../shared/time/beijing-time'
import type { PublishedAgreement } from '../settings/domain/agreement'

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
export interface PilotTask {
  visitId: string
  serviceName: string
  visitNo: number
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
export interface PilotReminder {
  id: string
  title: string
  body: string
  occurredAt: string
  visitId?: string | null
}

export const statusLabels: Record<PilotStatus, string> = {
  AVAILABLE: '待接单',
  PENDING: '待开工',
  IN_PROGRESS: '进行中',
  COMPLETED: '现场已完成',
}

export const signOutPilot = signOutBookingSession
export const pilotToken = () => getBookingAuthContext().getAccessToken()
const taskPath = (visitId: string) => '/api/v1/pilot/inspection/tasks/' + encodeURIComponent(visitId)
export const detailUrl = (visitId: string) => '/pages/detail?id=' + encodeURIComponent(visitId)
export const goDetail = (visitId: string) => uni.navigateTo({ url: detailUrl(visitId) })

export function formatPilotDate(iso?: string | null): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return '排期待确认'
  return toBeijingDate(new Date(iso)) + ' ' + formatBeijingTime(iso)
}

export function maskNumber(value?: string | null): string {
  return (value ?? '').replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2')
}

function call<T>(
  url: string,
  method: 'GET' | 'POST' | 'PUT' = 'GET',
  data?: unknown,
  headers?: Record<string, string>,
) {
  const token = pilotToken()
  if (!token) return Promise.reject(new ApiRequestError('请先登录飞手端', 401, 'LOGIN_REQUIRED'))
  return publicRequest<T>({
    url,
    method,
    data,
    headers: { ...headers, Authorization: 'Bearer ' + token },
  })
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

export const getTaskList = (scope: 'HALL' | 'MINE', status: PilotStatus, page: number) => {
  const params =
    'scope=' + scope + '&page=' + page + '&pageSize=20' + (scope === 'MINE' ? '&status=' + status : '')
  return call<{ items: PilotTask[]; total: number; page: number; pageSize: number }>(
    '/api/v1/pilot/inspection/tasks?' + params,
  )
}
export const getTask = (id: string) => call<PilotTask>(taskPath(id))
export const getContact = (id: string) =>
  call<{ contactMobile: string }>(taskPath(id) + '/contact-access', 'POST')
export const getReminders = () => call<{ items: PilotReminder[] }>('/api/v1/pilot/reminders')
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
      task.visitId,
      task.version,
      action,
      body,
    ])
    if (signature !== lastSignature) {
      key = createBookingUuid()
      lastSignature = signature
    }
    return call<void>(taskPath(task.visitId) + '/' + action, 'POST', body, {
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
