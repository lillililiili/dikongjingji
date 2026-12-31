<script lang="ts">
import type renderer from './android-feed-video'

// Keep the view-layer module separate from the service script for vue-tsc.
declare module '@vue/runtime-core' {
  interface ComponentCustomProperties {
    feedVideo: typeof renderer.methods
  }
}
</script>

<script setup lang="ts">
import { rememberVideo } from '../../application/discover-video-entry'
import { onHide, onShow } from '@dcloudio/uni-app'
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { usePresenceVideoKeepAlive } from '@/app-shell/presence/use-presence-video-keepalive'
import { buildShareLink } from '@/shared/share/share-link'
import LineIcon from '@/shared/ui/LineIcon.vue'

import { resolveContentRefs } from '../../application/content-refs'
import {
  createCommentSheet,
  createVideoFeedSession,
  currentVideo,
  emptyCommentSheet,
  emptyVideoFeed,
  loginVideoId,
  takePendingCommentDraft,
  type CommentSheetState,
  type VideoFeedState,
} from '../../application/video-feed-session'
import {
  VIDEO_AUTHOR_BADGES,
  VIDEO_AVATAR_COLOR,
  VIDEO_CAPTION_LINE_HEIGHT_PX,
  createVideoSeekController,
  formatPlayerClock,
  formatVideoCount,
  formatVideoTags,
  isVideoCaptionOverflow,
  stepVideoSeekTarget,
  videoEntry,
  videoFeedMediaFit,
  type VideoEntryView,
  type VideoSeekTarget,
  type VideoTrackRect,
} from '../../application/video-view'
import { contentLinkedApis } from '../../data/content-linked-apis'
import type { ContentVideoApi } from '../../data/content-video-api'
import type { ContentVideo, ContentVideoFeed } from '../../domain/content'
import { buildContentVideoUrl, buildPersonalAuthorUrl, videoAuthorHome } from '../../navigation/content-routes'
import { buildDiscoverSearchUrl } from '../../../search/navigation/search-routes'
import PersonalFollow from '../shared/PersonalFollow.vue'
import AuthorAvatar from '../shared/AuthorAvatar.vue'
import type { InlineCommand } from './android-feed-video'
import VideoCommentSheet from './VideoCommentSheet.vue'
import VideoShareSheet from './VideoShareSheet.vue'
import type { VideoShareTarget } from './video-share-runtime'

// The vertical stream (board VideoFeed): swipe up or down to switch videos, tap to pause, 静音;
// on the side the author with 关注, 点赞, 评论 and 分享;
// at the bottom the author, the caption and the video's entry (its first mention, read from its own
// module). 关注 / 推荐 switch the stream; the search icon opens the search page. The board's 收藏 is not
// in this step.
const props = defineProps<{
  cityCode: string
  startVideoId: string | null
  feed: ContentVideoFeed
  api: ContentVideoApi
  getAccessToken: () => string | null
  createKey: () => string
}>()

const emit = defineEmits<{
  back: []
  open: [url: string]
  // A write needs a login; the page comes back to this video and stream.
  login: [videoId: string | null, feed: ContentVideoFeed]
}>()

const PLAYER_ID = 'content-video-feed-player'
// The App-Plus native video surface sits above WebView controls and intercepts their touches.
let inlineAndroid = false
// #ifdef APP-PLUS
inlineAndroid = typeof plus !== 'undefined' && plus.os.name === 'Android'
// #endif
let expandInPage = inlineAndroid
// #ifdef H5
expandInPage = true
// #endif
const inlineCommand = ref<InlineCommand>()
let commandId = 0
const instance = getCurrentInstance()
const state = ref<VideoFeedState>(emptyVideoFeed(props.feed, props.cityCode, props.startVideoId))
const comments = ref<CommentSheetState | null>(null)
const commentDraft = ref('')
const playing = ref(false)
const frameReady = ref(false)
const playbackFailed = ref(false)
usePresenceVideoKeepAlive('video-feed', () => playing.value && !playbackFailed.value)
const muted = ref(false)
const progress = ref(0)
const currentTime = ref(0)
const mediaDuration = ref(0)
const seeking = ref(false)
const seekPreview = ref<VideoSeekTarget | null>(null)
const shareTarget = ref<VideoShareTarget | null>(null)
const captionExpanded = ref(false)
const captionOverflow = ref(false)
const trackOffsetY = ref(0)
const trackAnimating = ref(false)
let unmounted = false
let pausedByUser = false
let refreshOnReturn = false
let seekingUntil = 0
let trackAnimTimer: ReturnType<typeof setTimeout> | null = null
let entryLoadTimer: ReturnType<typeof setTimeout> | null = null
let preloadAbort: AbortController | null = null
const warmedVideoUrls = new Set<string>()
const refEntryCache = new Map<string, VideoEntryView | null>()
// The entry card of each video, read once from its module (undefined while reading, null: none).
const entries = ref<Record<string, VideoEntryView | null>>({})

function notify(message: string): void {
  uni.showToast({ title: message, icon: 'none' })
}

function askLogin(): void {
  emit('login', loginVideoId(state.value), state.value.feed)
}

const session = createVideoFeedSession({
  api: props.api,
  getAccessToken: props.getAccessToken,
  getState: () => state.value,
  setState: (next) => { state.value = next },
  onLoginRequired: askLogin,
  notify,
})

const sheet = createCommentSheet({
  api: props.api,
  getAccessToken: props.getAccessToken,
  getState: () => comments.value ?? emptyCommentSheet(''),
  setState: (next) => { if (comments.value) comments.value = next },
  createKey: props.createKey,
  onLoginRequired: askLogin,
  notify,
  onPosted: (videoId) => session.commentAdded(videoId),
})

const current = computed<ContentVideo | null>(() => currentVideo(state.value))
const prevItem = computed<ContentVideo | null>(() =>
  state.value.status === 'ready' && state.value.index > 0
    ? state.value.items[state.value.index - 1] ?? null
    : null,
)
const nextItem = computed<ContentVideo | null>(() =>
  state.value.status === 'ready' && state.value.index < state.value.items.length - 1
    ? state.value.items[state.value.index + 1] ?? null
    : null,
)
const source = computed(() => (current.value ? current.value.playUrl : null))
const poster = computed(() => (current.value ? current.value.coverImage : null))
const landscape = computed(() => current.value?.orientation === 'LANDSCAPE')
const fullscreen = ref(false)
const frameRatio = ref(16 / 9)
const mediaFit = computed(() => videoFeedMediaFit(current.value?.orientation ?? 'PORTRAIT'))
let previousPlayUrl: string | null = null
// Stable object reference for renderjs: ignores timeupdate/progress/drag changes to avoid cross-bridge storms.
const inlineMediaState = computed(() => ({
  videoId: current.value?.videoId ?? '',
  src: source.value ?? '',
  poster: poster.value?.url,
  muted: muted.value,
  fit: mediaFit.value.videoObjectFit,
  fullscreen: fullscreen.value,
  command: inlineCommand.value,
}))
// Keep transform unset at rest and in fullscreen so stacking contexts for z-index: 8 fullscreen stay intact.
const trackStyle = computed(() => {
  if (fullscreen.value || (trackOffsetY.value === 0 && !trackAnimating.value)) return undefined
  return { transform: `translate3d(0, ${trackOffsetY.value}px, 0)` }
})
const seekDuration = computed(() => (mediaDuration.value > 0 ? mediaDuration.value : current.value?.durationSeconds ?? 0))
const canSeek = computed(() => Boolean(source.value && !playbackFailed.value && seekDuration.value > 0))
const displayProgress = computed(() => (seekPreview.value ? seekPreview.value.percent : progress.value))
const displayTime = computed(() => (seekPreview.value ? seekPreview.value.seconds : currentTime.value))
const captionText = computed(() => (current.value ? (current.value.caption ?? current.value.title).trim() : ''))
const entry = computed(() => (current.value ? entries.value[current.value.videoId] : undefined))
const canFollow = computed(() => Boolean(current.value?.author.organizationId))
const atEnd = computed(() => state.value.index >= state.value.items.length - 1 && !state.value.nextCursor)

