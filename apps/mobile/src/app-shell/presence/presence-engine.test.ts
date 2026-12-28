import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearBookingAuthSession,
  onBookingSessionChanged,
  replaceBookingAccessToken,
  saveBookingAuthSession,
} from '../../features/inspection/application/service-flow/booking-auth-context'
import {
  createPresenceEngine,
  type PresenceHeartbeatPayload,
  type PresenceLeavePayload,
} from './presence-engine'
import {
  clearAllPresenceMediaPlayers,
  setPresenceMediaPlaying,
  subscribePresenceMediaChange,
} from './presence-media-state'

function makeJwt(subjectId: string, identity?: string): string {
  const payload = JSON.stringify(identity ? { subjectId, identity } : { subjectId })
  const base64 = btoa(payload)
  const encoded = base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `eyJhbGciOiJIUzI1NiJ9.${encoded}.sig`
}

describe('PresenceEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T02:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends 30s heartbeats, includes 5-minute idle buffer, then stops until next interaction', () => {
    let token: string | null = makeJwt('u-1')
    let media = false
    const heartbeats: PresenceHeartbeatPayload[] = []
    const leaves: PresenceLeavePayload[] = []

    const engine = createPresenceEngine({
      clientInstanceId: 'mob-test-0001',
      terminal: 'CUSTOMER_ANDROID',
      getToken: () => token,
      isMediaPlaying: () => media,
      sendHeartbeat: async (_t, payload) => {
        heartbeats.push(payload)
      },
      sendLeave: async (_t, payload) => {
        leaves.push(payload)
      },
    })

    engine.setForeground(true)
    expect(heartbeats).toHaveLength(1)
    expect(heartbeats[0].idleSeconds).toBe(0)

    // 静置 4 分 30 秒（270s）：仍在 5 分钟缓冲期内，每 30 秒正常发心跳
    vi.advanceTimersByTime(270_000)
    expect(heartbeats).toHaveLength(10) // 0,30,60,...,270
    expect(heartbeats[9].idleSeconds).toBe(270)
    expect(leaves).toHaveLength(0)

    // 到第 300 秒（满 5 分钟）：立即发 IDLE_TIMEOUT 并停止后续心跳
    vi.advanceTimersByTime(30_000)
    expect(leaves).toHaveLength(1)
    expect(leaves[0].reason).toBe('IDLE_TIMEOUT')
    expect(engine.isPausedIdle()).toBe(true)

    // 再过 10 分钟无操作：不再发任何心跳
    vi.advanceTimersByTime(600_000)
    expect(heartbeats).toHaveLength(10)

    // 用户再次触屏：立即恢复新一轮会话
    engine.recordInteraction()
    expect(engine.isPausedIdle()).toBe(false)
    expect(heartbeats).toHaveLength(11)
    token = null
    engine.dispose()
  })

  it('keeps session alive during video/course playback without touch and starts 5-min timer after pause', () => {
    const token = makeJwt('u-1')
    let media = true
    const heartbeats: PresenceHeartbeatPayload[] = []
    const leaves: PresenceLeavePayload[] = []

    const engine = createPresenceEngine({
      clientInstanceId: 'mob-video-001',
      terminal: 'CUSTOMER_IOS',
      getToken: () => token,
      isMediaPlaying: () => media,
      sendHeartbeat: async (_t, payload) => {
        heartbeats.push(payload)
      },
      sendLeave: async (_t, payload) => {
        leaves.push(payload)
      },
    })

    engine.setForeground(true)
    engine.onMediaChanged(true)

    // 连续播放 12 分钟不碰屏幕：全程保持在线、不触发离线
    vi.advanceTimersByTime(12 * 60_000)
    expect(leaves).toHaveLength(0)
    expect(heartbeats.at(-1)?.mediaPlaying).toBe(true)
    expect(heartbeats.at(-1)?.idleSeconds).toBe(0)

    // 视频暂停后：再过 4 分钟仍在线，满 5 分钟触发 IDLE_TIMEOUT
    media = false
    engine.onMediaChanged(false)
    vi.advanceTimersByTime(240_000)
    expect(leaves).toHaveLength(0)
    vi.advanceTimersByTime(60_000)
    expect(leaves).toHaveLength(1)
    expect(leaves[0].reason).toBe('IDLE_TIMEOUT')
    engine.dispose()
  })

  it('closes immediately on foreground hide and splits stream on enterprise identity switch', () => {
    let token: string | null = makeJwt('u-1')
    const leaves: Array<{ token: string; reason: string }> = []
    const heartbeats: string[] = []

    const engine = createPresenceEngine({
      clientInstanceId: 'h5-inst-0001',
      terminal: 'CUSTOMER_H5',
      getToken: () => token,
      isMediaPlaying: () => false,
      sendHeartbeat: async (t) => {
        heartbeats.push(t)
      },
      sendLeave: async (t, payload) => {
        leaves.push({ token: t, reason: payload.reason })
      },
    })

    engine.setForeground(true)
    expect(heartbeats).toHaveLength(1)

    // 切换到企业采购身份：旧身份以 IDENTITY_SWITCH 立即结算，新身份立即开启心跳
    const prev = token
    const entToken = makeJwt('u-1', 'ent-999')
    token = entToken
    engine.onTokenChanged(prev, entToken)
    expect(leaves).toEqual([{ token: prev!, reason: 'IDENTITY_SWITCH' }])
    expect(heartbeats).toHaveLength(2)
    expect(heartbeats[1]).toBe(entToken)

    // 切后台 / 关网页：立即 FOREGROUND_LEAVE，不等待 5 分钟
    engine.setForeground(false)
    expect(leaves).toHaveLength(2)
    expect(leaves[1].reason).toBe('FOREGROUND_LEAVE')
    engine.dispose()
  })

  it('notifies session listeners immediately when replaceBookingAccessToken switches customer identity', () => {
    const store = new Map<string, unknown>()
    vi.stubGlobal('uni', {
      getStorageSync: (k: string) => store.get(k) ?? '',
      setStorageSync: (k: string, v: unknown) => store.set(k, v),
      removeStorageSync: (k: string) => store.delete(k),
    })

    const observed: Array<[string | null, string | null]> = []
    const unsubscribe = onBookingSessionChanged((prev, next) => {
      observed.push([prev, next])
    })

    const personalJwt = makeJwt('00000000-0000-4000-8000-000000000001')
    const enterpriseJwt = makeJwt('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000099')
    saveBookingAuthSession({ accessToken: personalJwt, expiresInSeconds: 900 })
    replaceBookingAccessToken({ accessToken: enterpriseJwt, expiresInSeconds: 900 })
    clearBookingAuthSession()

    unsubscribe()
    vi.unstubAllGlobals()

    expect(observed).toEqual([
      [null, personalJwt],
      [personalJwt, enterpriseJwt],
      [enterpriseJwt, null],
    ])
  })

  it('throttles repeated playing=true notifications during high-frequency timeupdate ticks', () => {
    clearAllPresenceMediaPlayers()
    const events: boolean[] = []
    const unsubscribe = subscribePresenceMediaChange((playing) => events.push(playing))

    setPresenceMediaPlaying('video-feed-1', true)
    expect(events).toEqual([true])

    // High-frequency timeupdate ticks within 1s must not re-fire listeners.
    vi.advanceTimersByTime(200)
    setPresenceMediaPlaying('video-feed-1', true)
    vi.advanceTimersByTime(200)
    setPresenceMediaPlaying('dom-media', true)
    expect(events).toEqual([true])

    // After 1s of continuous playback, a keepalive tick notifies once.
    vi.advanceTimersByTime(700)
    setPresenceMediaPlaying('video-feed-1', true)
    expect(events).toEqual([true, true])

    // Stopping all players notifies false immediately without throttle delay.
    setPresenceMediaPlaying('video-feed-1', false)
    setPresenceMediaPlaying('dom-media', false)
    expect(events).toEqual([true, true, false])

    unsubscribe()
    clearAllPresenceMediaPlayers()
  })
})
