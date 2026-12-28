import { afterEach, describe, expect, it, vi } from 'vitest'

import { publicRequest } from '@/shared/http/public-api-request'
import { locateCurrentCityName } from './uni-city-location'

vi.mock('@/shared/http/public-api-request', () => ({ publicRequest: vi.fn() }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.mocked(publicRequest).mockReset()
})

describe('native city location adapter', () => {
  it('uses the geocoded App location city name', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'app' }),
      getLocation: ({ success }: {
        success: (result: unknown) => void
      }) => success({ address: { city: ' 济南市 ' } }),
    })

    await expect(locateCurrentCityName()).resolves.toBe('济南市')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects a malformed App address without calling string methods on it', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'app' }),
      getLocation: ({ success }: {
        success: (result: unknown) => void
      }) => success({ address: { city: 370100, province: [] } }),
    })

    await expect(locateCurrentCityName()).rejects.toThrow('CITY_NAME_UNAVAILABLE')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the timeout when native location fails', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'app' }),
      getLocation: ({ fail }: {
        fail: () => void
      }) => fail(),
    })

    await expect(locateCurrentCityName()).rejects.toThrow(
      'LOCATION_UNAVAILABLE',
    )
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps manual selection available in an unsupported runtime', async () => {
    const getLocation = vi.fn()
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'mp-alipay' }),
      getLocation,
    })

    await expect(locateCurrentCityName()).rejects.toThrow('CITY_LOCATION_UNSUPPORTED')
    expect(getLocation).not.toHaveBeenCalled()
  })

  it('times out when the native location callback never settles', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'app' }),
      getLocation: vi.fn(),
    })

    const locating = locateCurrentCityName()
    const rejection = expect(locating).rejects.toThrow(
      'CITY_LOCATION_TIMEOUT',
    )

    await vi.advanceTimersByTimeAsync(10_000)

    await rejection
  })

  it('ignores a success callback that arrives after the timeout', async () => {
    vi.useFakeTimers()
    let lateSuccess: ((result: unknown) => void) | undefined
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'app' }),
      getLocation: ({ success }: {
        success: (result: unknown) => void
      }) => {
        lateSuccess = success
      },
    })

    const locating = locateCurrentCityName()
    const rejection = expect(locating).rejects.toThrow(
      'CITY_LOCATION_TIMEOUT',
    )
    await vi.advanceTimersByTimeAsync(10_000)
    await rejection

    expect(lateSuccess).toBeTypeOf('function')
    expect(() => lateSuccess?.({
      get address() {
        throw new Error('LATE_RESULT_MUST_NOT_BE_READ')
      },
    })).not.toThrow()
  })
})

describe('browser city location adapter', () => {
  const position = { coords: { longitude: 117.02, latitude: 36.65 } }
  function browser(getCurrentPosition?: ReturnType<typeof vi.fn>) {
    vi.stubGlobal('uni', { getAppBaseInfo: () => ({ uniPlatform: 'web' }) })
    vi.stubGlobal('navigator', { geolocation: getCurrentPosition && { getCurrentPosition } })
  }

  it('reverse geocodes only the WGS84 position returned by the browser', async () => {
    const locate = vi.fn((success) => success(position))
    browser(locate)
    vi.mocked(publicRequest).mockResolvedValue({ formattedAddress: '山东省济南市', city: '济南市' })
    await expect(locateCurrentCityName(6000)).resolves.toBe('济南市')
    expect(locate.mock.calls[0]).toEqual([expect.any(Function), expect.any(Function), { timeout: 6000, maximumAge: 0 }])
    expect(publicRequest).toHaveBeenCalledWith({
      method: 'GET', url: '/api/v1/platform/map/regeo?longitude=117.02&latitude=36.65',
    })
  })

  it('preserves manual selection when browser geolocation is unavailable', async () => {
    browser()
    await expect(locateCurrentCityName()).rejects.toThrow('CITY_LOCATION_UNSUPPORTED')
    expect(publicRequest).not.toHaveBeenCalled()
  })

  it('does not reverse geocode after a permission denial', async () => {
    browser(vi.fn((_, fail) => fail({ code: 1 })))
    await expect(locateCurrentCityName()).rejects.toThrow('CITY_LOCATION_PERMISSION_DENIED')
    expect(publicRequest).not.toHaveBeenCalled()
  })

  it('does not transmit invalid device coordinates', async () => {
    browser(vi.fn((success) => success({ coords: { longitude: 181, latitude: NaN } })))
    await expect(locateCurrentCityName()).rejects.toThrow('LOCATION_UNAVAILABLE')
    expect(publicRequest).not.toHaveBeenCalled()
  })

  it('keeps the city unknown on a 204, missing city, or reverse geocoding failure', async () => {
    browser(vi.fn((success) => success(position)))
    vi.mocked(publicRequest).mockResolvedValueOnce('')
      .mockResolvedValueOnce({ formattedAddress: '山东省', province: '山东省' })
      .mockRejectedValueOnce(new Error('offline'))
    for (let i = 0; i < 3; i++) {
      await expect(locateCurrentCityName()).rejects.toThrow('CITY_NAME_UNAVAILABLE')
    }
  })

  it('does not send coordinates when permission arrives after the deadline', async () => {
    vi.useFakeTimers()
    const locate = vi.fn()
    browser(locate)
    const timedOut = expect(locateCurrentCityName(6000)).rejects.toThrow('CITY_LOCATION_TIMEOUT')
    await vi.advanceTimersByTimeAsync(6000)
    await timedOut
    locate.mock.calls[0][0](position)
    expect(publicRequest).not.toHaveBeenCalled()
  })

  it('uses the same deadline for the position and the reverse lookup', async () => {
    vi.useFakeTimers()
    const locate = vi.fn()
    browser(locate)
    let finishReverse: ((row: unknown) => void) | undefined
    vi.mocked(publicRequest).mockReturnValue(new Promise((resolve) => { finishReverse = resolve }))
    const locating = locateCurrentCityName(6000)
    const timedOut = expect(locating).rejects.toThrow('CITY_LOCATION_TIMEOUT')
    await vi.advanceTimersByTimeAsync(4500)
    locate.mock.calls[0][0](position)
    expect(publicRequest).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1500)
    await timedOut
    finishReverse?.({ formattedAddress: '山东省济南市', city: '济南市' })
    await expect(locating).rejects.toThrow('CITY_LOCATION_TIMEOUT')
  })
})