const FEEDS: Array<{ code: ContentVideoFeed; label: string }> = [
  { code: 'FOLLOWING', label: '关注' },
  { code: 'RECOMMEND', label: '推荐' },
]

// Icons copied from the board VideoFeed.
const ICONS = {
  expand: 'M4 9V5h5m6 0h5v4m0 6v4h-5m-6 0H4v-4',
  back: 'M15 5l-7 7 7 7',
  play: 'M8 5l12 7-12 7z',
  heart: 'M12 20s-7-4.6-9-9.1C1.7 7.7 3.8 5 6.7 5c2 0 3.6 1 5.3 3 1.7-2 3.3-3 5.3-3 2.9 0 5 2.7 3.7 5.9-2 4.5-9 9.1-9 9.1z',
  comment: 'M12 3C6.5 3 2 6.6 2 11c0 2.2 1.1 4.2 3 5.7L4 21l4.6-2.2c1.1.3 2.2.4 3.4.4 5.5 0 10-3.6 10-8.2S17.5 3 12 3z',
  share: 'M14 4l8 7-8 7v-4.5C8 13.5 4.5 15.5 2 19c1-5 4-9.5 12-10.5z',
  sound: 'M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7',
  mute: 'M4 9h4l5-4v14l-5-4H4zM16 9.5l5 5M21 9.5l-5 5',
}

function load(startVideoId: string | null, feed: ContentVideoFeed): void {
  comments.value = null
  void session.load(feed, props.cityCode, startVideoId)
}

function switchFeed(feed: ContentVideoFeed): void {
  if (feed === state.value.feed && state.value.status !== 'error') return
  load(null, feed)
}

function next(): void {
  comments.value = null
  void session.next()
}

function prev(): void {
  comments.value = null
  void session.prev()
}

// Vertical follow-finger swipe with 3-slot FLIP transition; >60 px or a brisk flick steps through the stream.
const SWIPE_THRESHOLD_PX = 60
const FLICK_MIN_DISTANCE_PX = 32
const FLICK_MIN_VELOCITY_PX_PER_MS = 0.45
const DRAG_LOCK_PX = 6
const TRACK_TRANSITION_MS = 210
let touchStartX: number | null = null
let touchStartY: number | null = null
let touchStartAt = 0
let dragAxis: 'none' | 'x' | 'y' = 'none'

function viewportHeight(): number {
  if (typeof window !== 'undefined' && window.innerHeight > 0) return window.innerHeight
  if (typeof uni !== 'undefined' && typeof uni.getSystemInfoSync === 'function') {
    try {
      const h = uni.getSystemInfoSync()?.windowHeight
      if (typeof h === 'number' && h > 0) return h
    } catch { /* ignore */ }
  }
  return 720
}

function clearTrackTimer(): void {
  if (trackAnimTimer !== null) {
    clearTimeout(trackAnimTimer)
    trackAnimTimer = null
  }
}

function resetTouchGesture(snapImmediate = false): void {
  touchStartX = null
  touchStartY = null
  dragAxis = 'none'
  if (snapImmediate) {
    clearTrackTimer()
    trackAnimating.value = false
    trackOffsetY.value = 0
  }
}

function scheduleNextAnimationFrame(task: () => void): void {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => task())
    return
  }
  setTimeout(task, 16)
}

function animateTrackToZero(initialOffsetPx?: number): void {
  clearTrackTimer()
  if (typeof initialOffsetPx === 'number') {
    trackAnimating.value = false
    trackOffsetY.value = Math.round(initialOffsetPx)
    scheduleNextAnimationFrame(() => {
      if (unmounted) return
      trackAnimating.value = true
      trackOffsetY.value = 0
      trackAnimTimer = setTimeout(() => {
        trackAnimTimer = null
        trackAnimating.value = false
      }, TRACK_TRANSITION_MS)
    })
    return
  }
  if (trackOffsetY.value === 0) {
    trackAnimating.value = false
    return
  }
  trackAnimating.value = true
  trackOffsetY.value = 0
  trackAnimTimer = setTimeout(() => {
    trackAnimTimer = null
    trackAnimating.value = false
  }, TRACK_TRANSITION_MS)
}

function onTouchStart(event: TouchEvent): void {
  if (fullscreen.value || comments.value || shareTarget.value) {
    resetTouchGesture(true)
    return
  }
  const touch = event.touches?.[0]
  if (!touch || typeof touch.clientY !== 'number') {
    resetTouchGesture()
    return
  }
  clearTrackTimer()
  trackAnimating.value = false
  trackOffsetY.value = 0
  touchStartX = typeof touch.clientX === 'number' ? touch.clientX : 0
  touchStartY = touch.clientY
  touchStartAt = Date.now()
  dragAxis = 'none'
}

function onTouchMove(event: TouchEvent): void {
  if (touchStartY === null || fullscreen.value || comments.value || shareTarget.value) return
  const touch = event.touches?.[0]
  if (!touch || typeof touch.clientY !== 'number') return
  const dx = (typeof touch.clientX === 'number' ? touch.clientX : (touchStartX ?? 0)) - (touchStartX ?? 0)
  const dy = touch.clientY - touchStartY
  if (dragAxis === 'none') {
    if (Math.abs(dx) < DRAG_LOCK_PX && Math.abs(dy) < DRAG_LOCK_PX) return
    dragAxis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x'
  }
  if (dragAxis !== 'y') return
  const height = viewportHeight()
  const atBoundary = (dy > 0 && !prevItem.value) || (dy < 0 && !nextItem.value)
  const damped = atBoundary ? dy * 0.25 : dy
  trackOffsetY.value = Math.max(-height, Math.min(height, Math.round(damped)))
}

