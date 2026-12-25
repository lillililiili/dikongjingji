import { watch } from 'vue'

import type { SessionStore } from '@/core/auth/session'
import type { TokenStore } from '@/core/auth/token-store'
import type { ApiClient } from '@/core/http/api-client'

export const ADMIN_HEARTBEAT_INTERVAL_MS = 30_000
export const ADMIN_IDLE_TIMEOUT_MS = 300_000

export type AdminLeaveReason = 'FOREGROUND_LEAVE' | 'IDLE_TIMEOUT' | 'LOGOUT'

export interface AdminPresenceHeartbeatPayload {
  clientInstanceId: string
  terminal: 'ADMIN_WEB'
  idleSeconds: number
  mediaPlaying: boolean
  previousLeaveAt: null
}

export interface AdminPresenceLeavePayload {
  clientInstanceId: string
  terminal: 'ADMIN_WEB'
  reason: AdminLeaveReason
}

export interface AdminPresenceControllerDeps {
  clientInstanceId: string
  isEligible: () => boolean
  getAccessToken: () => string | null
  sendHeartbeat: (payload: AdminPresenceHeartbeatPayload) => Promise<unknown>
  sendLeave: (token: string | null, payload: AdminPresenceLeavePayload) => void
  now?: () => number
}

export function isTrackableAdminRoles(roles: readonly string[] | undefined): boolean {
  if (!roles || roles.length === 0) return false
  // 机构员工（含机构管理员）及平台内部人员（平台运营、平台客服）在 Web 端均纳入采集
  return (
    roles.includes('PROVIDER_OPERATOR')
    || roles.includes('PROVIDER_ADMIN')
    || roles.includes('PLATFORM_OPERATOR')
    || roles.includes('PLATFORM_SUPPORT')
  )
}

function randomInstanceId(): string {
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  return `adm-${uuid.replace(/[^A-Za-z0-9_-]/g, '')}`.slice(0, 64)
}

export function createAdminPresenceController(deps: AdminPresenceControllerDeps) {
  const clock = deps.now ?? (() => Date.now())
  let foreground = true
  let sessionOpen = false
  let pausedIdle = false
  let lastInteractionAt = clock()
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let idleTimer: ReturnType<typeof setTimeout> | null = null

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

  function scheduleIdle(): void {
    if (idleTimer !== null) {
      clearTimeout(idleTimer)
      idleTimer = null
    }
    if (!foreground || pausedIdle || !deps.isEligible()) return
    const remaining = Math.max(1, ADMIN_IDLE_TIMEOUT_MS - (clock() - lastInteractionAt))
    idleTimer = setTimeout(() => {
      idleTimer = null
      if (!foreground || pausedIdle || !deps.isEligible()) return
      if (clock() - lastInteractionAt >= ADMIN_IDLE_TIMEOUT_MS) {
        pausedIdle = true
        clearTimers()
        if (sessionOpen) {
          sessionOpen = false
          deps.sendLeave(deps.getAccessToken(), {
            clientInstanceId: deps.clientInstanceId,
            terminal: 'ADMIN_WEB',
            reason: 'IDLE_TIMEOUT',
          })
        }
      } else {
        scheduleIdle()
      }
    }, remaining)
  }

  function sendHeartbeatNow(): void {
    if (!foreground || pausedIdle || !deps.isEligible()) return
    const idleMs = Math.max(0, clock() - lastInteractionAt)
    if (idleMs >= ADMIN_IDLE_TIMEOUT_MS) {
      pausedIdle = true
      clearTimers()
      if (sessionOpen) {
        sessionOpen = false
        deps.sendLeave(deps.getAccessToken(), {
          clientInstanceId: deps.clientInstanceId,
          terminal: 'ADMIN_WEB',
          reason: 'IDLE_TIMEOUT',
        })
      }
      return
    }
    sessionOpen = true
    void deps
      .sendHeartbeat({
        clientInstanceId: deps.clientInstanceId,
        terminal: 'ADMIN_WEB',
        idleSeconds: Math.min(300, Math.floor(idleMs / 1000)),
        mediaPlaying: false,
        previousLeaveAt: null,
      })
      .catch(() => undefined)
  }

  function startLoop(): void {
    clearTimers()
    if (!foreground || !deps.isEligible()) return
    pausedIdle = false
    sendHeartbeatNow()
    heartbeatTimer = setInterval(() => {
      sendHeartbeatNow()
    }, ADMIN_HEARTBEAT_INTERVAL_MS)
    scheduleIdle()
  }

  function stopLoop(reason: AdminLeaveReason, capturedToken?: string | null): void {
    clearTimers()
    pausedIdle = false
    if (sessionOpen) {
      sessionOpen = false
      deps.sendLeave(capturedToken ?? deps.getAccessToken(), {
        clientInstanceId: deps.clientInstanceId,
        terminal: 'ADMIN_WEB',
        reason,
      })
    }
  }

  return {
    syncEligibility(): void {
      if (deps.isEligible() && foreground) {
        if (!sessionOpen && !pausedIdle) {
          lastInteractionAt = clock()
          startLoop()
        }
      } else if (!deps.isEligible() && sessionOpen) {
        stopLoop('LOGOUT')
      }
    },

    setForeground(visible: boolean): void {
      if (foreground === visible) return
      foreground = visible
      if (visible) {
        lastInteractionAt = clock()
        pausedIdle = false
        if (deps.isEligible()) {
          startLoop()
        }
      } else {
        stopLoop('FOREGROUND_LEAVE')
      }
    },

    recordInteraction(): void {
      lastInteractionAt = clock()
      if (!foreground || !deps.isEligible()) return
      if (pausedIdle || !sessionOpen) {
        startLoop()
      } else {
        scheduleIdle()
      }
    },

    onLogout(capturedToken: string | null): void {
      stopLoop('LOGOUT', capturedToken)
    },

    dispose(): void {
      clearTimers()
      sessionOpen = false
    },

    isSessionOpen: () => sessionOpen,
    isPausedIdle: () => pausedIdle,
  }
}

