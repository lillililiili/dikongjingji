export interface RuntimeWindowInfo {
  statusBarHeight?: number
  windowWidth?: number
  windowHeight?: number
  screenHeight?: number
  safeArea?: { bottom: number }
  safeAreaInsets?: { bottom?: number }
}

export interface RuntimeDeviceInfo {
  platform?: string
  model?: string
  system?: string
  brand?: string
}

export interface RuntimeAppBaseInfo {
  uniPlatform?: string
  host?: string
  language?: string
  SDKVersion?: string
}

export interface RuntimePlatformInfo {
  platform?: string
  uniPlatform?: string
  model?: string
}

type UniRuntimeApi = {
  getWindowInfo?: () => RuntimeWindowInfo
  getDeviceInfo?: () => RuntimeDeviceInfo
  getAppBaseInfo?: () => RuntimeAppBaseInfo
  getSystemInfoSync?: () => RuntimeWindowInfo & RuntimeDeviceInfo & RuntimeAppBaseInfo
}

function getUniRuntime(): UniRuntimeApi | null {
  return typeof uni !== 'undefined' ? (uni as unknown as UniRuntimeApi) : null
}

function safeCall<T>(fn: (() => T) | undefined): T | null {
  if (typeof fn !== 'function') return null
  try {
    return fn() ?? null
  } catch {
    return null
  }
}

function compileTimeUniPlatform(): string | undefined {
  let value: string | undefined
  // #ifdef MP-WEIXIN
  value = 'mp-weixin'
  // #endif
  // #ifdef APP-PLUS
  value = 'app'
  // #endif
  // #ifdef H5
  value = 'web'
  // #endif
  return value
}

export function isMpWeixin(): boolean {
  let match = false
  // #ifdef MP-WEIXIN
  match = true
  // #endif
  return match
}

export function isAppPlus(): boolean {
  let match = false
  // #ifdef APP-PLUS
  match = true
  // #endif
  return match
}

export function isH5(): boolean {
  let match = false
  // #ifdef H5
  match = true
  // #endif
  return match
}

export function readWindowInfo(): RuntimeWindowInfo {
  const runtime = getUniRuntime()
  if (!runtime) return {}
  return safeCall(runtime.getWindowInfo) ?? safeCall(runtime.getSystemInfoSync) ?? {}
}

export function readDeviceInfo(): RuntimeDeviceInfo {
  const runtime = getUniRuntime()
  if (!runtime) return {}
  return safeCall(runtime.getDeviceInfo) ?? safeCall(runtime.getSystemInfoSync) ?? {}
}

export function readAppBaseInfo(): RuntimeAppBaseInfo {
  const runtime = getUniRuntime()
  if (!runtime) return {}
  const base = safeCall(runtime.getAppBaseInfo) ?? safeCall(runtime.getSystemInfoSync) ?? {}
  if (base.uniPlatform) return base
  const fallbackPlatform = compileTimeUniPlatform()
  return fallbackPlatform ? { ...base, uniPlatform: fallbackPlatform } : base
}

export function readRuntimePlatform(): RuntimePlatformInfo {
  const runtime = getUniRuntime()
  if (!runtime) return { uniPlatform: compileTimeUniPlatform() }

  const dev = safeCall(runtime.getDeviceInfo)
  const base = safeCall(runtime.getAppBaseInfo)

  if (dev || base) {
    const fallbackPlatform = base?.uniPlatform ? undefined : compileTimeUniPlatform()
    return {
      platform: dev?.platform,
      model: dev?.model,
      uniPlatform: base?.uniPlatform ?? fallbackPlatform,
    }
  }

  const sys = safeCall(runtime.getSystemInfoSync)
  const fallbackPlatform = sys?.uniPlatform ? undefined : compileTimeUniPlatform()
  return {
    platform: sys?.platform,
    model: sys?.model,
    uniPlatform: sys?.uniPlatform ?? fallbackPlatform,
  }
}