function onTouchEnd(event: TouchEvent): void {
  if (fullscreen.value || comments.value || shareTarget.value) {
    resetTouchGesture(true)
    return
  }
  const endY = event.changedTouches?.[0]?.clientY
  if (touchStartY === null || endY === undefined) {
    resetTouchGesture()
    animateTrackToZero()
    return
  }
  const distance = endY - touchStartY
  const elapsed = Math.max(1, Date.now() - touchStartAt)
  const velocity = Math.abs(distance) / elapsed
  const lockedAxis = dragAxis
  resetTouchGesture()
  if (lockedAxis === 'x') {
    animateTrackToZero()
    return
  }
  const triggered = Math.abs(distance) > SWIPE_THRESHOLD_PX
    || (Math.abs(distance) >= FLICK_MIN_DISTANCE_PX && velocity >= FLICK_MIN_VELOCITY_PX_PER_MS)
  const height = viewportHeight()
  if (triggered && distance < 0) {
    if (nextItem.value) {
      const dragged = Math.max(-height, Math.min(0, distance))
      next()
      if (height > 0 && dragged > -height) animateTrackToZero(height + dragged)
      else animateTrackToZero()
    } else {
      animateTrackToZero()
      next()
    }
    return
  }
  if (triggered && distance > 0) {
    if (prevItem.value) {
      const dragged = Math.min(height, Math.max(0, distance))
      prev()
      if (height > 0 && dragged < height) animateTrackToZero(-height + dragged)
      else animateTrackToZero()
    } else {
      animateTrackToZero()
      prev()
    }
    return
  }
  animateTrackToZero()
}

function onTouchCancel(): void {
  resetTouchGesture()
  animateTrackToZero()
}

function controlPlayer(action: InlineCommand['action']): void {
  if (inlineAndroid) {
    inlineCommand.value = { id: ++commandId, action, paused: pausedByUser || refreshOnReturn }
    return
  }
  const player = uni.createVideoContext(PLAYER_ID, instance?.proxy)
  if (typeof action === 'number') player.seek(action)
  else player[action]()
}

function togglePlay(): void {
  if (!source.value) return
  pausedByUser = playing.value
  controlPlayer(playing.value ? 'pause' : 'play')
}

function watchFullscreen(): void {
  if (!landscape.value || !source.value || playbackFailed.value) return
  touchStartY = null
  if (!expandInPage) {
    uni.createVideoContext(PLAYER_ID, instance?.proxy).requestFullScreen({ direction: 90 })
    return
  }
  // Keep the same player and time, including in WebViews where system fullscreen is unavailable.
  fullscreen.value = true
  // #ifdef H5
  const video = document.getElementById(PLAYER_ID)?.querySelector('video')
  if (video) {
    video.controls = true
    video.setAttribute('controlslist', 'nofullscreen')
  }
  document.addEventListener('fullscreenchange', onBrowserFullscreenChange)
  document.addEventListener('keydown', onBrowserKey)
  if (document.fullscreenEnabled && !document.fullscreenElement) {
    void document.documentElement.requestFullscreen().catch(() => { /* Keep the in-page view. */ })
  }
  // #endif
}

// #ifdef H5
function onBrowserFullscreenChange(): void {
  if (!document.fullscreenElement) exitFullscreen()
}
function onBrowserKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') exitFullscreen()
}
// #endif

function exitFullscreen(): void {
  if (!fullscreen.value) return
  fullscreen.value = false
  touchStartY = null
  // #ifdef H5
  document.removeEventListener('fullscreenchange', onBrowserFullscreenChange)
  document.removeEventListener('keydown', onBrowserKey)
  const video = document.getElementById(PLAYER_ID)?.querySelector('video')
  if (video) {
    video.controls = false
    video.removeAttribute('controlslist')
  }
  if (document.fullscreenElement === document.documentElement) void document.exitFullscreen().catch(() => {})
  // #endif
}

function onFullscreenChange(event: Event): void {
  if (expandInPage) return
  fullscreen.value = Boolean((event as CustomEvent<{ fullScreen: boolean }>).detail?.fullScreen)
  touchStartY = null
}

function isStaleMediaEvent(event?: Event): boolean {
  const src = (event as (Event & { detail?: { src?: string } }) | undefined)?.detail?.src
  return Boolean(src && source.value && src !== source.value)
}

function cancelNextVideoWarmup(): void {
  if (preloadAbort) {
    preloadAbort.abort()
    preloadAbort = null
  }
}

function warmNextVideoClip(): void {
  const nextUrl = nextItem.value?.playUrl
  if (!nextUrl || !/^https?:\/\//i.test(nextUrl) || warmedVideoUrls.has(nextUrl) || typeof fetch !== 'function') return
  cancelNextVideoWarmup()
  if (warmedVideoUrls.size >= 24) {
    const oldest = warmedVideoUrls.values().next().value
    if (oldest) warmedVideoUrls.delete(oldest)
  }
  warmedVideoUrls.add(nextUrl)
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  preloadAbort = controller
  // Warm up the first 256 KB (ftyp + faststart moov + initial keyframe) without creating a second decoder.
  void fetch(nextUrl, {
    headers: { Range: 'bytes=0-262143' },
    signal: controller?.signal,
  }).then((res) => res.arrayBuffer()).catch(() => undefined).finally(() => {
    if (preloadAbort === controller) preloadAbort = null
  })
}

function flushDeferredEntryLoad(): void {
  if (entryLoadTimer !== null) {
    clearTimeout(entryLoadTimer)
    entryLoadTimer = null
  }
  const video = current.value
  if (!video || video.videoId in entries.value) return
  const first = video.refs[0]
  if (!first) {
    entries.value = { ...entries.value, [video.videoId]: null }
    return
  }
  const cacheKey = `${props.cityCode}:${first.type}:${first.refId}`
  if (refEntryCache.has(cacheKey)) {
    entries.value = { ...entries.value, [video.videoId]: refEntryCache.get(cacheKey) ?? null }
    return
  }
  const videoId = video.videoId
  void resolveContentRefs([first], props.cityCode, contentLinkedApis).then((views) => {
    if (unmounted) return
    const resolved = videoEntry(views[0])
    refEntryCache.set(cacheKey, resolved)
    entries.value = { ...entries.value, [videoId]: resolved }
  })
}

function onPlayerPlay(event?: Event): void {
  if (isStaleMediaEvent(event)) return
  playing.value = true
  frameReady.value = true
  flushDeferredEntryLoad()
  warmNextVideoClip()
}

function onPlayerError(event?: Event): void {
  if (isStaleMediaEvent(event)) return
  exitFullscreen()
  playbackFailed.value = true
  flushDeferredEntryLoad()
}

function onLoadedMetadata(event: Event): void {
  if (isStaleMediaEvent(event)) return
  frameReady.value = true
  const { duration, width, height } = (event as Event & {
    detail?: { duration?: number; width?: number; height?: number }
  }).detail ?? {}
  if (width && height && width > height) frameRatio.value = width / height
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) mediaDuration.value = duration
  flushDeferredEntryLoad()
}