describe('mp-weixin city location adapter', () => {
  it('prefers declared uni.getLocation and reverse geocodes to city name', async () => {
    const getFuzzyLocation = vi.fn()
    const getLocation = vi.fn(({ success }: { success: (res: { latitude: number; longitude: number }) => void }) => {
      success({ latitude: 36.65, longitude: 117.02 })
    })
    vi.stubGlobal('wx', { getFuzzyLocation })
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'mp-weixin' }),
      getLocation,
    })
    vi.mocked(publicRequest).mockResolvedValue({ formattedAddress: '山东省济南市', city: '济南市' })

    await expect(locateCurrentCityName(6000)).resolves.toBe('济南市')
    expect(getLocation).toHaveBeenCalledTimes(1)
    expect(getFuzzyLocation).not.toHaveBeenCalled()
    expect(publicRequest).toHaveBeenCalledWith({
      method: 'GET',
      url: '/api/v1/platform/map/regeo?longitude=117.02&latitude=36.65',
    })
  })

  it('falls back to wx.getFuzzyLocation when uni.getLocation fails with undeclared or no-permission error', async () => {
    const getLocation = vi.fn(({ fail }: { fail: (err: { errMsg: string }) => void }) => {
      fail({ errMsg: 'getLocation:fail no permission, requiredPrivateInfos' })
    })
    const getFuzzyLocation = vi.fn(({ success }: { success: (res: { latitude: number; longitude: number }) => void }) => {
      success({ latitude: 37.43, longitude: 118.67 })
    })
    vi.stubGlobal('wx', { getFuzzyLocation })
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'mp-weixin' }),
      getLocation,
    })
    vi.mocked(publicRequest).mockResolvedValue({ formattedAddress: '山东省东营市', city: '东营市' })

    await expect(locateCurrentCityName(6000)).resolves.toBe('东营市')
    expect(getLocation).toHaveBeenCalledTimes(1)
    expect(getFuzzyLocation).toHaveBeenCalledTimes(1)
  })

  it('maps auth deny to CITY_LOCATION_PERMISSION_DENIED without reverse geocoding', async () => {
    const getFuzzyLocation = vi.fn()
    vi.stubGlobal('wx', { getFuzzyLocation })
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'mp-weixin' }),
      getLocation: ({ fail }: { fail: (err: { errMsg: string }) => void }) => {
        fail({ errMsg: 'getLocation:fail auth deny' })
      },
    })

    await expect(locateCurrentCityName(6000)).rejects.toThrow('CITY_LOCATION_PERMISSION_DENIED')
    expect(getFuzzyLocation).not.toHaveBeenCalled()
    expect(publicRequest).not.toHaveBeenCalled()
  })
})
