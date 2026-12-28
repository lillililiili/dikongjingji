import { requestMpLocation } from '@/shared/platform/location'
import type { LocationAttemptResult, LocationFailReason, MapPoint } from '../domain/map-place'

const APP_LOCATE_TIMEOUT_MS = 6000
const WEB_HIGH_ACCURACY_TIMEOUT_MS = 4500
const WEB_FALLBACK_TIMEOUT_MS = 3500

function currentUniPlatform(): string {
  try {
    const info = typeof uni === 'undefined' ? undefined : (uni.getAppBaseInfo?.() as { uniPlatform?: unknown } | undefined)
    return typeof info?.uniPlatform === 'string' ? info.uniPlatform.trim() : ''
  } catch {
    return ''
  }
}

export function isNativeAppRuntime(): boolean {
  return currentUniPlatform() === 'app'
}

function toValidPoint(latitude: unknown, longitude: unknown): MapPoint | null {
  return typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180
    ? { latitude, longitude }
    : null
}

function classifyAppLocateFailure(error: unknown): LocationFailReason {
  try {
    const read = (uni as unknown as { getAppAuthorizeSetting?: () => Record<string, string> }).getAppAuthorizeSetting
    if (read?.()?.locationAuthorized === 'denied') return 'permission_denied'
  } catch {
    // Fall back to error message inspection below.
  }
  const message = typeof (error as { errMsg?: unknown } | null)?.errMsg === 'string'
    ? ((error as { errMsg: string }).errMsg).toLowerCase()
    : ''
  if (message.includes('auth') || message.includes('deny') || message.includes('denied') || message.includes('permission')) {
    return 'permission_denied'
  }
  if (message.includes('timeout')) return 'timeout'
  return 'position_unavailable'
}

function locateInNativeApp(): Promise<LocationAttemptResult> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (result: LocationAttemptResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    const timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), APP_LOCATE_TIMEOUT_MS)
    try {
      uni.getLocation({
        type: 'wgs84',
        isHighAccuracy: true,
        highAccuracyExpireTime: 4000,
        success: (result) => {
          const point = toValidPoint(result?.latitude, result?.longitude)
          finish(point ? { ok: true, point } : { ok: false, reason: 'position_unavailable' })
        },
        fail: (err) => finish({ ok: false, reason: classifyAppLocateFailure(err) }),
      })
    } catch {
      finish({ ok: false, reason: 'position_unavailable' })
    }
  })
}

function requestBrowserPosition(
  geolocation: Geolocation,
  options: PositionOptions,
): Promise<{ point: MapPoint } | { code: number }> {
  return new Promise((resolve) => {
    let settled = false
    const done = (value: { point: MapPoint } | { code: number }): void => {
      if (settled) return
      settled = true
      clearTimeout(guard)
      resolve(value)
    }
    const guardMs = (options.timeout ?? WEB_HIGH_ACCURACY_TIMEOUT_MS) + 500
    const guard = setTimeout(() => done({ code: 3 }), guardMs)
    try {
      geolocation.getCurrentPosition(
        (position) => {
          const point = toValidPoint(position?.coords?.latitude, position?.coords?.longitude)
          done(point ? { point } : { code: 2 })
        },
        (error) => done({ code: typeof error?.code === 'number' ? error.code : 2 }),
        options,
      )
    } catch {
      done({ code: 2 })
    }
  })
}

async function locateInBrowser(): Promise<LocationAttemptResult> {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return { ok: false, reason: 'insecure_context' }
  }
  const geolocation = typeof navigator === 'undefined' ? undefined : navigator.geolocation
  if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') {
    return { ok: false, reason: 'unsupported' }
  }

  // 先尝试高精度定位；桌面端无 GPS 模块时若返回不可用或超时，自动降级为网络/基站定位重试一次。
  const first = await requestBrowserPosition(geolocation, {
    enableHighAccuracy: true,
    timeout: WEB_HIGH_ACCURACY_TIMEOUT_MS,
    maximumAge: 30_000,
  })
  if ('point' in first) return { ok: true, point: first.point }
  if (first.code === 1) return { ok: false, reason: 'permission_denied' }

  const fallback = await requestBrowserPosition(geolocation, {
    enableHighAccuracy: false,
    timeout: WEB_FALLBACK_TIMEOUT_MS,
    maximumAge: 300_000,
  })
  if ('point' in fallback) return { ok: true, point: fallback.point }
  if (fallback.code === 1) return { ok: false, reason: 'permission_denied' }
  if (fallback.code === 3) return { ok: false, reason: 'timeout' }
  return { ok: false, reason: 'position_unavailable' }
}

export async function locateDeviceWithReason(): Promise<LocationAttemptResult> {
  const platform = currentUniPlatform()
  if (platform === 'app') return locateInNativeApp()
  if (platform === 'mp-weixin') {
    const result = await requestMpLocation({ preferFuzzy: false, timeoutMs: APP_LOCATE_TIMEOUT_MS })
    if (result.ok) return { ok: true, point: result.point }
    return { ok: false, reason: result.reason }
  }
  if (platform === 'web' || (platform === '' && typeof navigator !== 'undefined' && Boolean(navigator.geolocation))) {
    return locateInBrowser()
  }
  return { ok: false, reason: 'unsupported' }
}

export async function locateWithUni(): Promise<MapPoint | null> {
  const result = await locateDeviceWithReason()
  return result.ok ? result.point : null
}

/** 打开原生 App 或小程序的系统权限设置页；H5 等不支持的环境返回 false。 */
export function openNativeAuthorizeSettings(): boolean {
  const runtime = uni as unknown as {
    openAppAuthorizeSetting?: (options: object) => void
    openSetting?: (options: object) => void
  } | undefined
  if (typeof runtime?.openAppAuthorizeSetting === 'function') {
    try {
      runtime.openAppAuthorizeSetting({})
      return true
    } catch {
      return false
    }
  }
  if (typeof runtime?.openSetting === 'function') {
    try {
      runtime.openSetting({})
      return true
    } catch {
      return false
    }
  }
  return false
}

/** 监听浏览器定位权限状态变更为 granted（例如用户在地址栏锁形菜单里开启后无需刷新自动重定位）。 */
export function watchBrowserGeolocationGranted(onGranted: () => void): () => void {
  if (isNativeAppRuntime()) return () => undefined
  const permissions = typeof navigator === 'undefined' ? undefined : navigator.permissions
  if (!permissions || typeof permissions.query !== 'function') return () => undefined

  let disposed = false
  let statusRef: PermissionStatus | null = null
  const handleChange = (): void => {
    if (!disposed && statusRef?.state === 'granted') onGranted()
  }

  void permissions
    .query({ name: 'geolocation' })
    .then((status) => {
      if (disposed) return
      statusRef = status
      status.addEventListener?.('change', handleChange)
    })
    .catch(() => undefined)

  return () => {
    disposed = true
    statusRef?.removeEventListener?.('change', handleChange)
    statusRef = null
  }
}
