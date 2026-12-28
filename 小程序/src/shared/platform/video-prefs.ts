const WIFI_ONLY_KEY = 'mp:video:wifi-only-autoplay'
const PROGRESS_KEY = 'mp:video:progress'
const DISMISSED_KEY = 'mp:discover:dismissed'
const MAX_PROGRESS_ENTRIES = 50
const MAX_DISMISSED_ENTRIES = 100

let cellularNotifiedInSession = false

export interface CellularNetworkCheck {
  isCellular: boolean
  networkType: string
}

export function resetMpCellularNoticeForTest(): void {
  cellularNotifiedInSession = false
}

/**
 * Checks whether the device is on a cellular network and shows a gentle one-time toast per session.
 */
export function checkMpCellularVideoNotice(): Promise<CellularNetworkCheck> {
  if (typeof uni === 'undefined' || typeof uni.getNetworkType !== 'function') {
    return Promise.resolve({ isCellular: false, networkType: 'unknown' })
  }
  return new Promise((resolve) => {
    uni.getNetworkType({
      success: (res) => {
        const networkType = String(res?.networkType ?? 'unknown').toLowerCase()
        const isCellular = networkType === '2g' || networkType === '3g' || networkType === '4g' || networkType === '5g'
        if (isCellular && !cellularNotifiedInSession && typeof uni.showToast === 'function') {
          cellularNotifiedInSession = true
          uni.showToast({ title: '当前使用移动网络，播放将消耗流量', icon: 'none', duration: 2200 })
        }
        resolve({ isCellular, networkType })
      },
      fail: () => resolve({ isCellular: false, networkType: 'unknown' }),
    })
  })
}

export function isWifiOnlyAutoplay(): boolean {
  try {
    return typeof uni !== 'undefined' && typeof uni.getStorageSync === 'function'
      ? uni.getStorageSync(WIFI_ONLY_KEY) === true
      : false
  } catch {
    return false
  }
}

export function setWifiOnlyAutoplay(enabled: boolean): void {
  try {
    if (typeof uni !== 'undefined' && typeof uni.setStorageSync === 'function') {
      uni.setStorageSync(WIFI_ONLY_KEY, Boolean(enabled))
    }
  } catch {
    // Ignore storage quota errors.
  }
}

type ProgressEntry = { at: number; updatedAt: number }
type ProgressMap = Record<string, ProgressEntry>

function loadProgressMap(): ProgressMap {
  try {
    if (typeof uni === 'undefined' || typeof uni.getStorageSync !== 'function') return {}
    const raw = uni.getStorageSync(PROGRESS_KEY)
    if (!raw || typeof raw !== 'object') return {}
    return raw as ProgressMap
  } catch {
    return {}
  }
}

function writeProgressMap(map: ProgressMap): void {
  try {
    if (typeof uni !== 'undefined' && typeof uni.setStorageSync === 'function') {
      uni.setStorageSync(PROGRESS_KEY, map)
    }
  } catch {
    // Ignore storage quota errors.
  }
}

/**
 * Persists playback progress for videos/lessons >= 60s (bounded LRU of 50 entries).
 * Clears the entry when the user has essentially finished playback.
 */
export function saveVideoPlaybackPosition(id: string, seconds: number, duration: number): void {
  const key = id.trim()
  if (!key || !Number.isFinite(duration) || duration < 60 || !Number.isFinite(seconds)) return
  const map = loadProgressMap()
  if (seconds >= duration - 5) {
    if (key in map) {
      delete map[key]
      writeProgressMap(map)
    }
    return
  }
  if (seconds < 5) return
  map[key] = { at: Math.floor(seconds), updatedAt: Date.now() }
  const keys = Object.keys(map)
  if (keys.length > MAX_PROGRESS_ENTRIES) {
    keys.sort((a, b) => (map[a]?.updatedAt ?? 0) - (map[b]?.updatedAt ?? 0))
    for (const oldKey of keys.slice(0, keys.length - MAX_PROGRESS_ENTRIES)) {
      delete map[oldKey]
    }
  }
  writeProgressMap(map)
}

export function readVideoPlaybackPosition(id: string): number {
  const key = id.trim()
  if (!key) return 0
  const entry = loadProgressMap()[key]
  return entry && typeof entry.at === 'number' && Number.isFinite(entry.at) && entry.at >= 5 ? entry.at : 0
}

export function readDismissedDiscoverIds(): string[] {
  try {
    if (typeof uni === 'undefined' || typeof uni.getStorageSync !== 'function') return []
    const raw = uni.getStorageSync(DISMISSED_KEY)
    return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string' && Boolean(item)) : []
  } catch {
    return []
  }
}

export function dismissDiscoverCard(id: string): string[] {
  const key = id.trim()
  const current = readDismissedDiscoverIds()
  if (!key) return current
  const next = [key, ...current.filter((item) => item !== key)].slice(0, MAX_DISMISSED_ENTRIES)
  try {
    if (typeof uni !== 'undefined' && typeof uni.setStorageSync === 'function') {
      uni.setStorageSync(DISMISSED_KEY, next)
    }
  } catch {
    // Ignore storage quota errors.
  }
  return next
}
