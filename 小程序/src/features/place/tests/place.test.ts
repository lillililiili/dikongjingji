import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import pagesJson from '../../../pages.json?raw'
import bookingPageSource from '../../inspection/presentation/booking/pages/InspectionBookingPage.vue?raw'
import demandPageSource from '../../demand/presentation/publish/DemandPublishPage.vue?raw'
import placeFlagSource from '../application/place-preview.ts?raw'
import mapPickPageSource from '../presentation/MapPickPage.vue?raw'
import { createRegeoPrefill, REGEO_SETTLE_MS } from '../application/regeo-prefill'
import type { MapAddress } from '../domain/map-place'
import {
  distanceMetres,
  formatDistance,
  formatPoint,
  gcj02ToWgs84,
  movePoint,
  panMercatorPoint,
} from '../application/map-projection'
import { wgs84ToGcj02 } from '@/shared/map/map-coordinate'
import { locateDeviceWithReason, locateWithUni, watchBrowserGeolocationGranted } from '../data/device-location'
import { createMapPlaceProvider } from '../data/map-place-api'
import { buildMapPickUrl, parseMapPickTarget } from '../navigation/place-routes'
import { getAllPagePaths, getAllPages } from '@/shared/test-utils/pages-config'

function flagExpression(source: string, name: string): string {
  const match = new RegExp(`export const ${name} = (.+)`).exec(source)
  if (!match) throw new Error(`${name} is not declared`)
  return match[1].trim()
}

const DONGYING = { code: '370500', name: '东营市' }

describe('map projection (board MapPick sketch map)', () => {
  it('moves the pin west when the map is dragged right and north when dragged down', () => {
    const start = { latitude: 37.4347, longitude: 118.6749 }
    const moved = movePoint(start, 100, 100)
    expect(moved.longitude).toBeLessThan(start.longitude)
    expect(moved.latitude).toBeGreaterThan(start.latitude)
    // 100 px at 2 m a pixel is about 200 m each way.
    expect(distanceMetres(start, { latitude: moved.latitude, longitude: start.longitude })).toBeCloseTo(200, -1)
    expect(movePoint(start, 0, 0)).toEqual(start)
  })

  it('writes distances and points the way the board does', () => {
    expect(formatDistance(118)).toBe('120 米')
    expect(formatDistance(2440)).toBe('2.4 公里')
    expect(formatDistance(24_300)).toBe('24 公里')
    expect(formatPoint({ latitude: 37.4347, longitude: 118.6749 })).toBe('37.43470, 118.67490')
  })
})

describe('platform map places API', () => {
  it('passes the current city, search and coordinates and uses the returned point', async () => {
    const request = vi.fn().mockResolvedValue([{
      placeId: '370500:office', name: '新地点', address: '仓库南门', latitude: 37, longitude: 118, sample: false,
    }])
    const provider = createMapPlaceProvider({ request })
    const places = await provider.list(DONGYING, 'A & B', { latitude: 37.5, longitude: 118.2 })
    expect(request.mock.calls[0][0].url).toBe('/api/v1/platform/map-places?cityCode=370500&keyword=A%20%26%20B&latitude=37.5&longitude=118.2')
    expect(places).toEqual([{
      placeId: '370500:office', name: '新地点', address: '仓库南门', point: { latitude: 37, longitude: 118 }, sample: false,
    }])
  })

  it('keeps empty results empty and propagates lookup failures', async () => {
    const request = vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'))
    const provider = createMapPlaceProvider({ request })
    expect(await provider.list(DONGYING, '', null)).toEqual([])
    expect(request.mock.calls[0][0].url).toBe('/api/v1/platform/map-places?cityCode=370500')
    await expect(provider.list(DONGYING, '', null)).rejects.toThrow('offline')
  })
})

