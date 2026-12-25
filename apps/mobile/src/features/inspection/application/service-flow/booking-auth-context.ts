import type { AccessTokenPort } from '../../data/service-flow/inspection-booking-api'
import {
  buildInspectionLoginUrl,
  normalizeInspectionReturnUrl,
} from '../../navigation/inspection-routes'

export interface BookingAuthContext extends AccessTokenPort {
  getPrincipalId(): string | null
}

const defaultContext: BookingAuthContext = {
  getAccessToken: readAccessToken,
  getPrincipalId: () => bookingTokenPrincipal(readAccessToken()),
}
let context: BookingAuthContext = defaultContext
let authenticationRecoveryInProgress = false
// Pages that hold unsaved input (the booking form, F15) stash it right before the login takes over.
const authenticationRecoveryListeners = new Set<() => void>()
const sessionChangeListeners = new Set<(previousToken: string | null, nextToken: string | null) => void>()
const signOutListeners = new Set<(capturedToken: string | null) => void>()

export function onBookingSessionChanged(
  listener: (previousToken: string | null, nextToken: string | null) => void,
): () => void {
  sessionChangeListeners.add(listener)
  return () => sessionChangeListeners.delete(listener)
}

export function onBookingSignOut(listener: (capturedToken: string | null) => void): () => void {
  signOutListeners.add(listener)
  return () => signOutListeners.delete(listener)
}

export function notifyBookingSigningOut(capturedToken: string | null): void {
  signOutListeners.forEach((listener) => {
    try {
      listener(capturedToken)
    } catch {
      // Best-effort telemetry cleanup must not block sign-out.
    }
  })
}

declare const __PILOT_CLIENT__: boolean
const isPilotClient = () => typeof __PILOT_CLIENT__ !== 'undefined' && __PILOT_CLIENT__
// Two web clients may share an origin. Keep their sign-ins independent in that case too.
const storagePrefix = isPilotClient() ? 'pilot.' : 'inspection.'
const ACCESS_TOKEN_KEY = storagePrefix + 'accessToken'
const ACCESS_TOKEN_EXPIRES_AT_KEY = storagePrefix + 'accessTokenExpiresAt'
const REFRESH_TOKEN_KEY = storagePrefix + 'refreshToken'
const REFRESH_OWNER_KEY = storagePrefix + 'refreshTokenOwner'

export interface BookingAuthSession {
  accessToken: string
  expiresInSeconds: number
  /** Renews the login when the access token runs out (POST /api/v1/auth/refresh). */
  refreshToken?: string
}

// Where the refresh token is kept. The App keeps it where it keeps the access token (uni storage, the
// App's own sandbox). On H5 it never goes to localStorage: only to this tab's sessionStorage, or to
// memory where that is not available, so closing the tab ends the login once the access token runs out.
interface RefreshTokenStore {
  read(): string | null
  write(token: string, owner: string | null): void
  owner(): string | null
  remove(): void
}

let memoryRefreshToken: string | null = null
let memoryRefreshOwner: string | null = null

const sessionRefreshTokenStore: RefreshTokenStore = {
  read() {
    const stored = browserSessionStorage()?.getItem(REFRESH_TOKEN_KEY)
    return stored?.trim() ? stored.trim() : memoryRefreshToken
  },
  owner: () => browserSessionStorage()?.getItem(REFRESH_OWNER_KEY) ?? memoryRefreshOwner,
  write(token, owner) {
    memoryRefreshToken = token
    memoryRefreshOwner = owner
    try {
      browserSessionStorage()?.setItem(REFRESH_TOKEN_KEY, token)
      if (owner) browserSessionStorage()?.setItem(REFRESH_OWNER_KEY, owner)
      else browserSessionStorage()?.removeItem(REFRESH_OWNER_KEY)
    } catch {
      // Private mode or storage blocked: memory only.
    }
  },
  remove() {
    memoryRefreshToken = null
    memoryRefreshOwner = null
    try {
      browserSessionStorage()?.removeItem(REFRESH_TOKEN_KEY)
      browserSessionStorage()?.removeItem(REFRESH_OWNER_KEY)
    } catch {
      // Nothing stored.
    }
  },
}

