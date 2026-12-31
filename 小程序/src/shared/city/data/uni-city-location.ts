import { mapPlaceProvider } from '@/features/place/data/map-place-provider-client'
import { requestMpLocation } from '@/shared/platform/location'
import { mpPrivacyPromptState } from '@/shared/platform/privacy'
import { resolveLocatedCityName } from '../state/current-city'

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function currentUniPlatform(): string {
  const appBaseInfo: unknown = typeof uni === 'undefined' ? undefined : uni.getAppBaseInfo?.()
  if (!appBaseInfo || typeof appBaseInfo !== 'object') return ''
  return stringValue((appBaseInfo as { uniPlatform?: unknown }).uniPlatform)
}

const CITY_LOCATION_TIMEOUT_MS = 10_000
const PRIVACY_PROMPT_MAX_WAIT_MS = 60_000

export function locateCurrentCityName(timeoutMs = CITY_LOCATION_TIMEOUT_MS): Promise<string> {
  const platform = currentUniPlatform()
  if (platform !== 'app' && platform !== 'web' && platform !== 'mp-weixin') {
    return Promise.reject(new Error('CITY_LOCATION_UNSUPPORTED'))
  }

  return new Promise((resolve, reject) => {
    let settled = false
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    const startedAt = Date.now()
    const settle = (callback: () => void): void => {
      if (settled) return
      settled = true
      if (timeoutId !== undefined) clearTimeout(timeoutId)
      callback()
    }
    const fail = (code: string) => settle(() => reject(new Error(code)))
    const scheduleTimeout = (delayMs: number): void => {
      if (settled) return
      timeoutId = setTimeout(() => {
        if (settled) return
        if (mpPrivacyPromptState.visible && Date.now() - startedAt < PRIVACY_PROMPT_MAX_WAIT_MS) {
          scheduleTimeout(delayMs)
          return
        }
        fail('CITY_LOCATION_TIMEOUT')
      }, delayMs)
    }
    scheduleTimeout(timeoutMs)
    const finish = (address: unknown) => settle(() => {
      try {
        resolve(resolveLocatedCityName(address))
      } catch {
        reject(new Error('CITY_NAME_UNAVAILABLE'))
      }
    })

    try {
      if (platform === 'app') {
        uni.getLocation({
          type: 'gcj02',
          geocode: true,
          isHighAccuracy: true,
          highAccuracyExpireTime: 5000,
          success: (result) => { if (!settled) finish(result?.address) },
          fail: () => fail('LOCATION_UNAVAILABLE'),
        })
        return
      }

      if (platform === 'mp-weixin') {
        void requestMpLocation({ preferFuzzy: true, timeoutMs }).then((result) => {
          if (settled) return
          if (!result.ok) {
            if (result.reason === 'permission_denied') fail('CITY_LOCATION_PERMISSION_DENIED')
            else if (result.reason === 'timeout') fail('CITY_LOCATION_TIMEOUT')
            else fail('LOCATION_UNAVAILABLE')
            return
          }
          void mapPlaceProvider.reverse(result.point)
            .then(finish, () => fail('CITY_NAME_UNAVAILABLE'))
        })
        return
      }

      const geolocation = typeof navigator === 'undefined' ? undefined : navigator.geolocation
      if (!geolocation) {
        fail('CITY_LOCATION_UNSUPPORTED')
        return
      }
      // The browser supplies WGS84 coordinates. Only the server converts for Amap.
      geolocation.getCurrentPosition((position) => {
        if (settled) return
        const { longitude, latitude } = position.coords
        if (!Number.isFinite(longitude) || Math.abs(longitude) > 180
          || !Number.isFinite(latitude) || Math.abs(latitude) > 90) {
          fail('LOCATION_UNAVAILABLE')
          return
        }
        void mapPlaceProvider.reverse({ longitude, latitude })
          .then(finish, () => fail('CITY_NAME_UNAVAILABLE'))
      }, (error) => {
        if (error.code === 1) fail('CITY_LOCATION_PERMISSION_DENIED')
        else if (error.code === 3) fail('CITY_LOCATION_TIMEOUT')
        else fail('LOCATION_UNAVAILABLE')
      }, { timeout: timeoutMs, maximumAge: 0 })
    } catch {
      fail('LOCATION_UNAVAILABLE')
    }
  })
}
