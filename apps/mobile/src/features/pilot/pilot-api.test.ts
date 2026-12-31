import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiRequestError,
  publicRequest,
  inspectionAuthApi,
} from '../inspection/data/service-flow/uni-booking-http-client'
import { saveBookingAuthSession } from '../inspection/application/service-flow/booking-auth-context'
import {
  detailUrl,
  formatPilotDate,
  getContact,
  getTask,
  getPilotProfile,
  getTaskList,
  getReminders,
  unreadCount,
  reminderCommands,
  loginPilot,
  maskNumber,
  parseTaskSource,
  startWaitReason,
  taskCommands,
  taskSourceLabel,
} from './pilot-api'
import type { PilotTask } from './pilot-api'

vi.mock('../inspection/data/service-flow/uni-booking-http-client', () => ({
  ApiRequestError: class extends Error {
    constructor(
      message: string,
      readonly status: number,
      readonly code: string | null,
      readonly details: Record<string, unknown> | null = null,
    ) {
      super(message)
    }
  },
  publicRequest: vi.fn(),
  inspectionAuthApi: { login: vi.fn() },
  signOutBookingSession: vi.fn(),
}))
const { getAccessToken } = vi.hoisted(() => ({ getAccessToken: vi.fn<[], string | null>() }))
vi.mock('../inspection/application/service-flow/booking-auth-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../inspection/application/service-flow/booking-auth-context')>()),
  saveBookingAuthSession: vi.fn(),
  getBookingAuthContext: () => ({ getAccessToken, getPrincipalId: () => 'pilot' }),
}))
const session = {
  accessToken: 'test-access',
  tokenType: 'Bearer' as const,
  refreshToken: 'test-refresh',
  expiresInSeconds: 600,
}
beforeEach(() => {
  vi.resetAllMocks()
  getAccessToken.mockReturnValue('pilot-access')
})

