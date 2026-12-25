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
import { buildContentVideoUrl, videoAuthorHome } from '../../navigation/content-routes'
import { buildDiscoverSearchUrl } from '../../../search/navigation/search-routes'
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
let unmounted = false
let pausedByUser = false
let refreshOnReturn = false
let seekingUntil = 0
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
const source = computed(() => (current.value ? current.value.playUrl : null))
const poster = computed(() => (current.value ? current.value.coverImage : null))
const landscape = computed(() => current.value?.orientation === 'LANDSCAPE')
const fullscreen = ref(false)
const frameRatio = ref(16 / 9)
const mediaFit = computed(() => videoFeedMediaFit(current.value?.orientation ?? 'PORTRAIT'))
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

// A vertical swipe of more than 60 px steps through the stream.
let touchStartY: number | null = null
function onTouchStart(event: TouchEvent): void {
  if (fullscreen.value || comments.value || shareTarget.value) { touchStartY = null; return }
  touchStartY = event.touches?.[0]?.clientY ?? null
}
function onTouchEnd(event: TouchEvent): void {
  if (fullscreen.value || comments.value || shareTarget.value) { touchStartY = null; return }
  const endY = event.changedTouches?.[0]?.clientY
  if (touchStartY === null || endY === undefined) return
  const distance = endY - touchStartY
  touchStartY = null
  if (distance < -60) next()
  else if (distance > 60) prev()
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

function onLoadedMetadata(event: Event): void {
  const { duration, width, height } = (event as Event & {
    detail?: { duration?: number; width?: number; height?: number }
  }).detail ?? {}
  if (width && height && width > height) frameRatio.value = width / height
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) mediaDuration.value = duration
}

function onTime(event: Event): void {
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

function scheduleCaptionMeasure(): void {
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
  seekController.reset()
  if (typeof uni !== 'undefined' && typeof uni.offWindowResize === 'function') {
    uni.offWindowResize(scheduleCaptionMeasure)
  }
})

watch(() => current.value?.videoId, (videoId) => {
  exitFullscreen()
  seekController.reset()
  seekingUntil = 0
  progress.value = 0
  currentTime.value = 0
  mediaDuration.value = 0
  frameRatio.value = 16 / 9
  if (!refreshOnReturn) inlineCommand.value = undefined
  playing.value = false
  pausedByUser = false
  playbackFailed.value = false
  captionExpanded.value = false
  captionOverflow.value = false
  const video = current.value
  if (!videoId || !video) return
  if (state.value.feed === 'RECOMMEND') rememberVideo(props.cityCode, videoId)
  const restored = takePendingCommentDraft(videoId, props.getAccessToken())
  if (restored) openComments(restored)
  if (videoId in entries.value) return
  const first = video.refs[0]
  if (!first) {
    entries.value = { ...entries.value, [videoId]: null }
    return
  }
  void resolveContentRefs([first], props.cityCode, contentLinkedApis).then((views) => {
    entries.value = { ...entries.value, [videoId]: videoEntry(views[0]) }
  })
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
    @touchend="onTouchEnd"
  >
    <template v-if="current">
      <view
        v-if="inlineAndroid && source && !playbackFailed"
        :key="'inline-' + current.videoId"
        class="feed__media"
        data-testid="video-feed-player"
        :media-state="{ src: source, poster: poster?.url, muted, fit: mediaFit.videoObjectFit, fullscreen, command: inlineCommand }"
        :change:media-state="feedVideo.sync"
        @play="playing = true" @pause="playing = false" @error="exitFullscreen(); playbackFailed = true"
        @loadedmetadata="onLoadedMetadata" @seeked="seekingUntil = 0" @timeupdate="onTime"
      />
      <video
        v-else-if="source && !playbackFailed"
        :id="PLAYER_ID"
        :key="current.videoId"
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
        @play="playing = true"
        @pause="playing = false"
        @error="exitFullscreen(); playbackFailed = true"
        @loadedmetadata="onLoadedMetadata"
        @seeked="seekingUntil = 0"
        @timeupdate="onTime"
      />
      <image v-else-if="poster" class="feed__media" :src="poster.url" :mode="mediaFit.posterImageMode" />
      <view v-if="!landscape" class="feed__shade" />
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
          <button
            v-if="canFollow"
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

.feed__media {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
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