function onSeeked(event?: Event): void {
  if (isStaleMediaEvent(event)) return
  frameReady.value = true
  seekingUntil = 0
}

function onTime(event: Event): void {
  if (isStaleMediaEvent(event)) return
  const detail = (event as Event & { detail?: { currentTime?: number; duration?: number } }).detail
  if (typeof detail?.duration === 'number' && Number.isFinite(detail.duration) && detail.duration > 0) {
    mediaDuration.value = detail.duration
  }
  if (seeking.value || Date.now() < seekingUntil) return
  const total = seekDuration.value
  const at = detail?.currentTime ?? 0
  currentTime.value = at
  progress.value = total > 0 ? Math.min(100, (at / total) * 100) : 0
}

function readProgressRect(done: (rect: VideoTrackRect | null) => void): void {
  if (unmounted || typeof uni === 'undefined' || typeof uni.createSelectorQuery !== 'function') {
    done(null)
    return
  }
  const query = uni.createSelectorQuery().in(instance?.proxy)
  query.select('.feed__progress-track').boundingClientRect()
  query.exec((rects) => {
    const rect = Array.isArray(rects) ? rects[0] : rects
    done(typeof rect?.left === 'number' && typeof rect?.width === 'number' ? { left: rect.left, width: rect.width } : null)
  })
}

function applySeek(target: VideoSeekTarget): void {
  if (!canSeek.value) return
  seekingUntil = Date.now() + 250
  currentTime.value = target.seconds
  progress.value = target.percent
  controlPlayer(target.seconds)
}

function onSeekKey(deltaSeconds: number): void {
  if (!canSeek.value) return
  const target = stepVideoSeekTarget(currentTime.value, deltaSeconds, seekDuration.value)
  if (target) applySeek(target)
}

const seekController = createVideoSeekController({
  canSeek: () => canSeek.value,
  getDuration: () => seekDuration.value,
  readTrackRect: readProgressRect,
  onPreview: (target, active) => {
    seeking.value = active
    seekPreview.value = target
  },
  onCommit: applySeek,
})

function openAuthor(): void {
  const video = current.value
  if (!video) return
  if (video.author.kind === 'USER') {
    emit('open', buildPersonalAuthorUrl(video.videoId, props.cityCode))
    return
  }
  const home = videoAuthorHome(video, props.cityCode)
  if (home.kind === 'PAGE') emit('open', home.url)
  else if (home.kind === 'NOTICE') notify(home.message)
}

function openDetail(): void {
  if (current.value) emit('open', buildContentVideoUrl(current.value.videoId, props.cityCode))
}

function openComments(initialDraft?: string | Event): void {
  const video = current.value
  if (!video) return
  commentDraft.value = typeof initialDraft === 'string' ? initialDraft : ''
  comments.value = emptyCommentSheet(video.videoId)
  void sheet.open(video.videoId)
}

function sendComment(text: string, done: (sent: boolean) => void): void {
  void sheet.send(text).then((sent) => { if (sent) commentDraft.value = ''; done(sent) })
}

function share(): void {
  const video = current.value
  if (!video) return
  shareTarget.value = {
    videoId: video.videoId,
    title: video.title,
    owner: video.author.name,
    imageUrl: video.coverImage?.url ?? null,
    link: buildShareLink(buildContentVideoUrl(video.videoId, props.cityCode)),
  }
}

// Each new video starts playing from the beginning, resets caption expansion, and reads its entry card once.
function measureCaptionOverflow(): void {
  const video = current.value
  if (unmounted || !video || typeof uni === 'undefined' || typeof uni.createSelectorQuery !== 'function') {
    captionOverflow.value = false
    return
  }
  const measuredVideoId = video.videoId
  const query = uni.createSelectorQuery().in(instance?.proxy)
  query.select('.feed__caption-measure').boundingClientRect()
  query.select('.feed__caption-line-ref').boundingClientRect()
  query.exec((rects) => {
    if (unmounted || current.value?.videoId !== measuredVideoId) return
    const [fullRect, lineRect] = Array.isArray(rects) ? rects : []
    const fullHeight = typeof fullRect?.height === 'number' ? fullRect.height : 0
    const singleLineHeight = typeof lineRect?.height === 'number' && lineRect.height > 0
      ? lineRect.height
      : VIDEO_CAPTION_LINE_HEIGHT_PX
    captionOverflow.value = isVideoCaptionOverflow(fullHeight, singleLineHeight)
  })
}

const SHORT_SINGLE_LINE_CAPTION_LIMIT = 22

function scheduleCaptionMeasure(): void {
  const text = captionText.value
  // Short single-line captions cannot exceed the 2-line collapsed box even on a 320px viewport.
  if (!text || (!text.includes('\n') && Array.from(text).length <= SHORT_SINGLE_LINE_CAPTION_LIMIT)) {
    captionOverflow.value = false
    return
  }
  void nextTick(() => {
    measureCaptionOverflow()
  })
}

function onCaptionTouchStop(event: TouchEvent): void {
  if (captionExpanded.value && captionOverflow.value) event.stopPropagation()
}

onMounted(() => {
  if (typeof uni !== 'undefined' && typeof uni.onWindowResize === 'function') {
    uni.onWindowResize(scheduleCaptionMeasure)
  }
  scheduleCaptionMeasure()
})

onBeforeUnmount(() => {
  exitFullscreen()
  unmounted = true
  clearTrackTimer()
  cancelNextVideoWarmup()
  if (entryLoadTimer !== null) {
    clearTimeout(entryLoadTimer)
    entryLoadTimer = null
  }
  seekController.reset()
  if (typeof uni !== 'undefined' && typeof uni.offWindowResize === 'function') {
    uni.offWindowResize(scheduleCaptionMeasure)
  }
})

watch(() => current.value?.videoId, (videoId, previousVideoId) => {
  exitFullscreen()
  cancelNextVideoWarmup()
  if (entryLoadTimer !== null) {
    clearTimeout(entryLoadTimer)
    entryLoadTimer = null
  }
  seekController.reset()
  seekingUntil = 0
  progress.value = 0
  currentTime.value = 0
  mediaDuration.value = 0
  frameRatio.value = 16 / 9
  if (!refreshOnReturn) inlineCommand.value = undefined
  playing.value = false
  frameReady.value = false
  pausedByUser = false
  playbackFailed.value = false
  captionExpanded.value = false
  captionOverflow.value = false
  const video = current.value
  if (!videoId || !video) return
  if (state.value.feed === 'RECOMMEND') rememberVideo(props.cityCode, videoId)
  const restored = takePendingCommentDraft(videoId, props.getAccessToken())
  if (restored) openComments(restored)
  // Reused H5/iOS <video> elements restart from 0 when two consecutive clips share a URL, and resume autoplay.
  const sameSource = Boolean(previousVideoId && previousVideoId !== videoId && previousPlayUrl && previousPlayUrl === video.playUrl)
  previousPlayUrl = video.playUrl
  if (!inlineAndroid && previousVideoId && previousVideoId !== videoId && !refreshOnReturn && video.playUrl) {
    void nextTick(() => {
      if (!unmounted && current.value?.videoId === videoId && !playbackFailed.value) {
        if (sameSource) controlPlayer(0)
        if (!pausedByUser) controlPlayer('play')
      }
    })
  }
  if (videoId in entries.value) return
  const first = video.refs[0]
  if (!first) {
    entries.value = { ...entries.value, [videoId]: null }
    return
  }
  const cacheKey = `${props.cityCode}:${first.type}:${first.refId}`
  if (refEntryCache.has(cacheKey)) {
    entries.value = { ...entries.value, [videoId]: refEntryCache.get(cacheKey) ?? null }
    return
  }
  // Yield the initial connection/frame budget to the new clip; fall back after 120ms if media metadata has not fired yet.
  entryLoadTimer = setTimeout(() => {
    entryLoadTimer = null
    flushDeferredEntryLoad()
  }, 120)
})

