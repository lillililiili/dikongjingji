import type { MobilePresenceTerminal, PresenceLeaveReason } from './presence-media-state'

export const HEARTBEAT_INTERVAL_MS = 30_000
export const IDLE_TIMEOUT_MS = 300_000

export interface PresenceHeartbeatPayload {
  clientInstanceId: string
  terminal: MobilePresenceTerminal | 'ADMIN_WEB'
  idleSeconds: number
  mediaPlaying: boolean
  previousLeaveAt: string | null
}

export interface PresenceLeavePayload {
  clientInstanceId: string
  terminal: MobilePresenceTerminal | 'ADMIN_WEB'
  reason: PresenceLeaveReason
}

export interface PresenceEngineDeps {
  clientInstanceId: string
  terminal: MobilePresenceTerminal | 'ADMIN_WEB'
  getToken: () => string | null
  isMediaPlaying: () => boolean
  sendHeartbeat: (token: string, payload: PresenceHeartbeatPayload) => Promise<unknown>
  sendLeave: (token: string, payload: PresenceLeavePayload) => Promise<unknown> | void
  now?: () => number
}

export interface PresenceEngine {
  setForeground(visible: boolean): void
  recordInteraction(): void
  onMediaChanged(playing: boolean): void
  onTokenChanged(previousToken: string | null, nextToken: string | null): void
  onLogout(capturedToken: string | null): void
  dispose(): void
  isSessionOpen(): boolean
  isPausedIdle(): boolean
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function decodeBase64Ascii(padded: string): string {
  if (typeof atob === 'function') {
    return atob(padded)
  }
  let bits = 0
  let bitCount = 0
  let out = ''
  for (let i = 0; i < padded.length; i += 1) {
    const ch = padded[i]
    if (ch === '=') break
    const idx = BASE64_CHARS.indexOf(ch)
    if (idx < 0) continue
    bits = (bits << 6) | idx
    bitCount += 6
    if (bitCount >= 8) {
      bitCount -= 8
      out += String.fromCharCode((bits >> bitCount) & 0xff)
    }
  }
  return out
}

function decodeJwtIdentityKey(token: string | null): string | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3) return token
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const json = decodeBase64Ascii(padded)
    const payload = JSON.parse(json) as { subjectId?: string; sub?: string; identity?: string }
    const sub = payload.subjectId ?? payload.sub ?? ''
    const identity = payload.identity ?? 'PERSONAL'
    return `${sub}::${identity}`
  } catch {
    return token
  }
}

function decodeJwtSubject(token: string | null): string | null {
  if (!token) return null
  const key = decodeJwtIdentityKey(token)
  return key ? key.split('::')[0] || null : null
}

/**
 * 跨端共用的前台活跃与 5 分钟无操作含缓冲计时状态机（纯函数引擎，便于假时钟单测）。
 */