const uniRefreshTokenStore: RefreshTokenStore = {
  owner: () => null,
  read: () => readStorage(REFRESH_TOKEN_KEY),
  write: (token) => uni.setStorageSync(REFRESH_TOKEN_KEY, token),
  remove: () => uni.removeStorageSync?.(REFRESH_TOKEN_KEY),
}

function refreshTokenStore(): RefreshTokenStore {
  // #ifdef H5
  return sessionRefreshTokenStore
  // #endif
  return uniRefreshTokenStore
}

function browserSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/** The refresh token of the current login, or null when there is none to renew it with. */
export function readBookingRefreshToken(): string | null {
  return hasForeignTabRefreshToken() ? null : refreshTokenStore().read()
}

/** H5 shares its access token across tabs, while each tab owns its own refresh token. */
export function hasForeignTabRefreshToken(): boolean {
  const owner = refreshTokenStore().owner()
  if (!owner) return false
  const token = readStorage(ACCESS_TOKEN_KEY)
  // Existing tab storage held only the subject. New pilot logins also bind the refresh token to its device session.
  return owner.includes(':') ? owner !== refreshOwner(token) : owner !== bookingTokenPrincipal(token)
}

function refreshOwner(token: string | null): string | null {
  const subject = bookingTokenPrincipal(token)
  if (!isPilotClient() || !subject) return subject
  return subject + ':' + (bookingTokenId(token, 'sid') ?? 'legacy')
}

export function configureBookingAuthContext(next: BookingAuthContext): void {
  context = next
}

export function getBookingAuthContext(): BookingAuthContext {
  return context
}

/**
 * Non-mutating read used by background presence telemetry: returns the active access token only while
 * it is unexpired, never triggering or racing with business-request refresh token rotation.
 */
export function readUnexpiredBookingAccessToken(): string | null {
  if (context !== defaultContext) return context.getAccessToken()
  const token = readStorage(ACCESS_TOKEN_KEY)
  if (!token) return null
  const expiresAt = Number(uni.getStorageSync?.(ACCESS_TOKEN_EXPIRES_AT_KEY))
  if (Number.isFinite(expiresAt) && expiresAt > 0 && Date.now() >= expiresAt) {
    return null
  }
  return token
}

export function saveBookingAuthSession(session: BookingAuthSession): void {
  const token = session.accessToken.trim()
  if (!token || !Number.isFinite(session.expiresInSeconds) || session.expiresInSeconds <= 0) {
    throw new Error('登录响应无效')
  }
  const previousToken = readAccessToken()
  uni.setStorageSync(ACCESS_TOKEN_KEY, token)
  uni.setStorageSync(
    ACCESS_TOKEN_EXPIRES_AT_KEY,
    Date.now() + session.expiresInSeconds * 1000,
  )
  const refreshToken = session.refreshToken?.trim()
  if (refreshToken) refreshTokenStore().write(refreshToken, refreshOwner(token))
  else refreshTokenStore().remove()
  sessionChangeListeners.forEach((listener) => {
    try {
      listener(previousToken, token)
    } catch {
      // Non-blocking session observer.
    }
  })
}

/**
 * A new access token for the same login (S5-7 switching identity): the refresh token of the login
 * stays, so the next renewal keeps working.
 */
export function replaceBookingAccessToken(session: Pick<BookingAuthSession, 'accessToken' | 'expiresInSeconds'>): void {
  const token = session.accessToken.trim()
  if (!token || !Number.isFinite(session.expiresInSeconds) || session.expiresInSeconds <= 0) {
    throw new Error('登录响应无效')
  }
  const previousToken = readAccessToken()
  uni.setStorageSync(ACCESS_TOKEN_KEY, token)
  uni.setStorageSync(ACCESS_TOKEN_EXPIRES_AT_KEY, Date.now() + session.expiresInSeconds * 1000)
  sessionChangeListeners.forEach((listener) => {
    try {
      listener(previousToken, token)
    } catch {
      // Non-blocking session observer.
    }
  })
}

export function clearBookingAuthSession(): void {
  const previousToken = readStorage(ACCESS_TOKEN_KEY)
  uni.removeStorageSync?.(ACCESS_TOKEN_KEY)
  uni.removeStorageSync?.(ACCESS_TOKEN_EXPIRES_AT_KEY)
  uni.removeStorageSync?.(storagePrefix + 'principalId')
  refreshTokenStore().remove()
  if (previousToken) {
    sessionChangeListeners.forEach((listener) => {
      try {
        listener(previousToken, null)
      } catch {
        // Non-blocking session observer.
      }
    })
  }
}

