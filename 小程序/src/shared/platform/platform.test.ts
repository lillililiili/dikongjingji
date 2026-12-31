import { afterEach, describe, expect, it, vi } from 'vitest'

import { downloadAndOpenMpDeliveryFile, pickMpPdfDocuments } from './file'
import { chooseMpImages, chooseMpVideo } from './media'
import {
  installMpSafeNavigation,
  normalizeMpRouteUrl,
  resetMpSafeNavigationForTests,
  safeNavigateTo,
  setMpUnloadAlert,
} from './navigation'
import { readRuntimePlatform } from './runtime-info'
import {
  buildMpShareAppMessage,
  buildMpShareTimeline,
  clearMpPageShare,
  resolveMpPageShare,
  resolveMpTimelineShare,
  setMpPageShare,
} from './share'
import { locateCurrentCityName } from '../city/data/uni-city-location'
import { locateDeviceWithReason, openNativeAuthorizeSettings } from '@/features/place/data/device-location'
import { mapWechatAuthSetting, readWechatPermissionStates } from '@/features/account/application/app-permissions'
import {
  agreeMpPrivacyAuthorization,
  disagreeMpPrivacyAuthorization,
  installMpPrivacyAuthorizationListener,
  isActiveMpPrivacyHost,
  mpPrivacyPromptState,
  registerMpPrivacyHost,
  resetMpPrivacyAuthorizationForTests,
  unregisterMpPrivacyHost,
} from './privacy'
import {
  addMpPhoneCalendar,
  boostMpScreenBrightness,
  cacheMpTicketSnapshot,
  checkMpCellularVideoNotice,
  checkMpPrivacySetting,
  chooseMpLocation,
  chooseMpWechatAddress,
  clearBrowseHistory,
  clearFormDraft,
  clearMpNonAuthCaches,
  dismissDiscoverCard,
  formatStorageSize,
  getMpStorageUsage,
  goMpHome,
  groupBrowseHistory,
  isMpSingleEntryPage,
  isWifiOnlyAutoplay,
  loadFormDraft,
  obtainWechatLoginCode,
  openMpPrivacyContract,
  parseWechatPhoneNumberEvent,
  readBrowseHistory,
  readDismissedDiscoverIds,
  readMpTicketSnapshot,
  readVideoPlaybackPosition,
  recordBrowseHistory,
  requestMpLocation,
  resetMpCellularNoticeForTest,
  saveFormDraft,
  saveVideoPlaybackPosition,
  setWifiOnlyAutoplay,
} from './index'

afterEach(() => {
  vi.unstubAllGlobals()
  resetMpSafeNavigationForTests()
  resetMpPrivacyAuthorizationForTests()
})

describe('platform adapter runtime-info', () => {
  it('prefers getDeviceInfo and getAppBaseInfo without calling deprecated getSystemInfoSync', () => {
    const getSystemInfoSync = vi.fn(() => ({ platform: 'ios', model: 'legacy', uniPlatform: 'web' }))
    const getDeviceInfo = vi.fn(() => ({ platform: 'android', model: 'Pixel 9' }))
    const getAppBaseInfo = vi.fn(() => ({ uniPlatform: 'mp-weixin' }))
    vi.stubGlobal('uni', { getDeviceInfo, getAppBaseInfo, getSystemInfoSync })

    expect(readRuntimePlatform()).toEqual({
      platform: 'android',
      model: 'Pixel 9',
      uniPlatform: 'mp-weixin',
    })
    expect(getDeviceInfo).toHaveBeenCalledTimes(1)
    expect(getAppBaseInfo).toHaveBeenCalledTimes(1)
    expect(getSystemInfoSync).not.toHaveBeenCalled()
  })

  it('falls back to getSystemInfoSync when newer APIs are unavailable', () => {
    const getSystemInfoSync = vi.fn(() => ({ platform: 'ios', model: 'iPhone 16', uniPlatform: 'app' }))
    vi.stubGlobal('uni', { getSystemInfoSync })

    expect(readRuntimePlatform()).toEqual({
      platform: 'ios',
      model: 'iPhone 16',
      uniPlatform: 'app',
    })
    expect(getSystemInfoSync).toHaveBeenCalledTimes(1)
  })
})

