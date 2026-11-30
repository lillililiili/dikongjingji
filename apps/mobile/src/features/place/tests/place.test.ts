import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import pagesJson from '../../../pages.json?raw'
import bookingPageSource from '../../inspection/presentation/booking/pages/InspectionBookingPage.vue?raw'
import demandPageSource from '../../demand/presentation/publish/DemandPublishPage.vue?raw'
import placeFlagSource from '../application/place-preview.ts?raw'
import mapPickPageSource from '../presentation/MapPickPage.vue?raw'
import { createRegeoPrefill, REGEO_SETTLE_MS } from '../application/regeo-prefill'
import type { MapAddress } from '../domain/map-place'
import { distanceMetres, formatDistance, formatPoint, movePoint } from '../application/map-projection'
import { createMapPlaceProvider } from '../data/map-place-api'
import { buildMapPickUrl, parseMapPickTarget } from '../navigation/place-routes'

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
    expect(pagesJson).toContain('"path": "pages/place/map-pick"')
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
    expect(mapPickPageSource.match(/prefill\.cancel\(\)/g)?.length).toBe(5)
  })
})
