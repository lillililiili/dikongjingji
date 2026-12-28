const BROWSE_HISTORY_KEY = 'mp:browse:history'
const MAX_HISTORY_ITEMS = 50

export type BrowseHistoryKind =
  | 'PRODUCT'
  | 'SERVICE'
  | 'ACTIVITY'
  | 'VENUE'
  | 'COURSE'
  | 'ARTICLE'
  | 'VIDEO'

export interface BrowseHistoryItem {
  key: string
  kind: BrowseHistoryKind
  title: string
  subtitle?: string
  imageUrl?: string
  url: string
  viewedAt: number
}

export const BROWSE_HISTORY_KIND_LABELS: Record<BrowseHistoryKind, string> = {
  PRODUCT: '商品',
  SERVICE: '服务',
  ACTIVITY: '活动',
  VENUE: '场馆',
  COURSE: '课程',
  ARTICLE: '资讯',
  VIDEO: '视频',
}

export function readBrowseHistory(): BrowseHistoryItem[] {
  try {
    if (typeof uni === 'undefined' || typeof uni.getStorageSync !== 'function') return []
    const raw = uni.getStorageSync(BROWSE_HISTORY_KEY)
    if (!Array.isArray(raw)) return []
    return raw.filter((item): item is BrowseHistoryItem => (
      Boolean(item)
      && typeof item === 'object'
      && typeof (item as BrowseHistoryItem).key === 'string'
      && typeof (item as BrowseHistoryItem).title === 'string'
      && typeof (item as BrowseHistoryItem).url === 'string'
      && typeof (item as BrowseHistoryItem).kind === 'string'
      && typeof (item as BrowseHistoryItem).viewedAt === 'number'
    ))
  } catch {
    return []
  }
}

export function recordBrowseHistory(
  entry: Omit<BrowseHistoryItem, 'viewedAt'> & { viewedAt?: number },
): void {
  const key = entry.key.trim()
  const title = entry.title.trim()
  const url = entry.url.trim()
  if (!key || !title || !url) return
  const nextItem: BrowseHistoryItem = {
    key,
    kind: entry.kind,
    title,
    ...(entry.subtitle ? { subtitle: entry.subtitle.trim() } : {}),
    ...(entry.imageUrl ? { imageUrl: entry.imageUrl } : {}),
    url,
    viewedAt: entry.viewedAt ?? Date.now(),
  }
  const existing = readBrowseHistory().filter((item) => item.key !== key)
  const next = [nextItem, ...existing].slice(0, MAX_HISTORY_ITEMS)
  try {
    if (typeof uni !== 'undefined' && typeof uni.setStorageSync === 'function') {
      uni.setStorageSync(BROWSE_HISTORY_KEY, next)
    }
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearBrowseHistory(): void {
  try {
    if (typeof uni !== 'undefined' && typeof uni.removeStorageSync === 'function') {
      uni.removeStorageSync(BROWSE_HISTORY_KEY)
    } else if (typeof uni !== 'undefined' && typeof uni.setStorageSync === 'function') {
      uni.setStorageSync(BROWSE_HISTORY_KEY, [])
    }
  } catch {
    // Ignore storage errors.
  }
}

function beijingDayKey(ms: number): string {
  const d = new Date(ms + 8 * 3600_000)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

export function groupBrowseHistory(
  items: BrowseHistoryItem[],
  nowMs = Date.now(),
): Array<{ label: string; items: BrowseHistoryItem[] }> {
  const todayKey = beijingDayKey(nowMs)
  const yesterdayKey = beijingDayKey(nowMs - 86_400_000)
  const today: BrowseHistoryItem[] = []
  const yesterday: BrowseHistoryItem[] = []
  const earlier: BrowseHistoryItem[] = []

  for (const item of items) {
    const key = beijingDayKey(item.viewedAt)
    if (key === todayKey) today.push(item)
    else if (key === yesterdayKey) yesterday.push(item)
    else earlier.push(item)
  }

  const groups: Array<{ label: string; items: BrowseHistoryItem[] }> = []
  if (today.length) groups.push({ label: '今天', items: today })
  if (yesterday.length) groups.push({ label: '昨天', items: yesterday })
  if (earlier.length) groups.push({ label: '更早', items: earlier })
  return groups
}