describe('platform adapter navigation', () => {
  it('switches tab and strips query string for root tab paths', async () => {
    const switchTab = vi.fn(({ complete }: { complete?: () => void }) => complete?.())
    const navigateTo = vi.fn()
    vi.stubGlobal('uni', { switchTab, navigateTo, redirectTo: vi.fn() })
    vi.stubGlobal('getCurrentPages', () => [{ route: 'pages/mall/index' }])

    const mode = await safeNavigateTo('pages/home/index?from=share')
    expect(mode).toBe('switchTab')
    expect(switchTab).toHaveBeenCalledWith(expect.objectContaining({ url: '/pages/home/index' }))
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('uses navigateTo when page stack is below threshold', async () => {
    const navigateTo = vi.fn(({ complete }: { complete?: () => void }) => complete?.())
    const redirectTo = vi.fn()
    vi.stubGlobal('uni', { switchTab: vi.fn(), navigateTo, redirectTo })
    vi.stubGlobal('getCurrentPages', () => new Array(4).fill({ route: 'pages/mall/product' }))

    const mode = await safeNavigateTo('/pages/mall/product?productId=p1')
    expect(mode).toBe('navigateTo')
    expect(navigateTo).toHaveBeenCalledWith(expect.objectContaining({ url: '/pages/mall/product?productId=p1' }))
    expect(redirectTo).not.toHaveBeenCalled()
  })

  it('falls back to redirectTo when page stack reaches 9 layers', async () => {
    const navigateTo = vi.fn()
    const redirectTo = vi.fn(({ complete }: { complete?: () => void }) => complete?.())
    vi.stubGlobal('uni', { switchTab: vi.fn(), navigateTo, redirectTo })
    vi.stubGlobal('getCurrentPages', () => new Array(9).fill({ route: 'pages/mall/product' }))

    const mode = await safeNavigateTo('/pages/trade/cashier?orderId=o1')
    expect(mode).toBe('redirectTo')
    expect(redirectTo).toHaveBeenCalledWith(expect.objectContaining({ url: '/pages/trade/cashier?orderId=o1' }))
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('normalizes legacy moved main-package URLs to subpackage paths', () => {
    expect(normalizeMpRouteUrl('/pages/mine/index')).toBe('/pages/mine/index')
    expect(normalizeMpRouteUrl('/pages/mine/orders?tab=TO_PAY')).toBe('/subpkg/mine/orders?tab=TO_PAY')
    expect(normalizeMpRouteUrl('pages/mine/goods-order?orderId=o1')).toBe('/subpkg/mine/goods-order?orderId=o1')
    expect(normalizeMpRouteUrl('/pages/cart/checkout?items=c1')).toBe('/subpkg/cart/checkout?items=c1')
    expect(normalizeMpRouteUrl('/pages/message/notice?id=n1')).toBe('/subpkg/message/notice?id=n1')
    expect(normalizeMpRouteUrl('/pages/mall/product?productId=p1')).toBe('/pages/mall/product?productId=p1')
  })

  it('installs global navigation interceptors once and reroutes legacy/tab/overflow URLs', () => {
    const capturedHooks: Record<string, (args: { url?: string }) => boolean> = {}
    const addInterceptor = vi.fn((name: string, hooks: { invoke: (args: { url?: string }) => boolean }) => {
      capturedHooks[name] = hooks.invoke
    })
    const switchTab = vi.fn()
    const redirectTo = vi.fn()
    vi.stubGlobal('uni', { addInterceptor, switchTab, redirectTo })
    vi.stubGlobal('getCurrentPages', () => new Array(9).fill({ route: 'pages/mall/product' }))

    expect(installMpSafeNavigation()).toBe(true)
    expect(installMpSafeNavigation()).toBe(false)
    expect(addInterceptor).toHaveBeenCalledTimes(3)

    expect(capturedHooks.navigateTo?.({ url: '/pages/mine/index?from=x' })).toBe(false)
    expect(switchTab).toHaveBeenCalledWith({ url: '/pages/mine/index' })

    const legacyNav = { url: '/pages/mine/orders?tab=ALL' }
    expect(capturedHooks.navigateTo?.(legacyNav)).toBe(false)
    expect(legacyNav.url).toBe('/subpkg/mine/orders?tab=ALL')
    expect(redirectTo).toHaveBeenCalledWith({ url: '/subpkg/mine/orders?tab=ALL' })

    const legacyRedirect = { url: '/pages/cart/checkout?offerId=o1' }
    expect(capturedHooks.redirectTo?.(legacyRedirect)).toBe(true)
    expect(legacyRedirect.url).toBe('/subpkg/cart/checkout?offerId=o1')

    const legacyRelaunch = { url: '/pages/message/notice?id=n1' }
    expect(capturedHooks.reLaunch?.(legacyRelaunch)).toBe(true)
    expect(legacyRelaunch.url).toBe('/subpkg/message/notice?id=n1')
  })

  it('toggles WeChat unload alert safely', () => {
    const enableAlertBeforeUnload = vi.fn()
    const disableAlertBeforeUnload = vi.fn()
    vi.stubGlobal('wx', { enableAlertBeforeUnload, disableAlertBeforeUnload })

    expect(setMpUnloadAlert(true, '确定离开？')).toBe(true)
    expect(enableAlertBeforeUnload).toHaveBeenCalledWith({ message: '确定离开？' })
    expect(setMpUnloadAlert(false)).toBe(true)
    expect(disableAlertBeforeUnload).toHaveBeenCalledTimes(1)
  })
})

describe('platform adapter share', () => {
  it('applies defaults and normalizes leading slash', () => {
    expect(buildMpShareAppMessage()).toEqual({
      title: '汇智地空',
      path: '/pages/home/index',
    })
    expect(buildMpShareAppMessage({ title: ' 巡检服务 ', path: 'pages/service/index?city=370100', imageUrl: ' https://img.example/a.png ' })).toEqual({
      title: '巡检服务',
      path: '/pages/service/index?city=370100',
      imageUrl: 'https://img.example/a.png',
    })
    expect(buildMpShareTimeline({ title: ' 活动 ', query: '?id=1' })).toEqual({
      title: '活动',
      query: 'id=1',
    })
  })
})

describe('platform adapter file', () => {
  it('maps WeChat chooseMessageFile PDF selection result', async () => {
    const chooseMessageFile = vi.fn(({ success }: { success: (res: { tempFiles: Array<{ path: string; name: string; size: number }> }) => void }) => {
      success({ tempFiles: [{ path: '/tmp/a.pdf', name: '方案.pdf', size: 2048 }] })
    })
    vi.stubGlobal('wx', { chooseMessageFile })

    const docs = await pickMpPdfDocuments({ count: 3 })
    expect(docs).toEqual([
      { filePath: '/tmp/a.pdf', originalName: '方案.pdf', contentType: 'application/pdf', sizeBytes: 2048 },
    ])
  })

  it('returns empty list when user cancels chooseMessageFile', async () => {
    const chooseMessageFile = vi.fn(({ fail }: { fail: (err: { errMsg: string }) => void }) => {
      fail({ errMsg: 'chooseMessageFile:fail cancel' })
    })
    vi.stubGlobal('wx', { chooseMessageFile })

    await expect(pickMpPdfDocuments({ count: 1 })).resolves.toEqual([])
  })

  it('previews images directly and downloads+opens documents with menu', async () => {
    const previewImage = vi.fn(({ success }: { success: () => void }) => success())
    const downloadFile = vi.fn(({ success }: { success: (res: { statusCode: number; tempFilePath: string }) => void }) => {
      success({ statusCode: 200, tempFilePath: '/tmp/report.pdf' })
    })
    const openDocument = vi.fn(({ success }: { success: () => void }) => success())
    vi.stubGlobal('uni', { previewImage, downloadFile, openDocument })

    await expect(downloadAndOpenMpDeliveryFile('https://img.example/a.png', { fileName: 'a.png' })).resolves.toBe('PREVIEWED_IMAGE')
    expect(previewImage).toHaveBeenCalledWith(expect.objectContaining({ urls: ['https://img.example/a.png'] }))

    await expect(downloadAndOpenMpDeliveryFile('https://img.example/report.pdf', { contentType: 'application/pdf' })).resolves.toBe('OPENED_DOCUMENT')
    expect(openDocument).toHaveBeenCalledWith(expect.objectContaining({ filePath: '/tmp/report.pdf', showMenu: true }))
  })
})

describe('platform adapter media & dynamic share', () => {
  it('picks images and video via uni.chooseMedia and returns empty/null on cancel', async () => {
    const chooseMedia = vi.fn(({ mediaType, success }: {
      mediaType: string[]
      maxDuration?: number
      success: (res: { tempFiles: Array<{ tempFilePath: string; size: number; duration?: number; width?: number; height?: number }> }) => void
      fail?: (err: { errMsg?: string; errno?: number }) => void
    }) => {
      if (mediaType[0] === 'image') {
        success({ tempFiles: [{ tempFilePath: '/tmp/a.jpg', size: 1234 }] })
      } else {
        success({ tempFiles: [{ tempFilePath: '/tmp/v.mp4', size: 5678, duration: 12, width: 1080, height: 1920 }] })
      }
    })
    vi.stubGlobal('uni', { chooseMedia })

    await expect(chooseMpImages({ count: 3 })).resolves.toEqual([{ path: '/tmp/a.jpg', size: 1234 }])
    await expect(chooseMpVideo({ maxDuration: 60 })).resolves.toEqual({
      path: '/tmp/v.mp4',
      size: 5678,
      duration: 12,
      width: 1080,
      height: 1920,
    })

    chooseMedia.mockImplementationOnce(({ fail }) => {
      fail?.({ errMsg: 'chooseMedia:fail cancel' })
    })
    await expect(chooseMpImages({ count: 1 })).resolves.toEqual([])

    // Long album video upper bound (300s) must be clamped to WeChat's [3, 60]s camera recording limit.
    let capturedMaxDuration: number | undefined
    chooseMedia.mockImplementationOnce((opts) => {
      capturedMaxDuration = opts.maxDuration
      opts.success?.({ tempFiles: [{ tempFilePath: '/tmp/long.mp4', size: 9999, duration: 185, width: 1080, height: 1920 }] })
    })
    const longVideo = await chooseMpVideo({ maxDuration: 300 })
    expect(capturedMaxDuration).toBe(60)
    expect(longVideo?.duration).toBe(185)

    // Permission and privacy errors should preserve semantic error codes.
    chooseMedia.mockImplementationOnce(({ fail }) => {
      fail?.({ errMsg: 'chooseMedia:fail auth deny' })
    })
    await expect(chooseMpVideo({ maxDuration: 60 })).rejects.toMatchObject({ code: 'MP_MEDIA_PERMISSION_DENIED' })

    chooseMedia.mockImplementationOnce(({ fail }) => {
      fail?.({ errMsg: 'chooseMedia:fail api scope is not declared in the privacy agreement' })
    })
    await expect(chooseMpImages({ count: 1 })).rejects.toMatchObject({ code: 'MP_MEDIA_PRIVACY_UNDECLARED' })

    chooseMedia.mockImplementationOnce(({ fail }) => {
      fail?.({ errno: 112, errMsg: 'chooseMedia:fail' })
    })
    await expect(chooseMpImages({ count: 1 })).rejects.toMatchObject({ code: 'MP_MEDIA_PRIVACY_UNDECLARED' })

    chooseMedia.mockImplementationOnce(({ fail }) => {
      fail?.({ errMsg: 'chooseMedia:fail privacy permission is not authorized' })
    })
    await expect(chooseMpImages({ count: 1 })).rejects.toMatchObject({ code: 'MP_MEDIA_PRIVACY_DENIED' })

    chooseMedia.mockImplementationOnce(({ fail }) => {
      fail?.({ errno: 104, errMsg: 'chooseMedia:fail' })
    })
    await expect(chooseMpImages({ count: 1 })).rejects.toMatchObject({ code: 'MP_MEDIA_PRIVACY_DENIED' })
  })

  it('registers, resolves, and clears dynamic page share metadata', () => {
    setMpPageShare('/pages/mall/product?productId=p1', {
      title: '工业四足机器狗',
      imageUrl: 'https://cdn.example/dog.jpg',
    })
    expect(resolveMpPageShare('/pages/mall/product', {
      title: '默认标题',
      path: '/pages/mall/product?productId=p1',
    })).toEqual({
      title: '工业四足机器狗',
      path: '/pages/mall/product?productId=p1',
      imageUrl: 'https://cdn.example/dog.jpg',
    })
    expect(resolveMpTimelineShare('/pages/mall/product', {
      title: '默认标题',
      query: 'productId=p1',
    })).toEqual({
      title: '工业四足机器狗',
      query: 'productId=p1',
      imageUrl: 'https://cdn.example/dog.jpg',
    })
    clearMpPageShare('/pages/mall/product')
    expect(resolveMpPageShare('/pages/mall/product', {
      title: '默认标题',
      path: '/pages/mall/product?productId=p1',
    })).toEqual({
      title: '默认标题',
      path: '/pages/mall/product?productId=p1',
    })
  })

  it('maps mp-weixin auth deny location error to CITY_LOCATION_PERMISSION_DENIED', async () => {
    const getFuzzyLocation = vi.fn(({ fail }: { fail: (err: { errMsg: string }) => void }) => {
      fail({ errMsg: 'getFuzzyLocation:fail auth deny' })
    })
    vi.stubGlobal('wx', { getFuzzyLocation })
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'mp-weixin' }),
    })

    await expect(locateCurrentCityName(1000)).rejects.toThrow('CITY_LOCATION_PERMISSION_DENIED')
  })
})

