import { describe, expect, it, vi } from 'vitest'

import type { ApiClient } from '@/core/http/api-client'
import { allowed, createCrewApi, ready, type Crew } from './crew-api'

const invitation: Crew = {
  id: 'assignment', demandId: 'one', taskId: null, taskLabel: '需求主飞手', taskKind: 'DEMAND',
  status: 'WAIT', label: '待确认', name: '航拍', progress: 'OPEN', city: '济南', scope: '任务',
  pilot: { id: 'pilot', name: '测试', realName: null, license: null, active: true },
  candidate: null, reason: '', team: '', count: 2, rev: 3, canEdit: true, history: [],
}

describe('指定主飞手安排', () => {
  it('普通业务仍可办理，指定先核对档期；无法安排先说明原因，不能跳过客户确认', () => {
    expect(ready(null)).toBe(true)
    expect(ready(invitation)).toBe(false)
    expect(allowed(invitation, 'confirm')).toBe(true)
    expect(allowed(invitation, 'review')).toBe(true)
    expect(allowed(invitation, 'propose')).toBe(false)
    const active: Crew = { ...invitation, status: 'OK' }
    expect(ready(active)).toBe(true)
    expect(allowed(active, 'team')).toBe(true)
    expect(allowed({ ...active, count: 1 }, 'team')).toBe(false)
    expect(allowed({ ...active, status: 'REVIEW' }, 'propose')).toBe(true)
    expect(ready({ ...active, pilot: { ...active.pilot, active: false } })).toBe(false)
    expect(allowed({ ...active, canEdit: false }, 'propose')).toBe(false)
    expect(allowed({ ...active, status: 'CHANGE' }, 'propose')).toBe(false)
    expect(ready({ ...active, status: 'CHANGE' })).toBe(false)
  })
  it('按来源读取，操作携带独立安排 ID 和版本，服务商请求不携带个人授权', async () => {
    const get = vi.fn(), post = vi.fn()
    const api = createCrewApi({ get, post } as unknown as ApiClient)
    await api.read({ reservationId: 'visit' }, 2)
    expect(get).toHaveBeenCalledWith('/api/v1/crew/one', { reservationId: 'visit', page: 2, size: 10 })
    await api.pending(1)
    expect(get).toHaveBeenCalledWith('/api/v1/crew/list', { pending: true, page: 1, size: 5 })
    await api.act(invitation, 'review', { reason: '调整拍摄档期' })
    expect(post).toHaveBeenCalledWith('/api/v1/crew/change', {
      id: 'assignment', action: 'review', rev: 3, reason: '调整拍摄档期',
    }, { idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/i) })
  })
})
