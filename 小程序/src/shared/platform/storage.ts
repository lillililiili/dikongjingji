const SAFE_CACHE_PREFIXES = ['mp:ticket:', 'mp:browse:', 'mp:discover:', 'mp:draft:'] as const
const SAFE_CACHE_EXACT_KEYS = new Set<string>(['mp:video:progress'])

function isSafeCacheKey(key: string): boolean {
  if (SAFE_CACHE_EXACT_KEYS.has(key)) return true
  return SAFE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))
}

export interface MpStorageUsage {
  currentSizeKB: number
  limitSizeKB: number
  cacheKeyCount: number
}

export function getMpStorageUsage(): MpStorageUsage {
  try {
    if (typeof uni === 'undefined' || typeof uni.getStorageInfoSync !== 'function') {
      return { currentSizeKB: 0, limitSizeKB: 10240, cacheKeyCount: 0 }
    }
    const info = uni.getStorageInfoSync()
    const keys = Array.isArray(info?.keys) ? info.keys : []
    const cacheKeyCount = keys.filter((key) => isSafeCacheKey(key)).length
    return {
      currentSizeKB: typeof info?.currentSize === 'number' && Number.isFinite(info.currentSize) ? info.currentSize : 0,
      limitSizeKB: typeof info?.limitSize === 'number' && Number.isFinite(info.limitSize) ? info.limitSize : 10240,
      cacheKeyCount,
    }
  } catch {
    return { currentSizeKB: 0, limitSizeKB: 10240, cacheKeyCount: 0 }
  }
}

/**
 * Removes only temporary non-auth local caches (ticket offline snapshots, browse history,
 * dismissed discover IDs, form drafts, video progress). Preserves login tokens, city, onboarding,
 * and user settings.
 */
export function clearMpNonAuthCaches(): number {
  try {
    if (
      typeof uni === 'undefined'
      || typeof uni.getStorageInfoSync !== 'function'
      || typeof uni.removeStorageSync !== 'function'
    ) {
      return 0
    }
    const info = uni.getStorageInfoSync()
    const keys = Array.isArray(info?.keys) ? info.keys : []
    let removed = 0
    for (const key of keys) {
      if (isSafeCacheKey(key)) {
        uni.removeStorageSync(key)
        removed += 1
      }
    }
    return removed
  } catch {
    return 0
  }
}

export function formatStorageSize(kb: number): string {
  const safe = Number.isFinite(kb) && kb > 0 ? kb : 0
  if (safe < 1024) return `${Math.round(safe)} KB`
  return `${(safe / 1024).toFixed(1)} MB`
}