describe('platform adapter video prefs, device helpers, and single-entry nav', () => {
  it('warns once on cellular network and persists wifi-only autoplay preference', async () => {
    resetMpCellularNoticeForTest()
    const store = new Map<string, unknown>()
    const showToast = vi.fn()
    vi.stubGlobal('uni', {
      getNetworkType: ({ success }: { success: (res: { networkType: string }) => void }) => success({ networkType: '4g' }),
      showToast,
      getStorageSync: (key: string) => store.get(key),
      setStorageSync: (key: string, val: unknown) => { store.set(key, val) },
    })

    await expect(checkMpCellularVideoNotice()).resolves.toEqual({ isCellular: true, networkType: '4g' })
    await expect(checkMpCellularVideoNotice()).resolves.toEqual({ isCellular: true, networkType: '4g' })
    expect(showToast).toHaveBeenCalledTimes(1)

    expect(isWifiOnlyAutoplay()).toBe(false)
    setWifiOnlyAutoplay(true)
    expect(isWifiOnlyAutoplay()).toBe(true)
  })

  it('saves and clears video playback progress only for clips >= 60s and tracks dismissed discover IDs', () => {
    const store = new Map<string, unknown>()
    vi.stubGlobal('uni', {
      getStorageSync: (key: string) => store.get(key),
      setStorageSync: (key: string, val: unknown) => { store.set(key, val) },
    })

    saveVideoPlaybackPosition('short', 15, 30)
    expect(readVideoPlaybackPosition('short')).toBe(0)

    saveVideoPlaybackPosition('long', 42.8, 120)
    expect(readVideoPlaybackPosition('long')).toBe(42)

    saveVideoPlaybackPosition('long', 117, 120)
    expect(readVideoPlaybackPosition('long')).toBe(0)

    expect(dismissDiscoverCard('d1')).toEqual(['d1'])
    expect(dismissDiscoverCard('d2')).toEqual(['d2', 'd1'])
    expect(readDismissedDiscoverIds()).toEqual(['d2', 'd1'])
  })

  it('caches and restores ticket snapshots, supports calendar reminder, brightness restore and goMpHome', async () => {
    const store = new Map<string, unknown>()
    const switchTab = vi.fn()
    const addPhoneCalendar = vi.fn(({ success }: { success: () => void }) => success())
    const showToast = vi.fn()
    vi.stubGlobal('uni', {
      getStorageSync: (key: string) => store.get(key),
      setStorageSync: (key: string, val: unknown) => { store.set(key, val) },
      switchTab,
      showToast,
    })
    vi.stubGlobal('wx', { addPhoneCalendar })

    cacheMpTicketSnapshot('activity:t1', { code: '1234' })
    expect(readMpTicketSnapshot<{ code: string }>('activity:t1')).toEqual({ code: '1234' })

    const restore = boostMpScreenBrightness()
    expect(() => restore()).not.toThrow()

    await expect(addMpPhoneCalendar({ title: '无人机研学', startTimeSec: 1798200000, location: '东营展馆' })).resolves.toBe(true)
    expect(addPhoneCalendar).toHaveBeenCalledTimes(1)

    expect(typeof isMpSingleEntryPage()).toBe('boolean')
    goMpHome()
    expect(switchTab).toHaveBeenCalledWith({ url: '/pages/home/index' })
  })

  it('records, deduplicates, caps, groups, and clears browse history', () => {
    const store = new Map<string, unknown>()
    vi.stubGlobal('uni', {
      getStorageSync: (key: string) => store.get(key),
      setStorageSync: (key: string, val: unknown) => { store.set(key, val) },
      removeStorageSync: (key: string) => { store.delete(key) },
    })

    const now = Date.UTC(2026, 11, 25, 6, 0, 0) // 2026-12-25 14:00 Beijing
    recordBrowseHistory({ key: 'PRODUCT:1', kind: 'PRODUCT', title: '巡检机器人', url: '/p/1', viewedAt: now })
    recordBrowseHistory({ key: 'VIDEO:2', kind: 'VIDEO', title: '实测视频', url: '/v/2', viewedAt: now - 86_400_000 })
    recordBrowseHistory({ key: 'COURSE:3', kind: 'COURSE', title: '入门课', url: '/c/3', viewedAt: now - 5 * 86_400_000 })
    recordBrowseHistory({ key: 'PRODUCT:1', kind: 'PRODUCT', title: '巡检机器人Pro', url: '/p/1', viewedAt: now + 1000 })

    const items = readBrowseHistory()
    expect(items).toHaveLength(3)
    expect(items[0]?.title).toBe('巡检机器人Pro')
    expect(groupBrowseHistory(items, now).map((g) => g.label)).toEqual(['今天', '昨天', '更早'])

    for (let i = 0; i < 60; i++) {
      recordBrowseHistory({ key: `ITEM:${i}`, kind: 'PRODUCT', title: `商品${i}`, url: `/p/${i}`, viewedAt: now })
    }
    expect(readBrowseHistory()).toHaveLength(50)

    clearBrowseHistory()
    expect(readBrowseHistory()).toEqual([])
  })

  it('saves, loads, expires form drafts and clears only non-auth caches', () => {
    const store = new Map<string, unknown>()
    vi.stubGlobal('uni', {
      getStorageSync: (key: string) => store.get(key),
      setStorageSync: (key: string, val: unknown) => { store.set(key, val) },
      removeStorageSync: (key: string) => { store.delete(key) },
      getStorageInfoSync: () => ({ keys: Array.from(store.keys()), currentSize: 256, limitSize: 10240 }),
    })

    saveFormDraft('demand-publish', { address: '济南市高新区' })
    expect(loadFormDraft<{ address: string }>('demand-publish')).toEqual({ address: '济南市高新区' })
    expect(loadFormDraft('demand-publish', -1)).toBeNull()

    store.set('auth:token', 'keep-me')
    store.set('city:current', '370100')
    store.set('mp:ticket:t1', { ok: true })
    store.set('mp:browse:history', [])
    store.set('mp:discover:dismissed', ['d1'])
    store.set('mp:draft:k1', { savedAt: Date.now(), data: {} })
    store.set('mp:video:progress', {})

    expect(getMpStorageUsage()).toEqual({ currentSizeKB: 256, limitSizeKB: 10240, cacheKeyCount: 5 })
    expect(formatStorageSize(512)).toBe('512 KB')
    expect(formatStorageSize(2048)).toBe('2.0 MB')

    expect(clearMpNonAuthCaches()).toBe(5)
    expect(store.get('auth:token')).toBe('keep-me')
    expect(store.get('city:current')).toBe('370100')
    expect(store.has('mp:ticket:t1')).toBe(false)
    clearFormDraft('demand-publish')
  })
})

