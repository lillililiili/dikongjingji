import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ADMIN_HEARTBEAT_INTERVAL_MS,
  ADMIN_IDLE_TIMEOUT_MS,
  createAdminPresenceController,
  isTrackableAdminRoles,
  type AdminPresenceHeartbeatPayload,
  type AdminPresenceLeavePayload,
} from './admin-presence'

describe('Web 工作台前台活跃时长采集控制器', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('采集机构员工、机构管理员以及平台内部人员（平台运营、平台客服）', () => {
    expect(isTrackableAdminRoles(undefined)).toBe(false)
    expect(isTrackableAdminRoles([])).toBe(false)
    expect(isTrackableAdminRoles(['CUSTOMER'])).toBe(false)
    expect(isTrackableAdminRoles(['PLATFORM_OPERATOR'])).toBe(true)
    expect(isTrackableAdminRoles(['PLATFORM_SUPPORT'])).toBe(true)
    expect(isTrackableAdminRoles(['PLATFORM_OPERATOR', 'PLATFORM_SUPPORT'])).toBe(true)
    expect(isTrackableAdminRoles(['PROVIDER_OPERATOR'])).toBe(true)
    expect(isTrackableAdminRoles(['PROVIDER_OPERATOR', 'PROVIDER_ADMIN'])).toBe(true)
    expect(isTrackableAdminRoles(['PROVIDER_ADMIN'])).toBe(true)
  })

  it('机构员工前台每 30 秒发心跳；无操作满 5 分钟触发 IDLE_TIMEOUT 离线，再次交互立即恢复', () => {
    let nowMs = 1_700_000_000_000
    let eligible = true
    const heartbeats: AdminPresenceHeartbeatPayload[] = []
    const leaves: Array<{ token: string | null; payload: AdminPresenceLeavePayload }> = []

    const controller = createAdminPresenceController({
      clientInstanceId: 'adm-test-01',
      isEligible: () => eligible,
      getAccessToken: () => 'jwt-staff',
      sendHeartbeat: async (payload) => {
        heartbeats.push(payload)
      },
      sendLeave: (token, payload) => {
        leaves.push({ token, payload })
      },
      now: () => nowMs,
    })

    controller.syncEligibility()
    expect(controller.isSessionOpen()).toBe(true)
    expect(heartbeats).toHaveLength(1)
    expect(heartbeats[0]).toEqual({
      clientInstanceId: 'adm-test-01',
      terminal: 'ADMIN_WEB',
      idleSeconds: 0,
      mediaPlaying: false,
      previousLeaveAt: null,
    })

    // 前进 30 秒，发出第 2 次心跳，idleSeconds=30
    nowMs += ADMIN_HEARTBEAT_INTERVAL_MS
    vi.advanceTimersByTime(ADMIN_HEARTBEAT_INTERVAL_MS)
    expect(heartbeats).toHaveLength(2)
    expect(heartbeats[1]?.idleSeconds).toBe(30)

    // 连续静置满 300 秒（剩余 270 秒），触发 IDLE_TIMEOUT 离线并停止心跳
    nowMs += ADMIN_IDLE_TIMEOUT_MS - ADMIN_HEARTBEAT_INTERVAL_MS
    vi.advanceTimersByTime(ADMIN_IDLE_TIMEOUT_MS - ADMIN_HEARTBEAT_INTERVAL_MS)
    expect(controller.isSessionOpen()).toBe(false)
    expect(controller.isPausedIdle()).toBe(true)
    expect(leaves).toHaveLength(1)
    expect(leaves[0]).toEqual({
      token: 'jwt-staff',
      payload: {
        clientInstanceId: 'adm-test-01',
        terminal: 'ADMIN_WEB',
        reason: 'IDLE_TIMEOUT',
      },
    })

    const countBeforeIdle = heartbeats.length
    nowMs += 60_000
    vi.advanceTimersByTime(60_000)
    expect(heartbeats).toHaveLength(countBeforeIdle)

    // 用户重新操作鼠标/键盘，立即恢复新会话
    controller.recordInteraction()
    expect(controller.isSessionOpen()).toBe(true)
    expect(controller.isPausedIdle()).toBe(false)
    expect(heartbeats).toHaveLength(countBeforeIdle + 1)
    expect(heartbeats.at(-1)?.idleSeconds).toBe(0)

    eligible = false
    controller.syncEligibility()
    expect(controller.isSessionOpen()).toBe(false)
    controller.dispose()
  })

  it('切到后台标签页立即上报 FOREGROUND_LEAVE，退出登录使用捕获到的令牌上报 LOGOUT', () => {
    const heartbeats: AdminPresenceHeartbeatPayload[] = []
    const leaves: Array<{ token: string | null; payload: AdminPresenceLeavePayload }> = []
    let currentToken: string | null = 'jwt-before-clear'

    const controller = createAdminPresenceController({
      clientInstanceId: 'adm-test-02',
      isEligible: () => true,
      getAccessToken: () => currentToken,
      sendHeartbeat: async (payload) => {
        heartbeats.push(payload)
      },
      sendLeave: (token, payload) => {
        leaves.push({ token, payload })
      },
    })

    controller.syncEligibility()
    expect(heartbeats).toHaveLength(1)

    controller.setForeground(false)
    expect(controller.isSessionOpen()).toBe(false)
    expect(leaves).toHaveLength(1)
    expect(leaves[0]?.payload.reason).toBe('FOREGROUND_LEAVE')

    controller.setForeground(true)
    expect(controller.isSessionOpen()).toBe(true)
    expect(heartbeats).toHaveLength(2)

    // 模拟 session.logout 先捕获 token 再清空 tokenStore
    const captured = currentToken
    currentToken = null
    controller.onLogout(captured)
    expect(leaves).toHaveLength(2)
    expect(leaves[1]).toEqual({
      token: 'jwt-before-clear',
      payload: {
        clientInstanceId: 'adm-test-02',
        terminal: 'ADMIN_WEB',
        reason: 'LOGOUT',
      },
    })

    controller.dispose()
  })
})