watch([() => current.value?.videoId, captionText], () => {
  scheduleCaptionMeasure()
}, { immediate: true })

onHide(() => {
  if (expandInPage) exitFullscreen()
  refreshOnReturn = true
  if (inlineAndroid) controlPlayer('pause')
})
onShow(() => {
  if (!refreshOnReturn) return
  refreshOnReturn = false
  void session.refreshCurrent()
  if (!pausedByUser && source.value && !playbackFailed.value) void nextTick(() => { if (!unmounted && !pausedByUser) controlPlayer('play') })
})

load(props.startVideoId, props.feed)
</script>

<script module="feedVideo" lang="renderjs">
import renderer from './android-feed-video'
export default renderer
</script>

<template>
  <view
    :class="['feed', { 'feed--wide': landscape, 'feed--expanded': expandInPage && fullscreen }]"
    :style="landscape ? { '--video-height': 100 / frameRatio + 'vw' } : undefined"
    data-testid="content-video-feed"
    :data-state="state.status"
    :data-feed="state.feed"
    :data-video="current?.videoId ?? ''"
    @touchstart="onTouchStart"
    @touchmove="onTouchMove"
    @touchend="onTouchEnd"
    @touchcancel="onTouchCancel"
  >
    <template v-if="current">
      <view
        class="feed__track"
        :class="{ 'feed__track--animating': trackAnimating }"
        :style="trackStyle"
      >
        <view
          v-if="prevItem && !fullscreen"
          :class="['feed__slot', 'feed__slot--prev', { 'feed__slot--wide': prevItem.orientation === 'LANDSCAPE' }]"
          aria-hidden="true"
        >
          <image
            v-if="prevItem.coverImage"
            class="feed__slot-media"
            :src="prevItem.coverImage.url"
            :mode="videoFeedMediaFit(prevItem.orientation).posterImageMode"
          />
          <view v-if="prevItem.orientation !== 'LANDSCAPE'" class="feed__shade" />
        </view>

        <view class="feed__slot feed__slot--current">
          <view
            v-if="inlineAndroid && source && !playbackFailed"
            class="feed__media"
            data-testid="video-feed-player"
            :media-state="inlineMediaState"
            :change:media-state="feedVideo.sync"
            @play="onPlayerPlay" @pause="playing = false" @error="onPlayerError"
            @loadedmetadata="onLoadedMetadata" @seeked="onSeeked" @timeupdate="onTime"
          />
          <video
            v-else-if="source && !playbackFailed"
            :id="PLAYER_ID"
            class="feed__media"
            data-testid="video-feed-player"
            :src="source"
            :poster="poster?.url ?? ''"
            :autoplay="true"
            :loop="true"
            :muted="muted"
            :controls="fullscreen && !expandInPage"
            :show-center-play-btn="false"
            :show-fullscreen-btn="fullscreen && !expandInPage"
            @fullscreenchange="onFullscreenChange"
            :enable-progress-gesture="false"
            :object-fit="mediaFit.videoObjectFit"
            @play="onPlayerPlay"
            @pause="playing = false"
            @error="onPlayerError"
            @loadedmetadata="onLoadedMetadata"
            @seeked="onSeeked"
            @timeupdate="onTime"
          />
          <image
            v-if="poster && !fullscreen && (!frameReady || !source || playbackFailed)"
            class="feed__media feed__media--poster"
            :src="poster.url"
            :mode="mediaFit.posterImageMode"
            aria-hidden="true"
          />
          <view v-if="!landscape" class="feed__shade" />
        </view>

        <view
          v-if="nextItem && !fullscreen"
          :class="['feed__slot', 'feed__slot--next', { 'feed__slot--wide': nextItem.orientation === 'LANDSCAPE' }]"
          aria-hidden="true"
        >
          <image
            v-if="nextItem.coverImage"
            class="feed__slot-media"
            :src="nextItem.coverImage.url"
            :mode="videoFeedMediaFit(nextItem.orientation).posterImageMode"
          />
          <view v-if="nextItem.orientation !== 'LANDSCAPE'" class="feed__shade" />
        </view>
      </view>
      <button v-if="landscape && source && !playbackFailed && !fullscreen && !captionExpanded"
              class="feed__fullscreen" data-testid="video-feed-fullscreen" @click.stop="watchFullscreen">
        <LineIcon :d="ICONS.expand" :size="16" color="#ffffff" />
        <text>全屏观看</text>
      </button>
      <button v-if="expandInPage && fullscreen" class="feed__exit" data-testid="video-feed-exit-fullscreen"
              aria-label="退出全屏" @click.stop="exitFullscreen">
        <LineIcon :d="ICONS.back" :size="24" color="#ffffff" />
      </button>
    </template>

    <view class="feed__top">
      <button class="feed__icon-button" aria-label="返回" data-testid="video-feed-back" @click="emit('back')">
        <LineIcon :d="ICONS.back" :size="22" color="#ffffff" :stroke-width="2" />
      </button>
      <view class="feed__tabs" role="tablist" aria-label="视频流">
        <button
          v-for="tab in FEEDS"
          :key="tab.code"
          :class="['feed__tab', { 'feed__tab--on': tab.code === state.feed }]"
          role="tab"
          :aria-selected="tab.code === state.feed"
          :data-testid="`video-feed-tab-${tab.code.toLowerCase()}`"
          @click="switchFeed(tab.code)"
        >
          <text>{{ tab.label }}</text>
          <view v-if="tab.code === state.feed" class="feed__tab-bar" />
        </button>
      </view>
      <button class="feed__icon-button" aria-label="搜索" data-testid="video-feed-search" @click="emit('open', buildDiscoverSearchUrl('VIDEO'))">
        <LineIcon name="search" :size="22" color="#ffffff" :stroke-width="2" />
      </button>
    </view>

    <template v-if="current">
      <button v-if="source && !playbackFailed" class="feed__tap" :class="{ 'feed__tap--inline': inlineAndroid }"
              :hover-class="inlineAndroid ? 'none' : undefined" :aria-label="playing ? '暂停' : '播放'"
              data-testid="video-feed-toggle" @click="togglePlay">
        <view v-if="!playing" class="feed__paused" data-testid="video-feed-paused">
          <LineIcon :d="ICONS.play" :size="34" fill="rgba(255,255,255,0.85)" color="rgba(255,255,255,0.85)" />
        </view>
      </button>
      <view v-else class="feed__tap feed__media-status">
        <button v-if="playbackFailed" class="feed__state-action" role="button" @click="playbackFailed = false">视频播放失败，重试播放</button>
        <text v-else>暂时没有可播放的视频</text>
      </view>

      <view class="feed__side">
        <view class="feed__avatar-wrap">
          <button
            class="feed__avatar"
            :style="{ background: VIDEO_AVATAR_COLOR }"
            :aria-label="`${current.author.name}主页`"
            data-testid="video-feed-author"
            @click="openAuthor"
          >
            <AuthorAvatar class="feed__author-avatar" :author="current.author" />
          </button>
          <PersonalFollow v-if="current.author.kind === 'USER'" floating video
            :target="{ articleId: current.videoId, cityCode }" />
          <button
            v-else-if="canFollow"
            class="feed__follow"
            :style="{ background: current.followingAuthor ? '#159a70' : '#ff2d55' }"
            :aria-label="`${current.followingAuthor ? '已关注' : '关注'} ${current.author.name}`"
            :aria-pressed="current.followingAuthor"
            data-testid="video-feed-follow"
            @click="session.toggleFollow()"
          >
            {{ current.followingAuthor ? '✓' : '+' }}
          </button>
        </view>
        <button class="feed__action" aria-label="点赞" :aria-pressed="current.liked" data-testid="video-feed-like" @click="session.toggleLike()">
          <LineIcon :d="ICONS.heart" :size="34" :fill="current.liked ? '#ff2d55' : 'rgba(255,255,255,0.95)'" :color="current.liked ? '#ff2d55' : 'rgba(255,255,255,0.95)'" />
          <text data-testid="video-feed-like-count">{{ formatVideoCount(current.likeCount) }}</text>
        </button>
        <button class="feed__action" aria-label="评论" aria-haspopup="dialog" data-testid="video-feed-comments" @click="openComments">
          <LineIcon :d="ICONS.comment" :size="32" fill="#ffffff" color="#ffffff" />
          <text data-testid="video-feed-comment-count">{{ formatVideoCount(current.commentCount) }}</text>
        </button>
        <button class="feed__action" aria-label="分享" aria-haspopup="dialog" data-testid="video-feed-share" @click="share">
          <LineIcon :d="ICONS.share" :size="32" fill="#ffffff" color="#ffffff" />
          <text>分享</text>
        </button>
      </view>

      <view class="feed__info">
        <view class="feed__caption-line-ref" aria-hidden="true">
          <text class="feed__caption-text">测</text>
        </view>
        <view class="feed__caption-measure" aria-hidden="true">
          <text class="feed__caption-text">{{ captionText }}</text>
        </view>
        <button class="feed__author" data-testid="video-feed-author-name" @click="openAuthor">
          <text>@{{ current.author.name }}</text>
          <text class="feed__badge">{{ VIDEO_AUTHOR_BADGES[current.author.kind] }}</text>
          <text v-if="current.sponsored" class="feed__badge" data-testid="content-sponsored">广告</text>
          <text v-if="current.sample" class="feed__badge" data-testid="content-sample">示例</text>
        </button>
        <view
          class="feed__caption"
          role="button"
          tabindex="0"
          data-testid="video-feed-caption"
          @click="openDetail"
          @keydown.enter.prevent="openDetail"
          @keydown.space.prevent="openDetail"
        >
          <view
            :class="[
              'feed__caption-body',
              {
                'feed__caption-body--collapsed': captionOverflow && !captionExpanded,
                'feed__caption-body--expanded': captionOverflow && captionExpanded,
              },
            ]"
            @touchstart="onCaptionTouchStop"
            @touchmove="onCaptionTouchStop"
            @touchend="onCaptionTouchStop"
          >
            <template v-if="captionOverflow && !captionExpanded">
              <view class="feed__caption-float-spacer" aria-hidden="true" />
              <button
                class="feed__caption-toggle feed__caption-toggle--expand"
                hover-class="none"
                data-testid="video-feed-caption-expand"
                aria-label="展开简介"
                aria-expanded="false"
                @click.stop="captionExpanded = true"
                @keydown.enter.stop
                @keydown.space.stop
              >
                <text class="feed__caption-ellipsis" aria-hidden="true">… </text>
                <text class="feed__caption-toggle-label">展开</text>
              </button>
            </template>
            <text class="feed__caption-text">{{ captionText }}</text>
            <button
              v-if="captionOverflow && captionExpanded"
              class="feed__caption-toggle feed__caption-toggle--collapse"
              hover-class="none"
              data-testid="video-feed-caption-collapse"
              aria-label="收起简介"
              aria-expanded="true"
              @click.stop="captionExpanded = false"
              @keydown.enter.stop
              @keydown.space.stop
            >
              <text class="feed__caption-toggle-label">收起</text>
            </button>
          </view>
          <text v-if="current.tags.length" class="feed__tags">{{ formatVideoTags(current.tags) }}</text>
        </view>
        <button v-if="entry" class="feed__entry" data-testid="video-feed-entry" @click="emit('open', entry.url)">
          <view class="feed__entry-icon"><LineIcon :d="entry.icon" :size="15" color="#ffffff" :stroke-width="2" /></view>
          <view class="feed__entry-copy">
            <text class="feed__entry-kind">{{ entry.kind }}</text>
            <text class="feed__entry-text">{{ entry.text }}</text>
          </view>
          <text class="feed__entry-cta">{{ entry.cta }} ›</text>
        </button>
        <view class="feed__foot">
          <button
            v-if="source && !playbackFailed"
            class="feed__mute"
            :aria-label="muted ? '打开声音' : '静音'"
            :aria-pressed="muted"
            data-testid="video-feed-mute"
            @click="muted = !muted"
          >
            <LineIcon :d="muted ? ICONS.mute : ICONS.sound" :size="14" color="rgba(255,255,255,0.7)" :stroke-width="2" />
            <text>{{ muted ? '静音' : '有声' }}</text>
          </button>
          <text v-if="!atEnd" class="feed__position" data-testid="video-feed-position">上滑看下一条</text>
        </view>
      </view>

      <view v-if="seeking" class="feed__seek-clock" data-testid="video-feed-seek-clock">
        <text>{{ formatPlayerClock(displayTime) }} / {{ formatPlayerClock(seekDuration) }}</text>
      </view>
      <view
        :class="['feed__progress', { 'feed__progress--active': seeking, 'feed__progress--disabled': !canSeek }]"
        data-testid="video-feed-progress"
        role="slider"
        aria-label="播放进度"
        :tabindex="canSeek ? 0 : -1"
        :aria-valuemin="0"
        :aria-valuemax="Math.round(seekDuration)"
        :aria-valuenow="Math.round(displayTime)"
        @touchstart.stop="seekController.onTouchStart"
        @touchmove.stop.prevent="seekController.onTouchMove"
        @touchend.stop="seekController.onTouchEnd"
        @touchcancel.stop="seekController.onTouchCancel"
        @mousedown.stop="seekController.onMouseDown"
        @keydown.left.stop.prevent="onSeekKey(-5)"
        @keydown.right.stop.prevent="onSeekKey(5)"
      >
        <view class="feed__progress-track">
          <view class="feed__progress-fill" :style="{ width: `${displayProgress}%` }" />
        </view>
        <view v-if="seeking" class="feed__progress-thumb" :style="{ left: `${displayProgress}%` }" />
      </view>
    </template>

    <view v-else class="feed__state" data-testid="video-feed-state">
      <template v-if="state.status === 'loading'">
        <text class="feed__state-copy">正在加载…</text>
      </template>
      <template v-else-if="state.status === 'login'">
        <text class="feed__state-title">登录后看关注的作者</text>
        <text class="feed__state-copy">关注的服务商、商家发了新视频，会出现在这里</text>
        <button class="feed__state-action" data-testid="video-feed-login" @click="askLogin">去登录</button>
      </template>
      <template v-else-if="state.status === 'empty' && state.feed === 'FOLLOWING'">
        <text class="feed__state-title">{{ state.hasFollowedAuthors ? '关注的作者在当前城市还没有视频' : '还没有关注的作者' }}</text>
        <text class="feed__state-copy">{{
          state.hasFollowedAuthors
            ? '你关注的作者暂未在本城发布视频，去“推荐”看看本城其他内容'
            : '在“推荐”里点头像下的加号关注作者，他们的新视频会出现在这里'
        }}</text>
        <button class="feed__state-action" data-testid="video-feed-to-recommend" @click="switchFeed('RECOMMEND')">去看推荐</button>
      </template>
      <template v-else-if="state.status === 'empty'">
        <text class="feed__state-title">这个城市还没有视频</text>
        <button class="feed__state-action" @click="emit('back')">返回</button>
      </template>
      <template v-else-if="state.status === 'missing'">
        <text class="feed__state-title">这条视频已下线</text>
        <text class="feed__state-copy">或不在当前城市展示</text>
        <button class="feed__state-action" data-testid="video-feed-from-top" @click="load(null, state.feed)">看看其他视频</button>
      </template>
      <template v-else>
        <text class="feed__state-title">视频加载失败</text>
        <text class="feed__state-copy">请检查网络后重试</text>
        <button class="feed__state-action" data-testid="video-feed-retry" @click="load(state.startVideoId, state.feed)">重新加载</button>
      </template>
    </view>

    <VideoCommentSheet
      v-if="comments && current"
      :state="comments"
      :count="current.commentCount"
      :initial-draft="commentDraft"
      @close="comments = null; commentDraft = ''"
      @send="sendComment"
      @more="sheet.loadMore()"
      @retry="sheet.open(comments.videoId)"
      @report="sheet.report"
    />

    <VideoShareSheet :target="shareTarget" :load-share-code="api.loadShareCode" @close="shareTarget = null" />
  </view>
