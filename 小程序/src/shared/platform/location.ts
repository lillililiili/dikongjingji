import { mpPrivacyPromptState } from './privacy'

export interface MpLocationPoint {
  latitude: number
  longitude: number
}

export type MpLocationFailReason =
  | 'permission_denied'
  | 'timeout'
  | 'position_unavailable'
  | 'unsupported'

export type MpLocationResult =
  | { ok: true; point: MpLocationPoint; source: 'fuzzy' | 'precise' }
  | { ok: false; reason: MpLocationFailReason }

export interface MpChosenLocation {
  name: string
  address: string
  latitude: number
  longitude: number
}

type LocationApiError = { errMsg?: unknown }
type LocationApiResult = { latitude?: unknown; longitude?: unknown }
type ChooseLocationResult = { name?: unknown; address?: unknown; latitude?: unknown; longitude?: unknown }

type WxLocationRuntime = {
  getFuzzyLocation?: (options: {
    type: 'wgs84' | 'gcj02'
    success: (res: LocationApiResult) => void
    fail: (err: LocationApiError) => void
  }) => void
}

type UniChooseLocationRuntime = {
  chooseLocation?: (options: {
    latitude?: number
    longitude?: number
    success: (res: ChooseLocationResult) => void
    fail: (err: LocationApiError) => void
  }) => void
}

const DEFAULT_LOCATION_TIMEOUT_MS = 10_000
const PRIVACY_PROMPT_MAX_WAIT_MS = 60_000

function toValidPoint(latitude: unknown, longitude: unknown): MpLocationPoint | null {
  if (
    typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90
    || typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180
  ) {
    return null
  }
  return { latitude, longitude }
}

function classifyLocationError(error: unknown): MpLocationFailReason {
  const errMsg = typeof (error as LocationApiError | null)?.errMsg === 'string'
    ? ((error as LocationApiError).errMsg as string)
    : ''
  if (/requiredPrivateInfos|not declared|no permission|not support/i.test(errMsg)) return 'position_unavailable'
  if (/auth deny|auth denied|user deny|authorize:fail|privacy/i.test(errMsg)) return 'permission_denied'
  if (/timeout/i.test(errMsg)) return 'timeout'
  return 'position_unavailable'
}

declare const wx: WxLocationRuntime | undefined

function getFuzzyLocationFn(): WxLocationRuntime['getFuzzyLocation'] {
  const localWx = typeof wx !== 'undefined' ? wx : undefined
  if (typeof localWx?.getFuzzyLocation === 'function') {
    return (options) => localWx.getFuzzyLocation!(options)
  }
  const wxRuntime = (globalThis as unknown as { wx?: WxLocationRuntime }).wx
  if (typeof wxRuntime?.getFuzzyLocation === 'function') {
    return wxRuntime.getFuzzyLocation.bind(wxRuntime)
  }
  const uniRuntime = typeof uni !== 'undefined' ? (uni as unknown as WxLocationRuntime) : undefined
  if (typeof uniRuntime?.getFuzzyLocation === 'function') {
    return uniRuntime.getFuzzyLocation.bind(uniRuntime)
  }
  return undefined
}

function getPreciseLocationFn(): ((options: {
  type: 'wgs84'
  success: (res: LocationApiResult) => void
  fail: (err: LocationApiError) => void
}) => void) | undefined {
  if (typeof uni === 'undefined' || typeof uni.getLocation !== 'function') return undefined
  return uni.getLocation.bind(uni)
}

/**
 * Requests a WGS84 location in WeChat Mini Program.
 * Defaults to the declared `wx.getFuzzyLocation` API (`allowPrecise: false`) so unapproved
 * `uni.getLocation` is never invoked at runtime or during review.
 * When `allowPrecise: true` is explicitly passed, `uni.getLocation` can be tried as primary
 * (`preferFuzzy: false`) or fallback (`preferFuzzy: true`).
 * A permission denial fails immediately without triggering a fallback prompt.
 */