describe('map pick route and wiring', () => {
  it('carries the purpose, a request id and the city', () => {
    const url = buildMapPickUrl({ purpose: 'INSPECTION', requestId: 'abc123', cityCode: '370500', cityName: '东营市' })
    expect(url).toBe(`/pages/place/map-pick?purpose=INSPECTION&requestId=abc123&cityCode=370500&cityName=${encodeURIComponent('东营市')}`)
    const query: Record<string, string> = {}
    for (const part of url.split('?')[1].split('&')) {
      const [key, value] = part.split('=')
      query[key] = value
    }
    expect(parseMapPickTarget(query)).toEqual({ purpose: 'INSPECTION', requestId: 'abc123', cityCode: '370500', cityName: '东营市' })
    expect(parseMapPickTarget({ ...query, purpose: 'OTHER' })).toBeNull()
    expect(parseMapPickTarget({ ...query, cityCode: '东营' })).toBeNull()
  })

  it('opens from the booking and the demand form in preview builds only', () => {
    expect(getAllPagePaths(JSON.parse(pagesJson))).toContain('pages/place/map-pick')
    expect(flagExpression(placeFlagSource, 'PLACE_PREVIEW_ENABLED')).toBe('import.meta.env.DEV || __RELEASE_FEATURE_PLACES__')
    expect(bookingPageSource).toContain("purpose: 'INSPECTION'")
    expect(bookingPageSource).toContain('if (PLACE_PREVIEW_ENABLED) {')
    // Public builds keep the system picker.
    expect(bookingPageSource).toContain('uni.chooseLocation({')
    expect(demandPageSource).toContain("purpose: 'DEMAND'")
    expect(demandPageSource).toContain('v-if="PLACE_PREVIEW_ENABLED"')
  })
})

describe('reverse geocoding API (GET /api/v1/platform/map/regeo)', () => {
  it('sends the WGS84 point and maps the address', async () => {
    const request = vi.fn().mockResolvedValue({
      formattedAddress: '山东省东营市东营区府前大街55号', cityCode: '370500', province: '山东省', city: '东营市', district: '东营区', street: null,
    })
    const provider = createMapPlaceProvider({ request })
    const address = await provider.reverse({ latitude: 37.4347, longitude: 118.6749 })
    expect(request.mock.calls[0][0]).toEqual({ method: 'GET', url: '/api/v1/platform/map/regeo?longitude=118.6749&latitude=37.4347' })
    expect(address).toEqual({
      formattedAddress: '山东省东营市东营区府前大街55号', cityCode: '370500', province: '山东省', city: '东营市', district: '东营区', street: null,
    })
  })

  it('reads a 204 (empty body) as no address', async () => {
    const request = vi.fn().mockResolvedValueOnce('').mockResolvedValueOnce(null).mockResolvedValueOnce({ formattedAddress: '' })
    const provider = createMapPlaceProvider({ request })
    const point = { latitude: 37.4347, longitude: 118.6749 }
    expect(await provider.reverse(point)).toBeNull()
    expect(await provider.reverse(point)).toBeNull()
    expect(await provider.reverse(point)).toBeNull()
  })
})