</template>

<style scoped>
/* Sizes and colours follow the 2026-11-14 prototype board VideoFeed (390 wide). */
.feed {
  position: fixed;
  inset: 0;
  overflow: hidden;
  color: #ffffff;
  background: #000000;
  font-family:
    "PingFang SC", "Noto Sans SC", system-ui, -apple-system, BlinkMacSystemFont,
    "Microsoft YaHei", sans-serif;
}

button {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font-family: inherit;
  line-height: normal;
  text-align: left;
}

button::after {
  border: 0;
}

.feed__track {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  will-change: transform;
}

.feed__track--animating {
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

.feed__slot {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #000000;
}

.feed__slot--prev {
  transform: translate3d(0, -100%, 0);
}

.feed__slot--next {
  transform: translate3d(0, 100%, 0);
}

.feed__slot--current {
  overflow: visible;
}

.feed__media,
.feed__slot-media {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.feed__media--poster {
  pointer-events: none;
}

.feed__slot--wide {
  --slot-video-height: 56.25vw;
  --slot-frame-height: min(var(--slot-video-height), 56vh, max(30vh, calc(100vh - 350px)));
  --slot-frame-center: clamp(calc(52px + var(--slot-frame-height) / 2), 35%, calc(100% - 306px - env(safe-area-inset-bottom) - var(--slot-frame-height) / 2));
}

.feed__slot--wide .feed__slot-media {
  top: var(--slot-frame-center);
  bottom: auto;
  height: var(--slot-frame-height);
  transform: translateY(-50%);
}

.feed__shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.45) 0%, rgba(0, 0, 0, 0) 22%, rgba(0, 0, 0, 0) 55%, rgba(0, 0, 0, 0.75) 100%);
  pointer-events: none;
}

