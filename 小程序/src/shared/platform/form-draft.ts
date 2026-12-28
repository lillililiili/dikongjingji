const DRAFT_PREFIX = 'mp:draft:'
const DEFAULT_MAX_AGE_MS = 7 * 86_400_000

interface StoredDraft<T> {
  savedAt: number
  data: T
}

export function saveFormDraft<T>(key: string, data: T): void {
  const trimmed = key.trim()
  if (!trimmed) return
  try {
    if (typeof uni !== 'undefined' && typeof uni.setStorageSync === 'function') {
      const payload: StoredDraft<T> = { savedAt: Date.now(), data }
      uni.setStorageSync(`${DRAFT_PREFIX}${trimmed}`, payload)
    }
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadFormDraft<T>(key: string, maxAgeMs = DEFAULT_MAX_AGE_MS): T | null {
  const trimmed = key.trim()
  if (!trimmed) return null
  try {
    if (typeof uni === 'undefined' || typeof uni.getStorageSync !== 'function') return null
    const raw = uni.getStorageSync(`${DRAFT_PREFIX}${trimmed}`) as StoredDraft<T> | undefined
    if (!raw || typeof raw !== 'object' || typeof raw.savedAt !== 'number' || !('data' in raw)) {
      return null
    }
    if (Date.now() - raw.savedAt > maxAgeMs) {
      clearFormDraft(trimmed)
      return null
    }
    return raw.data
  } catch {
    return null
  }
}

export function clearFormDraft(key: string): void {
  const trimmed = key.trim()
  if (!trimmed) return
  try {
    if (typeof uni !== 'undefined' && typeof uni.removeStorageSync === 'function') {
      uni.removeStorageSync(`${DRAFT_PREFIX}${trimmed}`)
    }
  } catch {
    // Ignore storage errors.
  }
}