describe('regeo prefill after the pin stops', () => {
  const HERE = { latitude: 37.4347, longitude: 118.6749 }
  const THERE = { latitude: 37.4401, longitude: 118.6802 }
  const address = (formattedAddress: string): MapAddress => ({
    formattedAddress, cityCode: '370500', province: '山东省', city: '东营市', district: '东营区', street: null,
  })

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('asks once, 500 ms after the pin settles, and prefills the answer', async () => {
    const reverse = vi.fn().mockResolvedValue(address('府前大街55号'))
    const onAddress = vi.fn()
    const prefill = createRegeoPrefill({ reverse, onAddress })
    prefill.settled(HERE)
    await vi.advanceTimersByTimeAsync(REGEO_SETTLE_MS - 1)
    expect(reverse).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(reverse).toHaveBeenCalledTimes(1)
    expect(reverse).toHaveBeenCalledWith(HERE)
    expect(onAddress).toHaveBeenCalledWith(address('府前大街55号'), HERE)
  })

  it('leaves the field alone on 204 and on failures', async () => {
    const reverse = vi.fn().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
    const onAddress = vi.fn()
    const prefill = createRegeoPrefill({ reverse, onAddress })
    prefill.settled(HERE)
    await vi.advanceTimersByTimeAsync(REGEO_SETTLE_MS)
    prefill.settled(THERE)
    await vi.advanceTimersByTimeAsync(REGEO_SETTLE_MS)
    expect(reverse).toHaveBeenCalledTimes(2)
    expect(onAddress).not.toHaveBeenCalled()
  })

  it('does not ask while the map is being dragged again', async () => {
    const reverse = vi.fn().mockResolvedValue(address('府前大街55号'))
    const prefill = createRegeoPrefill({ reverse, onAddress: vi.fn() })
    prefill.settled(HERE)
    await vi.advanceTimersByTimeAsync(300)
    prefill.cancel() // a new drag starts
    await vi.advanceTimersByTimeAsync(REGEO_SETTLE_MS * 4)
    expect(reverse).not.toHaveBeenCalled()
    // Two quick stops only ask about the last one.
    prefill.settled(HERE)
    await vi.advanceTimersByTimeAsync(200)
    prefill.settled(THERE)
    await vi.advanceTimersByTimeAsync(REGEO_SETTLE_MS)
    expect(reverse.mock.calls).toEqual([[THERE]])
  })

  it('ignores an answer that arrives after the pin moved on or the address was typed', async () => {
    let answer: (value: MapAddress | null) => void = () => undefined
    const pending = () => new Promise<MapAddress | null>((resolve) => { answer = resolve })
    const reverse = vi.fn().mockImplementationOnce(pending).mockResolvedValueOnce(address('新位置'))
    const onAddress = vi.fn()
    const prefill = createRegeoPrefill({ reverse, onAddress })
    prefill.settled(HERE)
    await vi.advanceTimersByTimeAsync(REGEO_SETTLE_MS)
    const answerFirst = answer
    prefill.settled(THERE)
    await vi.advanceTimersByTimeAsync(REGEO_SETTLE_MS)
    answerFirst(address('旧位置'))
    await vi.advanceTimersByTimeAsync(0)
    expect(onAddress.mock.calls).toEqual([[address('新位置'), THERE]])

    reverse.mockImplementationOnce(pending)
    prefill.settled(HERE)
    await vi.advanceTimersByTimeAsync(REGEO_SETTLE_MS)
    prefill.cancel() // the user typed an address
    answer(address('打字后才到'))
    await vi.advanceTimersByTimeAsync(0)
    expect(onAddress).toHaveBeenCalledTimes(1)
  })

  it('is wired into the map pick page: settle on drag end, cancel on drag start, picks and typing', () => {
    expect(mapPickPageSource).toContain('prefill.settled(moved)')
    expect(mapPickPageSource).toMatch(/function setManualAddress[\s\S]*?prefill\.cancel\(\)/)
    expect(mapPickPageSource).toMatch(/onUnmounted[\s\S]*?prefill\.cancel\(\)/)
  })
})

describe('city center fallback & mercator pan', () => {
  it('inverts GCJ-02 back to WGS84 accurately and pans Mercator coordinates', () => {
    const origin = { latitude: 36.6612, longitude: 117.0178 }
    const gcj = wgs84ToGcj02(origin)
    const restored = gcj02ToWgs84(gcj)
    expect(distanceMetres(origin, restored)).toBeLessThan(0.5)

    const panned = panMercatorPoint(gcj, 60, -40, 16)
    expect(panned.longitude).toBeGreaterThan(gcj.longitude)
    expect(panned.latitude).toBeGreaterThan(gcj.latitude)
  })
})

describe('merged map search (platform places + Amap POIs)', () => {
  it('keeps the center empty for a city with no published places or provider coordinates', async () => {
    const request = vi.fn().mockImplementation(async ({ url }: { url: string }) =>
      url.startsWith('/api/v1/platform/map-places') ? [] : { mapAvailable: false, center: null, places: [] })
    const provider = createMapPlaceProvider({ request })
    await expect(provider.searchMap!({ code: '440500' }, '', null)).resolves.toEqual({
      mapAvailable: false, center: null, places: [],
    })
  })

  it('merges curated platform places with Amap POIs without duplicating entries', async () => {
    const request = vi.fn().mockImplementation(({ url }: { url: string }) => {
      if (url.startsWith('/api/v1/platform/map-places')) {
        return Promise.resolve([
          { placeId: '370500:road-88', name: '示例路 88 号', address: '东营市示例路 88 号', latitude: 37.4347, longitude: 118.6749, sample: true },
        ])
      }
      if (url.startsWith('/api/v1/platform/map/search')) {
        return Promise.resolve({
          mapAvailable: true,
          center: { longitude: 118.6805, latitude: 37.4353 },
          places: [
            {
              name: '示例路 88 号',
              address: '东营市示例路 88 号',
              source: '常用地点',
              point: { longitude: 118.6749, latitude: 37.4347 },
              mapPoint: { longitude: 118.6805, latitude: 37.4353 },
            },
            {
              name: '东营软件园',
              address: '南一路 228 号',
              source: '高德地图',
              point: { longitude: 118.6612, latitude: 37.4281 },
              mapPoint: { longitude: 118.6669, latitude: 37.4288 },
            },
          ],
        })
      }
      return Promise.resolve(null)
    })

    const provider = createMapPlaceProvider({ request })
    const res = await provider.searchMap!(DONGYING, '软件园', null)
    expect(res.mapAvailable).toBe(true)
    expect(res.places).toHaveLength(2)
    expect(res.places[0].placeId).toBe('370500:road-88')
    expect(res.places[0].source).toBe('常用地点')
    expect(res.places[1].placeId).toBe('amap:poi-0')
    expect(res.places[1].name).toBe('东营软件园')
    expect(res.places[1].source).toBe('高德地图')
    expect(res.center).not.toBeNull()
  })
})