.feed__top {
  position: absolute;
  z-index: 5;
  top: var(--status-bar-height);
  right: 0;
  left: 0;
  display: flex;
  align-items: center;
  padding: 0 4px;
}

.feed__icon-button {
  display: flex;
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
}

.feed__tabs {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 22px;
}

.feed__tab {
  position: relative;
  height: 44px;
  padding: 0 2px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 16px;
  font-weight: 500;
  line-height: 44px;
  white-space: nowrap;
}

.feed__tab--on {
  color: #ffffff;
  font-size: 18px;
  font-weight: 700;
}

.feed__tab-bar {
  position: absolute;
  bottom: 6px;
  left: 50%;
  width: 18px;
  height: 3px;
  margin-left: -9px;
  border-radius: 3px;
  background: #ffffff;
}

.feed__tap {
  position: absolute;
  z-index: 2;
  top: 100px;
  right: 70px;
  bottom: 260px;
  left: 60px;
}

.feed__tap--inline { inset: 0; touch-action: none; }

.feed__paused {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  width: 72px;
  height: 72px;
  align-items: center;
  justify-content: center;
  margin: -36px 0 0 -36px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.35);
}

.feed__media-status {
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
}

.feed__side {
  position: absolute;
  z-index: 3;
  right: 8px;
  bottom: calc(150px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
}

.feed--wide {
  /* Reserve space for the caption and linked item even on shorter phones. */
  --frame-height: min(var(--video-height), 56vh, max(30vh, calc(100vh - 350px)));
  --frame-center: clamp(calc(52px + var(--frame-height) / 2), 35%, calc(100% - 306px - env(safe-area-inset-bottom) - var(--frame-height) / 2));
}

.feed--wide .feed__media {
  top: var(--frame-center);
  bottom: auto;
  height: var(--frame-height);
  transform: translateY(-50%);
}

.feed--wide .feed__tap { inset: 0; }
.feed--wide .feed__paused { top: var(--frame-center); }

.feed__fullscreen {
  position: absolute;
  z-index: 3;
  top: calc(var(--frame-center) + var(--frame-height) / 2 + 12px);
  left: 50%;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 13px;
  border: 1px solid rgba(255, 255, 255, .45);
  border-radius: 18px;
  background: rgba(255, 255, 255, .06);
  font-size: 13px;
  white-space: nowrap;
  transform: translateX(-50%);
}

/* The inline player owns the full viewport and its playback controls. */
.feed--expanded .feed__media {
  z-index: 8;
  top: 0;
  height: 100%;
  background: #000;
  transform: none;
}

@media (orientation: portrait) {
  .feed--expanded {
    inset: 50% auto auto 50%;
    width: 100vh;
    height: 100vw;
    transform: translate(-50%, -50%) rotate(90deg);
  }
}

.feed__exit {
  position: absolute;
  z-index: 9;
  top: 8px;
  left: max(8px, var(--status-bar-height));
  display: flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(0, 0, 0, .45);
}

.feed__avatar-wrap {
  position: relative;
  width: 48px;
  height: 58px;
}

.feed__avatar {
  display: flex;
  width: 48px;
  height: 48px;
  align-items: center;
  justify-content: center;
  border: 2px solid #ffffff;
  border-radius: 50%;
  box-sizing: border-box;
  color: #ffffff;
  font-size: 18px;
  font-weight: 700;
  text-align: center;
}

.feed__author-avatar {
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: center;
}

.feed__follow {
  position: absolute;
  bottom: 0;
  left: 50%;
  width: 22px;
  height: 22px;
  margin-left: -11px;
  border-radius: 50%;
  color: #ffffff;
  font-size: 16px;
  font-weight: 700;
  line-height: 22px;
  text-align: center;
}

.feed__action {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  color: #ffffff;
  font-size: 12px;
  text-align: center;
}

.feed__info {
  position: absolute;
  z-index: 3;
  right: 74px;
  bottom: calc(36px + env(safe-area-inset-bottom));
  left: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.feed__author {
  display: flex;
  min-height: 24px;
  align-items: center;
  gap: 6px;
  color: #ffffff;
  font-size: 16px;
  font-weight: 700;
  white-space: nowrap;
}

.feed__badge {
  flex-shrink: 0;
  padding: 0 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.18);
  font-size: 11px;
  font-weight: 400;
  line-height: 17px;
}

.feed__caption {
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: #ffffff;
  cursor: pointer;
}

.feed__caption-measure,
.feed__caption-line-ref {
  position: absolute;
  z-index: -1;
  right: 0;
  bottom: 0;
  left: 0;
  visibility: hidden;
  pointer-events: none;
  font-size: 14px;
  line-height: 20px;
  word-break: break-word;
}

.feed__caption-line-ref {
  white-space: nowrap;
}

.feed__caption-body {
  display: block;
  font-size: 14px;
  line-height: 20px;
  word-break: break-word;
}

.feed__caption-body--collapsed {
  max-height: 40px;
  overflow: hidden;
}

.feed__caption-body--expanded {
  max-height: 220px;
  overflow-y: auto;
}

.feed__caption-float-spacer {
  float: right;
  width: 0;
  height: 20px;
}

.feed__caption-text {
  font-size: 14px;
  line-height: 20px;
  white-space: pre-line;
  word-break: break-word;
}

.feed__caption-toggle {
  margin: 0;
  padding: 0;
  overflow: visible;
  border: 0;
  background: transparent;
  font-size: 13px;
  line-height: 20px;
}

.feed__caption-toggle::after {
  border: 0;
  content: none;
}

.feed__caption-toggle--expand {
  float: right;
  clear: both;
  display: inline-flex;
  height: 20px;
  align-items: center;
  padding-left: 4px;
}

.feed__caption-toggle--collapse {
  display: inline-block;
  height: 20px;
  margin-left: 6px;
  vertical-align: baseline;
  white-space: nowrap;
}

.feed__caption-ellipsis {
  color: rgba(255, 255, 255, 0.85);
  font-size: 14px;
  font-weight: 400;
  line-height: 20px;
}

.feed__caption-toggle-label {
  color: #ffb27a;
  font-size: 13px;
  font-weight: 600;
  line-height: 20px;
}

.feed__tags {
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
}

.feed__entry {
  display: flex;
  height: 44px;
  align-items: center;
  gap: 8px;
  padding: 0 10px 0 8px;
  border-radius: 8px;
  color: #ffffff;
  background: rgba(255, 255, 255, 0.16);
}

.feed__entry-icon {
  display: flex;
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  background: #ff6a00;
}

.feed__entry-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
}