export function requestMpLocation(
  options: { preferFuzzy?: boolean; allowPrecise?: boolean; timeoutMs?: number } = {},
): Promise<MpLocationResult> {
  const preferFuzzy = options.preferFuzzy ?? true
  const allowPrecise = options.allowPrecise ?? false
  const timeoutMs = options.timeoutMs ?? DEFAULT_LOCATION_TIMEOUT_MS
  const fuzzyFn = getFuzzyLocationFn()
  const preciseFn = allowPrecise ? getPreciseLocationFn() : undefined

  const strategies: Array<{
    source: 'fuzzy' | 'precise'
    invoke: (
      onSuccess: (res: LocationApiResult) => void,
      onFail: (err: LocationApiError) => void,
    ) => void
  }> = []

  if (preferFuzzy) {
    if (fuzzyFn) {
      strategies.push({
        source: 'fuzzy',
        invoke: (success, fail) => fuzzyFn({ type: 'wgs84', success, fail }),
      })
    }
    if (preciseFn) {
      strategies.push({
        source: 'precise',
        invoke: (success, fail) => preciseFn({ type: 'wgs84', success, fail }),
      })
    }
  } else {
    if (preciseFn) {
      strategies.push({
        source: 'precise',
        invoke: (success, fail) => preciseFn({ type: 'wgs84', success, fail }),
      })
    }
    if (fuzzyFn) {
      strategies.push({
        source: 'fuzzy',
        invoke: (success, fail) => fuzzyFn({ type: 'wgs84', success, fail }),
      })
    }
  }

  if (strategies.length === 0) {
    return Promise.resolve({ ok: false, reason: 'unsupported' })
  }

  return new Promise((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const startedAt = Date.now()
    const finish = (result: MpLocationResult): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resolve(result)
    }

    const scheduleTimeout = (delayMs: number): void => {
      if (settled) return
      timer = setTimeout(() => {
        if (settled) return
        if (mpPrivacyPromptState.visible && Date.now() - startedAt < PRIVACY_PROMPT_MAX_WAIT_MS) {
          scheduleTimeout(delayMs)
          return
        }
        finish({ ok: false, reason: 'timeout' })
      }, delayMs)
    }
    scheduleTimeout(timeoutMs)

    const tryAt = (index: number, lastReason: MpLocationFailReason): void => {
      if (settled) return
      const strategy = strategies[index]
      if (!strategy) {
        finish({ ok: false, reason: lastReason })
        return
      }
      try {
        strategy.invoke(
          (res) => {
            if (settled) return
            const point = toValidPoint(res?.latitude, res?.longitude)
            if (point) {
              finish({ ok: true, point, source: strategy.source })
              return
            }
            tryAt(index + 1, 'position_unavailable')
          },
          (err) => {
            if (settled) return
            if (typeof console !== 'undefined') {
              console.warn('[location] mp location failed', strategy.source, err)
            }
            const reason = classifyLocationError(err)
            if (reason === 'permission_denied') {
              finish({ ok: false, reason })
              return
            }
            tryAt(index + 1, reason)
          },
        )
      } catch (error) {
        if (typeof console !== 'undefined') {
          console.warn('[location] mp location threw', strategy.source, error)
        }
        tryAt(index + 1, 'position_unavailable')
      }
    }

    tryAt(0, 'position_unavailable')
  })
}

/**
 * Opens WeChat's native map location picker (`uni.chooseLocation`).
 * Returns `null` when the user cancels; throws `LOCATION_PERMISSION_DENIED` on auth denial.
 */
export function chooseMpLocation(
  options: { latitude?: number; longitude?: number } = {},
): Promise<MpChosenLocation | null> {
  const runtime = typeof uni === 'undefined' ? undefined : (uni as unknown as UniChooseLocationRuntime)
  if (!runtime || typeof runtime.chooseLocation !== 'function') {
    return Promise.reject(new Error('LOCATION_UNAVAILABLE'))
  }

  return new Promise((resolve, reject) => {
    const params: {
      latitude?: number
      longitude?: number
      success: (res: ChooseLocationResult) => void
      fail: (err: LocationApiError) => void
    } = {
      success: (res) => {
        const point = toValidPoint(res?.latitude, res?.longitude)
        if (!point) {
          reject(new Error('LOCATION_UNAVAILABLE'))
          return
        }
        resolve({
          name: typeof res?.name === 'string' ? res.name.trim() : '',
          address: typeof res?.address === 'string' ? res.address.trim() : '',
          latitude: point.latitude,
          longitude: point.longitude,
        })
      },
      fail: (err) => {
        const errMsg = typeof err?.errMsg === 'string' ? err.errMsg : ''
        if (/cancel/i.test(errMsg)) {
          resolve(null)
          return
        }
        if (/auth deny|authorize|privacy|permission/i.test(errMsg)) {
          reject(new Error('LOCATION_PERMISSION_DENIED'))
          return
        }
        reject(new Error('LOCATION_UNAVAILABLE'))
      },
    }
    if (typeof options.latitude === 'number' && Number.isFinite(options.latitude)) {
      params.latitude = options.latitude
    }
    if (typeof options.longitude === 'number' && Number.isFinite(options.longitude)) {
      params.longitude = options.longitude
    }
    try {
      runtime.chooseLocation!(params)
    } catch {
      reject(new Error('LOCATION_UNAVAILABLE'))
    }
  })
}
