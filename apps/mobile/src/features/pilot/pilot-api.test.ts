import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiRequestError,
  publicRequest,
  inspectionAuthApi,
} from '../inspection/data/service-flow/uni-booking-http-client'
import { saveBookingAuthSession } from '../inspection/application/service-flow/booking-auth-context'
import {
  formatPilotDate,
  getContact,
  getTaskList,
  loginPilot,
  maskNumber,
  taskCommands,
} from './pilot-api'
import type { PilotTask } from './pilot-api'

vi.mock('../inspection/data/service-flow/uni-booking-http-client', () => ({
  ApiRequestError: class extends Error {
    constructor(message: string, readonly status: number) {
      super(message)
    }
  },
  publicRequest: vi.fn(),
  inspectionAuthApi: { login: vi.fn() },
  signOutBookingSession: vi.fn(),
}))
vi.mock('../inspection/application/service-flow/booking-auth-context', () => ({
  saveBookingAuthSession: vi.fn(),
  getBookingAuthContext: () => ({ getAccessToken: () => 'pilot-access', getPrincipalId: () => 'pilot' }),
}))
const session = {
  accessToken: 'test-access',
  tokenType: 'Bearer' as const,
  refreshToken: 'test-refresh',
  expiresInSeconds: 600,
}
beforeEach(() => {
  vi.resetAllMocks()
})

describe('飞手端 API', () => {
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
      '/api/v1/pilot/inspection/tasks?scope=HALL&page=1&pageSize=20',
      '/api/v1/pilot/inspection/tasks?scope=MINE&page=2&pageSize=20&status=IN_PROGRESS',
    ])
  })
  it('同一命令重试复用幂等键，版本变化后新建', async () => {
    const cmd = taskCommands()
    const task = { visitId: 'visit', version: 2 } as PilotTask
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