export function startAdminPresenceTracker(
  session: SessionStore,
  tokens: TokenStore,
  http: ApiClient,
): () => void {
  const clientInstanceId = randomInstanceId()
  const controller = createAdminPresenceController({
    clientInstanceId,
    isEligible: () => session.signedIn && isTrackableAdminRoles(session.account?.roles),
    getAccessToken: () => tokens.get(),
    sendHeartbeat: (payload) => http.post('/api/v1/presence/heartbeat', payload),
    sendLeave: (token, payload) => {
      if (!token || typeof fetch !== 'function') return
      void fetch('/api/v1/presence/leave', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => undefined)
    },
  })

  if (typeof document !== 'undefined') {
    controller.setForeground(document.visibilityState !== 'hidden')
  }

  const stopWatch = watch(
    () => [session.signedIn, session.account?.roles] as const,
    () => controller.syncEligibility(),
    { immediate: true },
  )

  const unsubscribeLogout = session.onBeforeLogout((capturedToken) => {
    controller.onLogout(capturedToken)
  })

  let lastTouch = 0
  const onInteract = () => {
    const now = Date.now()
    if (now - lastTouch < 1000) return
    lastTouch = now
    controller.recordInteraction()
  }
  const onVisibility = () => {
    if (typeof document === 'undefined') return
    controller.setForeground(document.visibilityState !== 'hidden')
  }
  const onPageHide = () => {
    controller.setForeground(false)
  }

  const domEvents = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'] as const
  if (typeof document !== 'undefined') {
    for (const evt of domEvents) {
      document.addEventListener(evt, onInteract, { capture: true, passive: true })
    }
    document.addEventListener('visibilitychange', onVisibility)
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide)
  }

  return () => {
    stopWatch()
    unsubscribeLogout()
    controller.dispose()
    if (typeof document !== 'undefined') {
      for (const evt of domEvents) {
        document.removeEventListener(evt, onInteract, { capture: true })
      }
      document.removeEventListener('visibilitychange', onVisibility)
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide)
    }
  }
}