export function createPresenceEngine(deps: PresenceEngineDeps): PresenceEngine {
  const clock = deps.now ?? (() => Date.now())
  let foreground = false
  let sessionOpen = false
  let pausedIdle = false
  let lastActiveAt = clock()
  let pendingPreviousLeaveIso: string | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  let lastTokenKey: string | null = decodeJwtIdentityKey(deps.getToken())

  function clearTimers(): void {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
    if (idleTimer !== null) {
      clearTimeout(idleTimer)
      idleTimer = null
    }
  }

  function currentIdleMs(): number {
    if (deps.isMediaPlaying()) {
      lastActiveAt = clock()
      return 0
    }
    return Math.max(0, clock() - lastActiveAt)
  }

  function scheduleIdleCheck(): void {
    if (idleTimer !== null) {
      clearTimeout(idleTimer)
      idleTimer = null
    }
    if (!foreground || pausedIdle || !deps.getToken()) return
    if (deps.isMediaPlaying()) {
      lastActiveAt = clock()
      return
    }
    const remaining = Math.max(1, IDLE_TIMEOUT_MS - (clock() - lastActiveAt))
    idleTimer = setTimeout(() => {
      idleTimer = null
      if (!foreground || pausedIdle) return
      if (deps.isMediaPlaying()) {
        lastActiveAt = clock()
        return
      }
      if (clock() - lastActiveAt >= IDLE_TIMEOUT_MS) {
        triggerIdleOffline()
      } else {
        scheduleIdleCheck()
      }
    }, remaining)
  }

  function triggerIdleOffline(): void {
    pausedIdle = true
    clearTimers()
    const token = deps.getToken()
    if (sessionOpen && token) {
      sessionOpen = false
      void Promise.resolve(
        deps.sendLeave(token, {
          clientInstanceId: deps.clientInstanceId,
          terminal: deps.terminal,
          reason: 'IDLE_TIMEOUT',
        }),
      ).catch(() => undefined)
    } else {
      sessionOpen = false
    }
  }

  function dispatchHeartbeat(): void {
    if (!foreground || pausedIdle) return
    const token = deps.getToken()
    if (!token) {
      sessionOpen = false
      clearTimers()
      return
    }
    const idleMs = currentIdleMs()
    if (idleMs >= IDLE_TIMEOUT_MS) {
      triggerIdleOffline()
      return
    }
    sessionOpen = true
    lastTokenKey = decodeJwtIdentityKey(token)
    const previousLeaveAt = pendingPreviousLeaveIso
    pendingPreviousLeaveIso = null
    void deps
      .sendHeartbeat(token, {
        clientInstanceId: deps.clientInstanceId,
        terminal: deps.terminal,
        idleSeconds: Math.min(300, Math.floor(idleMs / 1000)),
        mediaPlaying: deps.isMediaPlaying(),
        previousLeaveAt,
      })
      .catch(() => {
        if (previousLeaveAt && !pendingPreviousLeaveIso) {
          pendingPreviousLeaveIso = previousLeaveAt
        }
      })
  }

  function startActiveLoop(): void {
    clearTimers()
    const token = deps.getToken()
    if (!foreground || !token) return
    pausedIdle = false
    dispatchHeartbeat()
    heartbeatTimer = setInterval(() => {
      dispatchHeartbeat()
    }, HEARTBEAT_INTERVAL_MS)
    scheduleIdleCheck()
  }

  function closeCurrentSession(token: string | null, reason: PresenceLeaveReason): void {
    clearTimers()
    if (!sessionOpen || !token) {
      sessionOpen = false
      return
    }
    sessionOpen = false
    const leaveIso = new Date(clock()).toISOString()
    Promise.resolve(
      deps.sendLeave(token, {
        clientInstanceId: deps.clientInstanceId,
        terminal: deps.terminal,
        reason,
      }),
    ).catch(() => {
      if (reason === 'FOREGROUND_LEAVE') {
        pendingPreviousLeaveIso = leaveIso
      }
    })
  }

  return {
    setForeground(visible: boolean): void {
      if (foreground === visible) return
      foreground = visible
      if (visible) {
        lastActiveAt = clock()
        pausedIdle = false
        startActiveLoop()
      } else {
        pausedIdle = false
        closeCurrentSession(deps.getToken(), 'FOREGROUND_LEAVE')
      }
    },

    recordInteraction(): void {
      lastActiveAt = clock()
      if (!foreground) return
      if (pausedIdle) {
        startActiveLoop()
      } else if (sessionOpen) {
        scheduleIdleCheck()
      } else if (deps.getToken()) {
        startActiveLoop()
      }
    },

    onMediaChanged(playing: boolean): void {
      lastActiveAt = clock()
      if (!foreground) return
      if (playing) {
        if (idleTimer !== null) {
          clearTimeout(idleTimer)
          idleTimer = null
        }
        if (pausedIdle || !sessionOpen) {
          startActiveLoop()
        }
      } else {
        // 视频暂停或播放结束：从当前秒开始重新启动 5 分钟无操作离线倒计时
        scheduleIdleCheck()
      }
    },

    onTokenChanged(previousToken: string | null, nextToken: string | null): void {
      const prevKey = decodeJwtIdentityKey(previousToken) ?? lastTokenKey
      const nextKey = decodeJwtIdentityKey(nextToken)
      if (!nextToken) {
        closeCurrentSession(previousToken, 'LOGOUT')
        lastTokenKey = null
        return
      }
      if (prevKey && nextKey && prevKey !== nextKey) {
        const sameUser = decodeJwtSubject(previousToken) === decodeJwtSubject(nextToken)
        closeCurrentSession(previousToken, sameUser ? 'IDENTITY_SWITCH' : 'LOGOUT')
        lastTokenKey = nextKey
        if (foreground) {
          lastActiveAt = clock()
          startActiveLoop()
        }
        return
      }
      lastTokenKey = nextKey
      if (foreground && !sessionOpen) {
        lastActiveAt = clock()
        startActiveLoop()
      }
    },

    onLogout(capturedToken: string | null): void {
      pausedIdle = false
      closeCurrentSession(capturedToken ?? deps.getToken(), 'LOGOUT')
      lastTokenKey = null
    },

    dispose(): void {
      clearTimers()
      sessionOpen = false
    },

    isSessionOpen: () => sessionOpen,
    isPausedIdle: () => pausedIdle,
  }
}
