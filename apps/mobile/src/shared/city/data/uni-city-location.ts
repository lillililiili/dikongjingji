import { mapPlaceProvider } from '@/features/place/data/map-place-provider-client'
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

export function locateCurrentCityName(timeoutMs = CITY_LOCATION_TIMEOUT_MS): Promise<string> {
  const platform = currentUniPlatform()
  if (platform !== 'app' && platform !== 'web') {
    return Promise.reject(new Error('CITY_LOCATION_UNSUPPORTED'))
  }

  return new Promise((resolve, reject) => {
    let settled = false
    const settle = (callback: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timeoutId)
      callback()
    }
    const fail = (code: string) => settle(() => reject(new Error(code)))
    const timeoutId = setTimeout(() => fail('CITY_LOCATION_TIMEOUT'), timeoutMs)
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
