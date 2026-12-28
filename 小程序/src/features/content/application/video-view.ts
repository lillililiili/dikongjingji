import { padTwo, toBeijingParts } from '../../../shared/time/beijing-time'

import type {
  ContentAuthorKind,
  ContentCommentReportReason,
  ContentRefType,
  ContentVideoOrientation,
} from '../domain/content'
import type { ContentRefView } from './content-refs'

// What the video pages print (boards Discover, VideoFeed, ContentVideo).

/** "3:12", "0:58", "1:02:05". */
export function formatVideoDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  return hours > 0 ? `${hours}:${padTwo(minutes)}:${padTwo(rest)}` : `${minutes}:${padTwo(rest)}`
}

/** "00:46" for the detail player's clock (board ContentVideo). */
export function formatPlayerClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  return `${padTwo(Math.floor(total / 60))}:${padTwo(total % 60)}`
}

/** "2380", "1.2万" (board VideoFeed). */
export function formatVideoCount(value: number): string {
  if (value >= 10000) return `${(value / 10000).toFixed(1).replace(/\.0$/, '')}万`
  return String(Math.max(0, Math.floor(value)))
}

/** The badge after @author in the stream: 商家 / 服务商 / 官方 (board VideoFeed). */
export const VIDEO_AUTHOR_BADGES: Record<ContentAuthorKind, string> = {
  MERCHANT: '商家',
  PROVIDER: '服务商',
  PLATFORM: '官方',
  USER: '用户',
}

/** The round avatar's colour: the board's orange for everyone (VideoFeed). */
export const VIDEO_AVATAR_COLOR = '#ff6a00'

export const REPORT_REASON_LABELS: Record<ContentCommentReportReason, string> = {
  AD_SPAM: '广告引流',
  ABUSE: '辱骂攻击',
  ILLEGAL: '违法违规',
  OTHER: '其他',
}

