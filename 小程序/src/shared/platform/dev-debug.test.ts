import { afterEach, describe, expect, it, vi } from 'vitest'

import { ensureMpDevelopDebugForIpApi, isRawIpApiBaseUrl } from './dev-debug'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('isRawIpApiBaseUrl', () => {
  it('detects IPv4 HTTP/HTTPS API URLs with or without port/path', () => {
    expect(isRawIpApiBaseUrl('https://47.105.112.199:8443')).toBe(true)
    expect(isRawIpApiBaseUrl('http://192.168.1.10/api')).toBe(true)
    expect(isRawIpApiBaseUrl('https://api.example.com')).toBe(false)
    expect(isRawIpApiBaseUrl('https://999.1.1.1:8443')).toBe(false)
    expect(isRawIpApiBaseUrl('')).toBe(false)
  })
})

describe('ensureMpDevelopDebugForIpApi', () => {
  it('enables debug mode on real-phone develop preview with raw IP backend', () => {
    const setEnableDebug = vi.fn()
    vi.stubGlobal('wx', {
      setEnableDebug,
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
      getDeviceInfo: () => ({ platform: 'android' }),
      getAppBaseInfo: () => ({ enableDebug: false }),
    })

    expect(ensureMpDevelopDebugForIpApi('https://47.105.112.199:8443')).toBe(true)
    expect(setEnableDebug).toHaveBeenCalledTimes(1)
    expect(setEnableDebug).toHaveBeenCalledWith({ enableDebug: true })
  })

  it.each(['trial', 'release'])('skips when envVersion is %s', (envVersion) => {
    const setEnableDebug = vi.fn()
    vi.stubGlobal('wx', {
      setEnableDebug,
      getAccountInfoSync: () => ({ miniProgram: { envVersion } }),
      getDeviceInfo: () => ({ platform: 'android' }),
      getAppBaseInfo: () => ({ enableDebug: false }),
    })

    expect(ensureMpDevelopDebugForIpApi('https://47.105.112.199:8443')).toBe(false)
    expect(setEnableDebug).not.toHaveBeenCalled()
  })

  it('skips in PC DevTools simulator', () => {
    const setEnableDebug = vi.fn()
    vi.stubGlobal('wx', {
      setEnableDebug,
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
      getDeviceInfo: () => ({ platform: 'devtools' }),
      getAppBaseInfo: () => ({ enableDebug: false }),
    })

    expect(ensureMpDevelopDebugForIpApi('https://47.105.112.199:8443')).toBe(false)
    expect(setEnableDebug).not.toHaveBeenCalled()
  })

  it('skips when enableDebug is already true', () => {
    const setEnableDebug = vi.fn()
    vi.stubGlobal('wx', {
      setEnableDebug,
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
      getDeviceInfo: () => ({ platform: 'ios' }),
      getAppBaseInfo: () => ({ enableDebug: true }),
    })

    expect(ensureMpDevelopDebugForIpApi('https://47.105.112.199:8443')).toBe(false)
    expect(setEnableDebug).not.toHaveBeenCalled()
  })

  it('skips when apiBaseUrl uses a normal domain name', () => {
    const setEnableDebug = vi.fn()
    vi.stubGlobal('wx', {
      setEnableDebug,
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
      getDeviceInfo: () => ({ platform: 'android' }),
      getAppBaseInfo: () => ({ enableDebug: false }),
    })

    expect(ensureMpDevelopDebugForIpApi('https://api.example.com')).toBe(false)
    expect(setEnableDebug).not.toHaveBeenCalled()
  })
})