.feed__entry-kind {
  color: rgba(255, 255, 255, 0.75);
  font-size: 11px;
  line-height: 15px;
}

.feed__entry-text {
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.feed__entry-cta {
  flex-shrink: 0;
  color: #ffb27a;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}

.feed__foot {
  display: flex;
  align-items: center;
  gap: 6px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
}

.feed__mute {
  display: flex;
  min-height: 28px;
  align-items: center;
  gap: 4px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
}

.feed__position {
  flex-shrink: 0;
  margin-left: auto;
  white-space: nowrap;
}

.feed__seek-clock {
  position: absolute;
  z-index: 4;
  bottom: calc(40px + env(safe-area-inset-bottom));
  left: 50%;
  padding: 4px 10px;
  border-radius: 999px;
  color: #ffffff;
  background: rgba(0, 0, 0, 0.65);
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
  white-space: nowrap;
  transform: translateX(-50%);
  pointer-events: none;
}

.feed__progress {
  position: absolute;
  z-index: 4;
  right: 0;
  bottom: calc(10px + env(safe-area-inset-bottom));
  left: 0;
  height: 26px;
  cursor: pointer;
  touch-action: none;
}

.feed__progress--disabled {
  cursor: default;
  pointer-events: none;
}

.feed__progress-track {
  position: absolute;
  top: 4px;
  right: 0;
  left: 0;
  height: 2px;
  background: rgba(255, 255, 255, 0.25);
}

.feed__progress--active .feed__progress-track {
  top: 3px;
  height: 4px;
}

.feed__progress-fill {
  height: 100%;
  background: #ffffff;
}

.feed__progress-thumb {
  position: absolute;
  top: 0;
  width: 10px;
  height: 10px;
  margin-left: -5px;
  border-radius: 50%;
  background: #ffffff;
  pointer-events: none;
}

.feed__state {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 0 40px;
  background: #111111;
  text-align: center;
}

.feed__state-title {
  font-size: 16px;
  font-weight: 700;
}

.feed__state-copy {
  color: rgba(255, 255, 255, 0.7);
  font-size: 13px;
  line-height: 19px;
}

.feed__state-action {
  height: 44px;
  margin-top: 6px;
  padding: 0 24px;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 15px;
  font-weight: 500;
  line-height: 44px;
  text-align: center;
}
</style>