describe('dual-runtime device & browser geolocation', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('acquires browser WGS84 coordinates in H5 web runtime', async () => {
    vi.stubGlobal('uni', { getAppBaseInfo: () => ({ uniPlatform: 'web' }) })
    vi.stubGlobal('window', { isSecureContext: true })
    const getCurrentPosition = vi.fn((success) => {
      success({ coords: { latitude: 36.661, longitude: 117.022 } })
    })
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } })

    const res = await locateDeviceWithReason()
    expect(res).toEqual({ ok: true, point: { latitude: 36.661, longitude: 117.022 } })
    await expect(locateWithUni()).resolves.toEqual({ latitude: 36.661, longitude: 117.022 })
  })

  it('falls back to coarse network geolocation when desktop high-accuracy times out', async () => {
    vi.stubGlobal('uni', { getAppBaseInfo: () => ({ uniPlatform: 'web' }) })
    vi.stubGlobal('window', { isSecureContext: true })
    const getCurrentPosition = vi.fn((success, fail, options) => {
      if (options?.enableHighAccuracy) {
        fail({ code: 3 })
      } else {
        success({ coords: { latitude: 37.4347, longitude: 118.6749 } })
      }
    })
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } })

    const res = await locateDeviceWithReason()
    expect(getCurrentPosition).toHaveBeenCalledTimes(2)
    expect(res).toEqual({ ok: true, point: { latitude: 37.4347, longitude: 118.6749 } })
  })

  it('reports permission_denied immediately without fallback retry when user blocks permission', async () => {
    vi.stubGlobal('uni', { getAppBaseInfo: () => ({ uniPlatform: 'web' }) })
    vi.stubGlobal('window', { isSecureContext: true })
    const getCurrentPosition = vi.fn((_success, fail) => fail({ code: 1 }))
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } })

    const res = await locateDeviceWithReason()
    expect(getCurrentPosition).toHaveBeenCalledTimes(1)
    expect(res).toEqual({ ok: false, reason: 'permission_denied' })
  })

  it('reports insecure_context on non-HTTPS LAN origins', async () => {
    vi.stubGlobal('uni', { getAppBaseInfo: () => ({ uniPlatform: 'web' }) })
    vi.stubGlobal('window', { isSecureContext: false })

    const res = await locateDeviceWithReason()
    expect(res).toEqual({ ok: false, reason: 'insecure_context' })
  })

  it('notifies listener automatically when browser geolocation permission changes to granted', async () => {
    vi.stubGlobal('uni', { getAppBaseInfo: () => ({ uniPlatform: 'web' }) })
    const callbacks: Array<() => void> = []
    const status = {
      state: 'denied',
      addEventListener: vi.fn((_evt: string, cb: () => void) => { callbacks.push(cb) }),
      removeEventListener: vi.fn(),
    }
    vi.stubGlobal('navigator', {
      permissions: { query: vi.fn().mockResolvedValue(status) },
    })

    const onGranted = vi.fn()
    const stop = watchBrowserGeolocationGranted(onGranted)
    await vi.waitFor(() => expect(status.addEventListener).toHaveBeenCalledTimes(1))
    status.state = 'granted'
    callbacks[0]?.()
    expect(onGranted).toHaveBeenCalledTimes(1)
    stop()
    expect(status.removeEventListener).toHaveBeenCalledTimes(1)
  })
})
