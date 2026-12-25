import { createBookingUuid } from '../../features/inspection/application/service-flow/booking-crypto'
import {
  onBookingSessionChanged,
  onBookingSignOut,
  readUnexpiredBookingAccessToken,
} from '../../features/inspection/application/service-flow/booking-auth-context'
import {
  publicRequest,
  resolveInspectionApiRequestUrl,
} from '../../features/inspection/data/service-flow/uni-booking-http-client'

import {
  createPresenceEngine,
  type PresenceEngine,
  type PresenceHeartbeatPayload,
  type PresenceLeavePayload,
} from './presence-engine'
import {
  clearAllPresenceMediaPlayers,
  isPresenceMediaPlaying,
  setPresenceMediaPlaying,
  subscribePresenceMediaChange,
  type MobilePresenceTerminal,
} from './presence-media-state'

let engine: PresenceEngine | null = null
let initialized = false
let lastInteractionRecordMs = 0

function detectTerminal(clientKind: 'customer' | 'pilot'): MobilePresenceTerminal {
  // #ifdef H5
  return clientKind === 'pilot' ? 'PILOT_H5' : 'CUSTOMER_H5'
  // #endif
  try {
    const info = uni.getSystemInfoSync()
    const isIos = String(info?.platform ?? '').toLowerCase() === 'ios'
    if (clientKind === 'pilot') {
      return isIos ? 'PILOT_IOS' : 'PILOT_ANDROID'
    }
    return isIos ? 'CUSTOMER_IOS' : 'CUSTOMER_ANDROID'
  } catch {
    return clientKind === 'pilot' ? 'PILOT_ANDROID' : 'CUSTOMER_ANDROID'
  }
}

function createInstanceId(prefix: string): string {
  const raw = createBookingUuid().replace(/[^A-Za-z0-9_-]/g, '')
  return `${prefix}-${raw}`.slice(0, 64)
}

function sendKeepaliveLeaveOnH5(token: string, payload: PresenceLeavePayload): boolean {
  if (typeof fetch !== 'function') return false
  void resolveInspectionApiRequestUrl('/api/v1/presence/leave')
    .then((fullUrl) =>
      fetch(fullUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        keepalive: true,
      }),
    )
    .catch(() => undefined)
  return true
}

function recordThrottledInteraction(): void {
  const now = Date.now()
  if (now - lastInteractionRecordMs < 1000) return
  lastInteractionRecordMs = now
  engine?.recordInteraction()
}

function installGlobalInteractionListeners(): void {
  // Web / H5 及 App-Plus WebView 触摸与按键事件监听
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const events = ['touchstart', 'pointerdown', 'keydown', 'wheel', 'scroll'] as const
    for (const evt of events) {
      document.addEventListener(evt, recordThrottledInteraction, { capture: true, passive: true })
    }
    document.addEventListener('visibilitychange', () => {
      if (!engine) return
      if (document.visibilityState === 'hidden') {
        clearAllPresenceMediaPlayers()
        engine.setForeground(false)
      } else if (document.visibilityState === 'visible') {
        engine.setForeground(true)
      }
    })
    // H5 全局捕获原生 <video> 播放状态兜底
    document.addEventListener('play', (e) => {
      if (e.target instanceof HTMLMediaElement) {
        setPresenceMediaPlaying('dom-media', true)
      }
    }, true)
    document.addEventListener('timeupdate', (e) => {
      if (e.target instanceof HTMLMediaElement && !e.target.paused && !e.target.ended) {
        setPresenceMediaPlaying('dom-media', true)
      }
    }, true)
    document.addEventListener('pause', (e) => {
      if (e.target instanceof HTMLMediaElement) {
        setPresenceMediaPlaying('dom-media', false)
      }
    }, true)
    document.addEventListener('ended', (e) => {
      if (e.target instanceof HTMLMediaElement) {
        setPresenceMediaPlaying('dom-media', false)
      }
    }, true)
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => {
      clearAllPresenceMediaPlayers()
      engine?.setForeground(false)
    })
  }

  // App-Plus 跨页面路由跳转同样视为有效用户交互
  if (typeof uni !== 'undefined' && typeof uni.addInterceptor === 'function') {
    for (const nav of ['navigateTo', 'redirectTo', 'switchTab', 'navigateBack']) {
      try {
        uni.addInterceptor(nav, {
          invoke() {
            recordThrottledInteraction()
          },
        })
      } catch {
        // 测试或受限运行时忽略
      }
    }
  }
}

export function initMobilePresenceTracker(clientKind: 'customer' | 'pilot'): void {
  if (initialized) return
  initialized = true
  const terminal = detectTerminal(clientKind)
  const clientInstanceId = createInstanceId(clientKind === 'pilot' ? 'plt' : 'mob')

  engine = createPresenceEngine({
    clientInstanceId,
    terminal,
    getToken: () => readUnexpiredBookingAccessToken(),
    isMediaPlaying: isPresenceMediaPlaying,
    sendHeartbeat: (token: string, payload: PresenceHeartbeatPayload) =>
      publicRequest({
        url: '/api/v1/presence/heartbeat',
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        data: payload,
        authMode: 'captured',
      }),
    sendLeave: (token: string, payload: PresenceLeavePayload) => {
      // #ifdef H5
      if (sendKeepaliveLeaveOnH5(token, payload)) return
      // #endif
      return publicRequest({
        url: '/api/v1/presence/leave',
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        data: payload,
        authMode: 'captured',
      })
    },
  })

  subscribePresenceMediaChange((playing) => {
    engine?.onMediaChanged(playing)
  })
  onBookingSessionChanged((prev, next) => {
    engine?.onTokenChanged(prev, next)
  })
  onBookingSignOut((captured) => {
    clearAllPresenceMediaPlayers()
    engine?.onLogout(captured)
  })
  installGlobalInteractionListeners()
}

export function notifyMobilePresenceShow(): void {
  engine?.setForeground(true)
}

export function notifyMobilePresenceHide(): void {
  clearAllPresenceMediaPlayers()
  engine?.setForeground(false)
}

export function notifyMobilePresenceInteraction(): void {
  recordThrottledInteraction()
}

export function notifyMobilePresenceTokenChanged(previousToken: string | null, nextToken: string | null): void {
  engine?.onTokenChanged(previousToken, nextToken)
}

export function notifyMobilePresenceLogout(capturedToken: string | null): void {
  clearAllPresenceMediaPlayers()
  engine?.onLogout(capturedToken)
}