describe('platform adapter mp location and wechat auth', () => {
  it('uses wx.getFuzzyLocation by default without calling uni.getLocation, supports opt-in allowPrecise fallback, and stops on permission denial', async () => {
    const getFuzzyLocation = vi.fn(({ success }: { success: (res: { latitude: number; longitude: number }) => void }) => {
      success({ latitude: 36.65, longitude: 117.02 })
    })
    const getLocation = vi.fn()
    vi.stubGlobal('wx', { getFuzzyLocation })
    vi.stubGlobal('uni', { getLocation })

    await expect(requestMpLocation({ preferFuzzy: true })).resolves.toEqual({
      ok: true,
      point: { latitude: 36.65, longitude: 117.02 },
      source: 'fuzzy',
    })
    expect(getLocation).not.toHaveBeenCalled()

    // Default (allowPrecise: false) never falls back to undeclared uni.getLocation.
    getFuzzyLocation.mockImplementationOnce((_opts: unknown) => {
      const opts = _opts as { fail: (err: { errMsg: string }) => void }
      opts.fail({ errMsg: 'getFuzzyLocation:fail system error' })
    })
    await expect(requestMpLocation({ preferFuzzy: true })).resolves.toEqual({
      ok: false,
      reason: 'position_unavailable',
    })
    expect(getLocation).not.toHaveBeenCalled()

    // Explicit allowPrecise: true enables fallback to uni.getLocation.
    getFuzzyLocation.mockImplementationOnce((_opts: unknown) => {
      const opts = _opts as { fail: (err: { errMsg: string }) => void }
      opts.fail({ errMsg: 'getFuzzyLocation:fail system error' })
    })
    getLocation.mockImplementationOnce(({ success }: { success: (res: { latitude: number; longitude: number }) => void }) => {
      success({ latitude: 37.43, longitude: 118.67 })
    })
    await expect(requestMpLocation({ preferFuzzy: true, allowPrecise: true })).resolves.toEqual({
      ok: true,
      point: { latitude: 37.43, longitude: 118.67 },
      source: 'precise',
    })

    // Permission denial stops immediately even when allowPrecise is enabled.
    getFuzzyLocation.mockImplementationOnce((_opts: unknown) => {
      const opts = _opts as { fail: (err: { errMsg: string }) => void }
      opts.fail({ errMsg: 'getFuzzyLocation:fail auth deny' })
    })
    await expect(requestMpLocation({ preferFuzzy: true, allowPrecise: true })).resolves.toEqual({
      ok: false,
      reason: 'permission_denied',
    })
    expect(getLocation).toHaveBeenCalledTimes(1)
  })

  it('respects timeout in requestMpLocation', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('wx', { getFuzzyLocation: vi.fn() })
    vi.stubGlobal('uni', { getLocation: vi.fn() })

    const locating = requestMpLocation({ preferFuzzy: true, timeoutMs: 2000 })
    await vi.advanceTimersByTimeAsync(2000)
    await expect(locating).resolves.toEqual({ ok: false, reason: 'timeout' })
    vi.useRealTimers()
  })

  it('handles chooseMpLocation result and user cancel', async () => {
    const chooseLocation = vi.fn(({ success }: { success: (res: { name: string; address: string; latitude: number; longitude: number }) => void }) => {
      success({ name: ' 高新科技园 ', address: ' 济南市高新区 ', latitude: 36.68, longitude: 117.13 })
    })
    vi.stubGlobal('uni', { chooseLocation })

    await expect(chooseMpLocation()).resolves.toEqual({
      name: '高新科技园',
      address: '济南市高新区',
      latitude: 36.68,
      longitude: 117.13,
    })

    chooseLocation.mockImplementationOnce((_opts: unknown) => {
      const opts = _opts as { fail: (err: { errMsg: string }) => void }
      opts.fail({ errMsg: 'chooseLocation:fail cancel' })
    })
    await expect(chooseMpLocation()).resolves.toBeNull()
  })

  it('supports mp-weixin locateDeviceWithReason via wx.getFuzzyLocation and openNativeAuthorizeSettings fallback', async () => {
    const openSetting = vi.fn()
    const getLocation = vi.fn()
    const getFuzzyLocation = vi.fn(({ success }: { success: (res: { latitude: number; longitude: number }) => void }) => {
      success({ latitude: 36.65, longitude: 117.02 })
    })
    vi.stubGlobal('wx', { getFuzzyLocation })
    vi.stubGlobal('uni', {
      getAppBaseInfo: () => ({ uniPlatform: 'mp-weixin' }),
      getLocation,
      openSetting,
    })

    await expect(locateDeviceWithReason()).resolves.toEqual({
      ok: true,
      point: { latitude: 36.65, longitude: 117.02 },
    })
    expect(getFuzzyLocation).toHaveBeenCalledTimes(1)
    expect(getLocation).not.toHaveBeenCalled()
    expect(openNativeAuthorizeSettings()).toBe(true)
    expect(openSetting).toHaveBeenCalledTimes(1)
  })

  it('obtains WeChat login code and handles failure and timeout', async () => {
    const login = vi.fn(({ success }: { success: (res: { code: string }) => void }) => {
      success({ code: ' wx-code-123 ' })
    })
    vi.stubGlobal('uni', { login })

    await expect(obtainWechatLoginCode()).resolves.toBe('wx-code-123')

    login.mockImplementationOnce((_opts: unknown) => {
      const opts = _opts as { fail: () => void }
      opts.fail()
    })
    await expect(obtainWechatLoginCode()).rejects.toThrow('WECHAT_LOGIN_FAILED')

    vi.useFakeTimers()
    login.mockImplementationOnce(() => undefined)
    const pending = obtainWechatLoginCode(1500)
    const assertion = expect(pending).rejects.toThrow('WECHAT_LOGIN_TIMEOUT')
    await vi.advanceTimersByTimeAsync(1500)
    await assertion
    vi.useRealTimers()
  })

  it('parses WeChat getPhoneNumber events cleanly', () => {
    expect(parseWechatPhoneNumberEvent({ detail: { code: ' phone-code-9 ' } })).toEqual({
      ok: true,
      phoneCode: 'phone-code-9',
    })
    expect(parseWechatPhoneNumberEvent({ detail: { errMsg: 'getPhoneNumber:fail user deny' } })).toEqual({
      ok: false,
      reason: 'CANCELLED',
    })
    expect(parseWechatPhoneNumberEvent({ detail: { errMsg: 'getPhoneNumber:fail no permission' } })).toEqual({
      ok: false,
      reason: 'NO_PERMISSION',
    })
    expect(parseWechatPhoneNumberEvent({ detail: { errno: 1400001, errMsg: 'getPhoneNumber:fail' } })).toEqual({
      ok: false,
      reason: 'NO_PERMISSION',
    })
    expect(parseWechatPhoneNumberEvent({ detail: { errno: 104, errMsg: 'getPhoneNumber:fail privacy' } })).toEqual({
      ok: false,
      reason: 'CANCELLED',
    })
    expect(parseWechatPhoneNumberEvent({ detail: {} })).toEqual({
      ok: false,
      reason: 'NO_PERMISSION',
    })
  })

  it('wraps WeChat native privacy setting and contract APIs', async () => {
    const getPrivacySetting = vi.fn(({ success }: { success: (res: { needAuthorization: boolean; privacyContractName: string }) => void }) => {
      success({ needAuthorization: true, privacyContractName: '《汇智地空小程序隐私保护指引》' })
    })
    const openPrivacyContract = vi.fn(({ success }: { success: () => void }) => success())
    vi.stubGlobal('wx', { getPrivacySetting, openPrivacyContract })

    await expect(checkMpPrivacySetting()).resolves.toEqual({
      needAuthorization: true,
      privacyContractName: '《汇智地空小程序隐私保护指引》',
    })
    await expect(openMpPrivacyContract()).resolves.toBe(true)
  })

  it('wraps WeChat native chooseAddress for success, cancel, and auth denial', async () => {
    const chooseAddress = vi.fn(({ success }: { success: (res: Record<string, string>) => void }) => {
      success({
        userName: '张三',
        telNumber: '13800138000',
        provinceName: '山东省',
        cityName: '济南市',
        countyName: '高新区',
        detailInfo: '新宇路 1 号',
        postalCode: '250101',
      })
    })
    vi.stubGlobal('uni', { chooseAddress })

    await expect(chooseMpWechatAddress()).resolves.toEqual({
      recipientName: '张三',
      phone: '13800138000',
      provinceName: '山东省',
      cityName: '济南市',
      countyName: '高新区',
      detailInfo: '新宇路 1 号',
      postalCode: '250101',
    })

    chooseAddress.mockImplementationOnce((_opts: unknown) => {
      const opts = _opts as { fail: (err: { errMsg: string }) => void }
      opts.fail({ errMsg: 'chooseAddress:fail cancel' })
    })
    await expect(chooseMpWechatAddress()).resolves.toBeNull()

    chooseAddress.mockImplementationOnce((_opts: unknown) => {
      const opts = _opts as { fail: (err: { errMsg: string }) => void }
      opts.fail({ errMsg: 'chooseAddress:fail auth deny' })
    })
    await expect(chooseMpWechatAddress()).rejects.toThrow('ADDRESS_PERMISSION_DENIED')
  })

  it('maps WeChat authSetting and reads native permission states', async () => {
    expect(mapWechatAuthSetting(
      { 'scope.userLocation': true, 'scope.camera': false },
      true,
    )).toEqual({
      location: 'on',
      camera: 'off',
      notify: 'on',
    })

    const getSetting = vi.fn(({ success }: { success: (res: { authSetting: Record<string, boolean>; subscriptionsSetting: { mainSwitch: boolean } }) => void }) => {
      success({
        authSetting: { 'scope.userFuzzyLocation': true },
        subscriptionsSetting: { mainSwitch: false },
      })
    })
    vi.stubGlobal('uni', { getSetting })

    await expect(readWechatPermissionStates()).resolves.toEqual({
      location: 'on',
      camera: 'ask',
      notify: 'off',
    })
  })

  it('queues concurrent wx.onNeedPrivacyAuthorization prompts, resolves agree/disagree, and arbitrates hosts', async () => {
    let captured: ((resolve: (d: { buttonId?: string; event: 'agree' | 'disagree' }) => void, info?: { referrer?: string }) => void) | null = null
    vi.stubGlobal('wx', {
      onNeedPrivacyAuthorization: vi.fn((cb) => { captured = cb }),
      getPrivacySetting: vi.fn(({ success }: { success: (res: { needAuthorization: boolean; privacyContractName: string }) => void }) => {
        success({ needAuthorization: true, privacyContractName: '汇智地空小程序隐私保护指引' })
      }),
    })

    expect(installMpPrivacyAuthorizationListener()).toBe(true)
    expect(installMpPrivacyAuthorizationListener()).toBe(true)

    const first = vi.fn()
    const second = vi.fn()
    captured!(first, { referrer: 'getFuzzyLocation' })
    captured!(second, { referrer: 'chooseAddress' })
    expect(mpPrivacyPromptState.visible).toBe(true)
    expect(mpPrivacyPromptState.referrer).toBe('chooseAddress')

    agreeMpPrivacyAuthorization('mp-privacy-agree-btn')
    expect(mpPrivacyPromptState.visible).toBe(false)
    expect(first).toHaveBeenCalledWith({ buttonId: 'mp-privacy-agree-btn', event: 'agree' })
    expect(second).toHaveBeenCalledWith({ buttonId: 'mp-privacy-agree-btn', event: 'agree' })

    const third = vi.fn()
    captured!(third)
    expect(mpPrivacyPromptState.visible).toBe(true)
    disagreeMpPrivacyAuthorization()
    expect(mpPrivacyPromptState.visible).toBe(false)
    expect(third).toHaveBeenCalledWith({ event: 'disagree' })

    registerMpPrivacyHost('h1')
    registerMpPrivacyHost('h2')
    expect(isActiveMpPrivacyHost('h1')).toBe(false)
    expect(isActiveMpPrivacyHost('h2')).toBe(true)
    unregisterMpPrivacyHost('h2')
    expect(isActiveMpPrivacyHost('h1')).toBe(true)
  })
})