describe('飞手端 API', () => {
  it('本人提醒列表兼容原地址，未读筛选使用服务端结果', async () => {
    vi.mocked(publicRequest).mockResolvedValue({ items: [], unreadCount: 109 })
    await getReminders()
    await getReminders(true, 2)
    expect(await unreadCount()).toBe(109)
    expect(vi.mocked(publicRequest).mock.calls.map(([request]) => request.url)).toEqual([
      '/api/v1/pilot/reminders',
      '/api/v1/pilot/reminders?unreadOnly=true&page=2',
      '/api/v1/pilot/reminders/unread-count',
    ])
  })
  it('全部已读重试复用回执，成功后的新操作与单条标记各用新键', async () => {
    const mark = reminderCommands()
    vi.mocked(publicRequest).mockRejectedValueOnce(new Error('超时')).mockResolvedValue(undefined)
    await expect(mark()).rejects.toThrow('超时')
    await mark()
    await mark()
    await mark('single/id')
    const calls = vi.mocked(publicRequest).mock.calls.map(([options]) => options)
    expect(calls.map(c => c.method)).toEqual(['PUT', 'PUT', 'PUT', 'PUT'])
    expect(calls[0].url).toBe('/api/v1/pilot/reminders/read-all')
    expect(calls[3].url).toBe('/api/v1/pilot/reminders/single%2Fid/read')
    const keys = calls.map(c => c.headers?.['Idempotency-Key'])
    expect(keys[0]).toBeTruthy()
    expect(keys[0]).toBe(keys[1])
    expect(new Set(keys).size).toBe(3)
  })
  it('账号切换时丢弃晚到的提醒和回执', async () => {
    vi.mocked(publicRequest).mockImplementationOnce(async () => {
      getAccessToken.mockReturnValue('other-account')
      return { unreadCount: 1 }
    })
    await expect(unreadCount()).rejects.toThrow('登录账号已变更')
    vi.mocked(publicRequest).mockImplementationOnce(async () => {
      getAccessToken.mockReturnValue('expired-account')
      return undefined
    })
    await expect(reminderCommands()('hidden')).rejects.toThrow('登录账号已变更')
  })
  it('换账号后丢弃旧账号返回的资料和错误', async () => {
    vi.mocked(publicRequest).mockImplementationOnce(async () => {
      getAccessToken.mockReturnValue('other-account')
      return { displayName: '旧账号' }
    })
    await expect(getPilotProfile()).rejects.toThrow('登录账号已变更')
    getAccessToken.mockReturnValue('pilot-access')
    vi.mocked(publicRequest).mockImplementationOnce(async () => {
      getAccessToken.mockReturnValue('other-account')
      throw new ApiRequestError('旧账号已过期', 401, 'COMMON_UNAUTHORIZED')
    })
    await expect(getPilotProfile()).rejects.toThrow('登录账号已变更')
  })
  it('同一账号刷新凭证后仍能读取本次结果，刷新遭拒时保留 401', async () => {
    const subject = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const payload = btoa(JSON.stringify({ sub: subject, sid: '11111111-2222-3333-4444-555555555555' }))
    getAccessToken.mockReturnValue('old.' + payload + '.sig')
    vi.mocked(publicRequest).mockImplementationOnce(async () => {
      getAccessToken.mockReturnValue('new.' + payload + '.sig')
      return { displayName: '同一账号' }
    })
    await expect(getPilotProfile()).resolves.toEqual({ displayName: '同一账号' })
    vi.mocked(publicRequest).mockImplementationOnce(async () => {
      const signedInAgain = btoa(JSON.stringify({ sub: subject, sid: '11111111-2222-3333-4444-666666666666' }))
      getAccessToken.mockReturnValue('new.' + signedInAgain + '.sig')
      return { displayName: '之前的登录' }
    })
    await expect(getPilotProfile()).rejects.toThrow('登录账号已变更')
    const expired = new ApiRequestError('登录过期', 401, 'COMMON_UNAUTHORIZED')
    vi.mocked(publicRequest).mockImplementationOnce(async () => {
      getAccessToken.mockReturnValue(null)
      throw expired
    })
    await expect(getPilotProfile()).rejects.toBe(expired)
  })
  it('服务端验明在职身份后才保存会话', async () => {
    vi.mocked(inspectionAuthApi.login).mockResolvedValue(session)
    await loginPilot(' 13900000000 ', 'test-password')
    expect(inspectionAuthApi.login).toHaveBeenCalledWith('13900000000', 'test-password')
    expect(publicRequest).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/api/v1/pilot/me', authMode: 'captured' }),
    )
    expect(saveBookingAuthSession).toHaveBeenCalledWith(session)
  })
  it('客户凭证遭飞手接口拒绝时，撤销刚签发的会话', async () => {
    vi.mocked(inspectionAuthApi.login).mockResolvedValue(session)
    vi.mocked(publicRequest)
      .mockRejectedValueOnce(new ApiRequestError('角色不匹配', 403, 'FORBIDDEN'))
      .mockResolvedValue(undefined)
    await expect(loginPilot('13900000001', 'test-password')).rejects.toThrow('在职飞手')
    expect(saveBookingAuthSession).not.toHaveBeenCalled()
    expect(publicRequest).toHaveBeenLastCalledWith({
      url: '/api/v1/auth/logout',
      method: 'POST',
      data: { refreshToken: session.refreshToken },
    })
  })
  it('大厅无个人状态筛选，我的任务按状态分页', async () => {
    await getTaskList('HALL', 'AVAILABLE', 1)
    await getTaskList('MINE', 'IN_PROGRESS', 2)
    expect(vi.mocked(publicRequest).mock.calls.map(([input]) => input.url)).toEqual([
      '/api/v1/pilot/tasks?scope=HALL&page=1&pageSize=20',
      '/api/v1/pilot/tasks?scope=MINE&page=2&pageSize=20&status=IN_PROGRESS',
    ])
  })
  it('旧服务缺少任务列表接口时提示检查版本，重试仍读取真实列表', async () => {
    const missing = new ApiRequestError('资源不存在', 404, 'COMMON_NOT_FOUND')
    const empty = { items: [], total: 0, page: 1, pageSize: 20 }
    vi.mocked(publicRequest).mockRejectedValueOnce(missing).mockResolvedValueOnce(empty)
    await expect(getTaskList('HALL', 'AVAILABLE', 1)).rejects.toMatchObject({
      message: '飞手任务列表接口不可用，请联系管理员检查服务版本。', status: 404, code: 'COMMON_NOT_FOUND',
    })
    await expect(getTaskList('HALL', 'AVAILABLE', 1)).resolves.toEqual(empty)
  })
  it('任务详情失效、其他列表错误保持服务端原因', async () => {
    const missing = new ApiRequestError('资源不存在', 404, 'COMMON_NOT_FOUND')
    vi.mocked(publicRequest).mockRejectedValueOnce(missing)
    await expect(getTask('visit', 'INSPECTION')).rejects.toBe(missing)
    for (const reason of [
      new ApiRequestError('飞手资料不可用', 404, 'PILOT_NOT_FOUND'),
      new ApiRequestError('服务忙', 503, 'COMMON_UNAVAILABLE'),
    ]) {
      vi.mocked(publicRequest).mockRejectedValueOnce(reason)
      await expect(getTaskList('MINE', 'PENDING', 1)).rejects.toBe(reason)
    }
  })
  it('旧巡检链接和跨来源同编号的详情各自回到正确的任务', async () => {
    expect(parseTaskSource(undefined)).toBe('INSPECTION')
    expect(parseTaskSource('PRO_SERVICE')).toBe('PRO_SERVICE')
    expect(parseTaskSource('OTHER')).toBeNull()
    expect(detailUrl('a/b', 'INSPECTION')).toBe('/pages/detail?id=a%2Fb')
    expect(detailUrl('a/b', 'PRO_SERVICE')).toBe('/pages/detail?id=a%2Fb&source=PRO_SERVICE')
    await getTask('a/b', 'INSPECTION')
    await getTask('a/b', 'PRO_SERVICE')
    expect(vi.mocked(publicRequest).mock.calls.map(([input]) => input.url)).toEqual([
      '/api/v1/pilot/inspection/tasks/a%2Fb',
      '/api/v1/pilot/service-order/tasks/a%2Fb',
    ])
  })
  it('通用飞行作业单独接单、放弃和记现场进度，与同编号巡检隔离幂等键', async () => {
    const cmd = taskCommands()
    const inspection = { visitId: 'same-id', version: 3, source: 'INSPECTION' } as PilotTask
    const flight: PilotTask = { ...inspection, source: 'PRO_SERVICE' }
    await cmd(inspection, 'claim')
    await cmd(flight, 'claim')
    await cmd(flight, 'claim')
    await cmd(flight, 'release')
    const body = { eventCode: 'SERVICE_STARTED', message: '飞手已确认到场开工', deviceName: '样例设备' }
    await cmd(flight, 'progress-events', body)
    const calls = vi.mocked(publicRequest).mock.calls.map(([input]) => input)
    expect(calls.map(input => input.url)).toEqual([
      '/api/v1/pilot/inspection/tasks/same-id/claim',
      '/api/v1/pilot/service-order/tasks/same-id/claim',
      '/api/v1/pilot/service-order/tasks/same-id/claim',
      '/api/v1/pilot/service-order/tasks/same-id/release',
      '/api/v1/pilot/service-order/tasks/same-id/progress-events',
    ])
    expect(calls[1].headers!['Idempotency-Key']).not.toBe(calls[0].headers!['Idempotency-Key'])
    expect(calls[2].headers!['Idempotency-Key']).toBe(calls[1].headers!['Idempotency-Key'])
    expect(calls[4]).toMatchObject({ method: 'POST', data: body, headers: { 'If-Match': '"3"' } })
  })
  it('飞行作业显示订单类型，待整单开工时向飞手说明原因', () => {
    const flight = { source: 'PRO_SERVICE', serviceType: 'SURVEY', orderStatus: 'AWAITING_START' } as PilotTask
    expect(taskSourceLabel(flight)).toBe('测绘 · 飞行作业')
    expect(startWaitReason(flight)).toContain('服务商操作员在工作台')
    expect(taskSourceLabel({ source: 'INSPECTION', serviceType: null, visitNo: 2 })).toBe('第 2 次巡检')
  })
  it('同一命令重试复用幂等键，版本变化后新建', async () => {
    const cmd = taskCommands()
    const task = { visitId: 'visit', version: 2, source: 'INSPECTION' } as PilotTask
    await cmd(task, 'claim')
    await cmd(task, 'claim')
    await cmd({ ...task, version: 3 }, 'release')
    const headers = vi.mocked(publicRequest).mock.calls.map(([input]) => input.headers!)
    expect(headers[0]['If-Match']).toBe('"2"')
    expect(headers[0]['Idempotency-Key']).toBe(headers[1]['Idempotency-Key'])
    expect(headers[2]['Idempotency-Key']).not.toBe(headers[0]['Idempotency-Key'])
  })
  it('查看完整电话只走当前任务专用接口', async () => {
    await getContact('a/b')
    expect(publicRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: '/api/v1/pilot/inspection/tasks/a%2Fb/contact-access',
      }),
    )
  })
  it('未排期和跨日时间，以及资料中的手机号展示', () => {
    expect(formatPilotDate(null)).toBe('排期待确认')
    expect(formatPilotDate('2026-11-27T17:00:00Z')).toBe('2026-11-28 01:00')
    expect(maskNumber('13900000000')).toBe('139****0000')
  })
})