// The entry card above the caption (board VideoFeed): what kind of thing the video is tied to,
// with the board's icons.
const ENTRY_KINDS: Record<ContentRefType, { label: string; icon: string }> = {
  PRODUCT: { label: '关联商品', icon: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2' },
  INSPECTION_SERVICE: { label: '关联服务', icon: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6zM9 12l2 2 4-4' },
  PRO_SERVICE: { label: '关联服务', icon: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14' },
  ACTIVITY: { label: '关联活动', icon: 'M6 21V4M6 4h11l-2 4 2 4H6' },
  VENUE: { label: '关联场馆', icon: 'M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12zM12 11.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 1 0 0 5z' },
}

export interface VideoEntryView {
  kind: string
  icon: string
  // "编程机器人探索套装 ¥1,299 起", "园区综合巡检服务 · 按项目报价".
  text: string
  cta: string
  url: string
}

/** The stream's entry card, made from the first mention as its module reads it now. */
export function videoEntry(view: ContentRefView | null | undefined): VideoEntryView | null {
  if (!view) return null
  const kind = ENTRY_KINDS[view.type]
  let price = ''
  if (view.price) {
    const amount = `${view.price.amount}${view.price.unit}`
    price = /^¥/.test(view.price.amount) ? ` ${amount}` : ` · ${amount}`
  }
  return { kind: kind.label, icon: kind.icon, text: `${view.title}${price}`, cta: view.actionLabel, url: view.url }
}

/** "刚刚", "12 分钟前", "3 小时前", "11/02" — Beijing time. */
export function formatCommentTime(iso: string, now: Date = new Date()): string {
  const at = new Date(iso)
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60000)
  if (Number.isNaN(minutes)) return ''
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} 小时前`
  const parts = toBeijingParts(at)
  return `${padTwo(parts.month)}/${padTwo(parts.day)}`
}

/** The first character of a name for the round avatar. */
export function nameInitial(name: string): string {
  return Array.from(name.trim())[0] ?? '·'
}

/** "#编程机器人 #少儿编程". */
export function formatVideoTags(tags: readonly string[]): string {
  return tags.map((tag) => `#${tag}`).join(' ')
}

export interface VideoFeedMediaFit {
  videoObjectFit: 'contain' | 'cover'
  posterImageMode: 'aspectFit' | 'aspectFill'
}

/** Portrait clips fill the vertical stream; landscape clips fit width with top/bottom black bars. */
export function videoFeedMediaFit(orientation: ContentVideoOrientation): VideoFeedMediaFit {
  return orientation === 'LANDSCAPE'
    ? { videoObjectFit: 'contain', posterImageMode: 'aspectFit' }
    : { videoObjectFit: 'cover', posterImageMode: 'aspectFill' }
}

export const VIDEO_CAPTION_LINE_HEIGHT_PX = 20
export const VIDEO_CAPTION_COLLAPSED_LINES = 2
const VIDEO_CAPTION_OVERFLOW_TOLERANCE_PX = 4

/** True when a caption's full rendered height exceeds the 2-line collapsed box in VideoFeed. */
export function isVideoCaptionOverflow(
  measuredHeightPx: number,
  lineHeightPx: number = VIDEO_CAPTION_LINE_HEIGHT_PX,
  collapsedLines: number = VIDEO_CAPTION_COLLAPSED_LINES,
): boolean {
  if (!Number.isFinite(measuredHeightPx) || measuredHeightPx <= 0) return false
  return measuredHeightPx > lineHeightPx * collapsedLines + VIDEO_CAPTION_OVERFLOW_TOLERANCE_PX
}

export interface VideoTrackRect {
  left: number
  width: number
}

export interface VideoSeekTarget {
  ratio: number
  percent: number
  seconds: number
}

/** Maps a pointer X coordinate across a progress track into clamped ratio, percent and seconds. */
export function resolveVideoSeekTarget(
  clientX: number,
  rect: VideoTrackRect | null | undefined,
  durationSeconds: number,
): VideoSeekTarget | null {
  if (
    !rect
    || !Number.isFinite(clientX)
    || !Number.isFinite(rect.left)
    || !Number.isFinite(rect.width)
    || rect.width <= 0
    || !Number.isFinite(durationSeconds)
    || durationSeconds <= 0
  ) {
    return null
  }
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  return { ratio, percent: ratio * 100, seconds: ratio * durationSeconds }
}

/** Steps playback position by deltaSeconds (e.g. keyboard arrows), clamped to [0, durationSeconds]. */
export function stepVideoSeekTarget(
  currentSeconds: number,
  deltaSeconds: number,
  durationSeconds: number,
): VideoSeekTarget | null {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null
  const base = Number.isFinite(currentSeconds) ? currentSeconds : 0
  const delta = Number.isFinite(deltaSeconds) ? deltaSeconds : 0
  const seconds = Math.min(durationSeconds, Math.max(0, base + delta))
  const ratio = seconds / durationSeconds
  return { ratio, percent: (seconds * 100) / durationSeconds, seconds }
}

/** Extracts clientX from uni-app / DOM touch or mouse events. */
export function extractPointerClientX(event: unknown): number | null {
  if (typeof event !== 'object' || event === null) return null
  const candidate = event as {
    touches?: ArrayLike<{ clientX?: unknown; pageX?: unknown }>
    changedTouches?: ArrayLike<{ clientX?: unknown; pageX?: unknown }>
    clientX?: unknown
    detail?: { x?: unknown }
  }
  const touch = candidate.touches?.[0] ?? candidate.changedTouches?.[0]
  const raw = touch?.clientX ?? touch?.pageX ?? candidate.clientX ?? candidate.detail?.x
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null
}

export interface VideoSeekControllerOptions {
  canSeek(): boolean
  getDuration(): number
  readTrackRect(callback: (rect: VideoTrackRect | null) => void): void
  onPreview(target: VideoSeekTarget | null, active: boolean): void
  onCommit(target: VideoSeekTarget): void
}

export interface VideoSeekController {
  onTouchStart(event: unknown): void
  onTouchMove(event: unknown): void
  onTouchEnd(event: unknown): void
  onTouchCancel(): void
  onMouseDown(event: unknown): void
  reset(): void
}

/** Pointer-agnostic tap & drag scrub controller supporting both sync (H5) and async (uni) track measurement. */
export function createVideoSeekController(options: VideoSeekControllerOptions): VideoSeekController {
  let generation = 0
  let active = false
  let released = false
  let lastX: number | null = null
  let trackRect: VideoTrackRect | null = null
  let lastTouchAt = 0
  let detachMouse: (() => void) | null = null

  function cleanupMouse(): void {
    if (detachMouse) {
      detachMouse()
      detachMouse = null
    }
  }

  function reset(): void {
    generation += 1
    active = false
    released = false
    lastX = null
    trackRect = null
    cleanupMouse()
    options.onPreview(null, false)
  }

  function finish(clientX: number | null): void {
    if (!active) return
    if (clientX !== null) lastX = clientX
    released = true
    cleanupMouse()
    if (!trackRect) return
    const target = lastX !== null ? resolveVideoSeekTarget(lastX, trackRect, options.getDuration()) : null
    active = false
    released = false
    lastX = null
    trackRect = null
    options.onPreview(null, false)
    if (target && options.canSeek()) options.onCommit(target)
  }

  function move(clientX: number | null): void {
    if (!active || released || clientX === null) return
    lastX = clientX
    if (trackRect) options.onPreview(resolveVideoSeekTarget(clientX, trackRect, options.getDuration()), true)
  }

  function begin(clientX: number): void {
    if (!options.canSeek() || options.getDuration() <= 0) return
    cleanupMouse()
    const requested = ++generation
    active = true
    released = false
    lastX = clientX
    trackRect = null
    options.onPreview(null, true)
    options.readTrackRect((rect) => {
      if (requested !== generation || !active) return
      if (!rect || rect.width <= 0) {
        reset()
        return
      }
      trackRect = rect
      if (released) {
        finish(lastX)
        return
      }
      if (lastX !== null) options.onPreview(resolveVideoSeekTarget(lastX, rect, options.getDuration()), true)
    })
  }

  return {
    onTouchStart(event) {
      lastTouchAt = Date.now()
      const x = extractPointerClientX(event)
      if (x !== null) begin(x)
    },
    onTouchMove(event) {
      lastTouchAt = Date.now()
      move(extractPointerClientX(event))
    },
    onTouchEnd(event) {
      lastTouchAt = Date.now()
      finish(extractPointerClientX(event))
    },
    onTouchCancel() {
      lastTouchAt = Date.now()
      reset()
    },
    onMouseDown(event) {
      if (Date.now() - lastTouchAt < 500) return
      if (typeof event === 'object' && event !== null && typeof (event as { button?: unknown }).button === 'number'
        && (event as { button: number }).button !== 0) return
      const x = extractPointerClientX(event)
      if (x === null) return
      begin(x)
      if (!active || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
      const onMove = (moveEvent: MouseEvent) => move(extractPointerClientX(moveEvent))
      const onUp = (upEvent: MouseEvent) => finish(extractPointerClientX(upEvent))
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
      detachMouse = () => {
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
    },
    reset,
  }
}
