export const ROOT_TAB_PATHS = new Set<string>([
  '/pages/home/index',
  '/pages/discover/index',
  '/pages/message/index',
  '/pages/cart/index',
  '/pages/mine/index',
])

export type SafeNavigateMode = 'switchTab' | 'redirectTo' | 'navigateTo'

export interface SafeNavigateOptions {
  maxStackDepth?: number
}

function splitUrl(url: string): { pathOnly: string; normalizedUrl: string } {
  const trimmed = url.trim()
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  const qIndex = withSlash.indexOf('?')
  const pathOnly = qIndex >= 0 ? withSlash.slice(0, qIndex) : withSlash
  return { pathOnly, normalizedUrl: withSlash }
}

/**
 * Maps legacy main-package routes that moved into subpackages (`subpkg/mine/*`,
 * `subpkg/cart/checkout`, `subpkg/message/notice`) while preserving query strings.
 */
export function normalizeMpRouteUrl(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) return url
  const { pathOnly, normalizedUrl } = splitUrl(trimmed)
  const query = normalizedUrl.slice(pathOnly.length)
  if (pathOnly === '/pages/cart/checkout') {
    return `/subpkg/cart/checkout${query}`
  }
  if (pathOnly === '/pages/message/notice') {
    return `/subpkg/message/notice${query}`
  }
  if (pathOnly.startsWith('/pages/mine/') && pathOnly !== '/pages/mine/index') {
    return `/subpkg/mine/${pathOnly.slice('/pages/mine/'.length)}${query}`
  }
  return url
}

export function safeNavigateTo(
  url: string,
  options: SafeNavigateOptions = {},
): Promise<SafeNavigateMode> {
  const { pathOnly, normalizedUrl } = splitUrl(normalizeMpRouteUrl(url))

  if (ROOT_TAB_PATHS.has(pathOnly)) {
    return new Promise((resolve) => {
      uni.switchTab({
        url: pathOnly,
        complete: () => resolve('switchTab'),
      })
    })
  }

  const maxStackDepth = options.maxStackDepth ?? 9
  const stackDepth = typeof getCurrentPages === 'function' ? getCurrentPages().length : 0

  if (stackDepth >= maxStackDepth) {
    return new Promise((resolve) => {
      uni.redirectTo({
        url: normalizedUrl,
        complete: () => resolve('redirectTo'),
      })
    })
  }

  return new Promise((resolve) => {
    uni.navigateTo({
      url: normalizedUrl,
      complete: () => resolve('navigateTo'),
    })
  })
}

let interceptorInstalled = false

/**
 * Installs global uni navigation interceptors on MP-WEIXIN so legacy moved routes resolve
 * to their subpackage paths, root tab URLs always use switchTab, and deep chains (> 9 pages)
 * degrade cleanly to redirectTo before hitting WeChat's 10-layer page stack limit.
 */
export function installMpSafeNavigation(options: SafeNavigateOptions = {}): boolean {
  if (interceptorInstalled) return false
  if (typeof uni === 'undefined' || typeof uni.addInterceptor !== 'function') return false
  const maxStackDepth = options.maxStackDepth ?? 9
  uni.addInterceptor('navigateTo', {
    invoke(args: { url?: string }) {
      const rawUrl = typeof args?.url === 'string' ? args.url : ''
      if (!rawUrl) return true
      const mapped = normalizeMpRouteUrl(rawUrl)
      if (mapped !== rawUrl) {
        args.url = mapped
      }
      const { pathOnly, normalizedUrl } = splitUrl(mapped)
      if (ROOT_TAB_PATHS.has(pathOnly)) {
        uni.switchTab({ url: pathOnly })
        return false
      }
      const stackDepth = typeof getCurrentPages === 'function' ? getCurrentPages().length : 0
      if (stackDepth >= maxStackDepth) {
        uni.redirectTo({ url: normalizedUrl })
        return false
      }
      return true
    },
  })
  for (const method of ['redirectTo', 'reLaunch'] as const) {
    uni.addInterceptor(method, {
      invoke(args: { url?: string }) {
        const rawUrl = typeof args?.url === 'string' ? args.url : ''
        if (!rawUrl) return true
        const mapped = normalizeMpRouteUrl(rawUrl)
        if (mapped !== rawUrl) {
          args.url = mapped
        }
        return true
      },
    })
  }
  interceptorInstalled = true
  return true
}

export function resetMpSafeNavigationForTests(): void {
  interceptorInstalled = false
}

type WeixinUnloadApi = {
  enableAlertBeforeUnload?: (options: { message: string }) => void
  disableAlertBeforeUnload?: () => void
}

function getUnloadApi(): WeixinUnloadApi | null {
  const g = globalThis as unknown as { wx?: WeixinUnloadApi }
  if (g.wx) return g.wx
  if (typeof uni !== 'undefined') return uni as unknown as WeixinUnloadApi
  return null
}

/**
 * Enables or disables WeChat's native confirmation dialog before leaving an unsaved page.
 */
export function setMpUnloadAlert(enabled: boolean, message = '当前表单尚未提交，确定离开吗？'): boolean {
  const api = getUnloadApi()
  if (!api) return false
  try {
    if (enabled && typeof api.enableAlertBeforeUnload === 'function') {
      api.enableAlertBeforeUnload({ message })
      return true
    }
    if (!enabled && typeof api.disableAlertBeforeUnload === 'function') {
      api.disableAlertBeforeUnload()
      return true
    }
  } catch {
    // Ignore on unsupported runtimes.
  }
  return false
}

export interface OpenMpLocationInput {
  latitude: number
  longitude: number
  name?: string
  address?: string
}

export function openMpLocation(place: OpenMpLocationInput): Promise<boolean> {
  if (typeof uni === 'undefined' || typeof uni.openLocation !== 'function') {
    return Promise.resolve(false)
  }
  return new Promise((resolve) => {
    uni.openLocation({
      latitude: place.latitude,
      longitude: place.longitude,
      name: place.name,
      address: place.address,
      success: () => resolve(true),
      fail: () => resolve(false),
    })
  })
}

export function openMpSetting(): Promise<boolean> {
  if (typeof uni === 'undefined' || typeof uni.openSetting !== 'function') {
    return Promise.resolve(false)
  }
  return new Promise((resolve) => {
    uni.openSetting({
      success: () => resolve(true),
      fail: () => resolve(false),
    })
  })
}

export function isMpSingleEntryPage(): boolean {
  let single = false
  // #ifdef MP-WEIXIN
  single = typeof getCurrentPages === 'function' && getCurrentPages().length <= 1
  // #endif
  return single
}

export function goMpHome(): void {
  if (typeof uni !== 'undefined' && typeof uni.switchTab === 'function') {
    uni.switchTab({ url: '/pages/home/index' })
  }
}