/** Runs once when a 401 sends the current page to the login; returns the function that unsubscribes. */
export function onBookingAuthenticationRecovery(listener: () => void): () => void {
  authenticationRecoveryListeners.add(listener)
  return () => authenticationRecoveryListeners.delete(listener)
}

export function beginBookingAuthenticationRecovery(): void {
  if (authenticationRecoveryInProgress) return
  clearBookingAuthSession()
  const returnUrl = currentInspectionReturnUrl()
  if (returnUrl === '/pages/home/index') return
  authenticationRecoveryInProgress = true
  authenticationRecoveryListeners.forEach((listener) => {
    try {
      listener()
    } catch {
      // A page that cannot stash its input still gets its login.
    }
  })
  uni.redirectTo({
    url: buildInspectionLoginUrl(returnUrl),
    fail: () => {
      authenticationRecoveryInProgress = false
      uni.reLaunch({ url: '/pages/home/index' })
    },
  })
}

export function completeBookingAuthenticationRecovery(): void {
  authenticationRecoveryInProgress = false
}

function readStorage(key: string): string | null {
  const value = uni.getStorageSync?.(key)
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

// Used to scope client work to the initiating account. API authorization stays on the server.
function bookingTokenId(token: string | null, claim: 'sub' | 'sid'): string | null {
  const parts = token?.split('.')
  if (!parts || parts.length !== 3 || !parts[1]) return null
  try {
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')
    const json = typeof atob === 'function'
      ? atob(padded)
      : String.fromCharCode(...new Uint8Array(uni.base64ToArrayBuffer(padded)))
    const id = JSON.parse(json)[claim]
    return typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : null
  } catch {
    return null
  }
}

export function bookingTokenPrincipal(token: string | null): string | null {
  return bookingTokenId(token, 'sub')
}

export function sameBookingAccountToken(first: string | null, second: string | null): boolean {
  if (!first || !second) return false
  if (first === second) return true
  const principal = bookingTokenPrincipal(first)
  return principal !== null && principal === bookingTokenPrincipal(second)
}

/** A legacy family's renewals keep omitting sid. Current logins have a distinct sid for each device session. */
export function sameBookingSessionToken(first: string | null, second: string | null): boolean {
  if (!sameBookingAccountToken(first, second)) return false
  return first === second || bookingTokenId(first, 'sid') === bookingTokenId(second, 'sid')
}

export function sameBookingRequestOwner(first: string | null, second: string | null): boolean {
  return isPilotClient() ? sameBookingSessionToken(first, second) : sameBookingAccountToken(first, second)
}

function readAccessToken(): string | null {
  const token = readStorage(ACCESS_TOKEN_KEY)
  if (!token) return null

  const expiresAt = Number(uni.getStorageSync?.(ACCESS_TOKEN_EXPIRES_AT_KEY))
  if (Number.isFinite(expiresAt) && expiresAt > 0 && Date.now() >= expiresAt) {
    // A login that can be renewed is still a login: the request goes out with the old token, gets a
    // 401 and the HTTP client renews it once (uni-booking-http-client). Without a refresh token the
    // login is over.
    if (hasForeignTabRefreshToken() || readBookingRefreshToken()) return token
    clearBookingAuthSession()
    return null
  }
  return token
}

function currentInspectionReturnUrl(): string {
  const pages = getCurrentPages() as Array<{
    route?: string
    options?: Record<string, unknown>
    $page?: { options?: Record<string, unknown> }
  }>
  const page = pages[pages.length - 1]
  if (!page?.route) return '/pages/home/index'

  const pageOptions = page.options ?? page.$page?.options ?? {}
  const parameters = Object.entries(pageOptions).flatMap(([key, value]) => {
    if (typeof value !== 'string' || !value.trim()) return []
    return [`${encodeURIComponent(key)}=${encodeURIComponent(value.trim())}`]
  })
  const route = `/${page.route}${parameters.length ? `?${parameters.join('&')}` : ''}`
  return normalizeInspectionReturnUrl(route)
}
