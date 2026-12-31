<script setup lang="ts">
import PersonalFollow from '../shared/PersonalFollow.vue'
import DetailComments from './DetailComments.vue'
import WorkMenu from '../shared/WorkMenu.vue'
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { clearMpPageShare, setMpPageShare } from '@/shared/platform/share'
import { recordBrowseHistory } from '@/shared/platform/browse-history'
import {
  checkMpCellularVideoNotice,
  readVideoPlaybackPosition,
  saveVideoPlaybackPosition,
} from '@/shared/platform/video-prefs'

import { FAVORITE_PREVIEW_ENABLED } from '@/features/favorite/application/favorite-preview'
import FavoriteButton from '@/features/favorite/presentation/FavoriteButton.vue'
import { platformCityApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { ApiRequestError } from '@/shared/http/public-api-request'
import { buildShareLink } from '@/shared/share/share-link'
import AppHeadBacking from '@/shared/ui/AppHeadBacking.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { mpFloatNavBarStyle } from '@/shared/ui/mp-nav-metrics'

const videoNavStyle = mpFloatNavBarStyle()

import { resolveContentRefs, type ContentRefView } from '../../application/content-refs'
import { AUTHOR_AVATAR_COLORS, articleMetaLine } from '../../application/content-view'
import {
  createVideoSeekController,
  formatPlayerClock,
  formatVideoCount,
  formatVideoTags,
  stepVideoSeekTarget,
  type VideoSeekTarget,
  type VideoTrackRect,
} from '../../application/video-view'
import { contentLinkedApis } from '../../data/content-linked-apis'
import type { ContentVideoApi } from '../../data/content-video-api'
import type { ContentVideo } from '../../domain/content'
import { buildContentVideoUrl, videoAuthorHome } from '../../navigation/content-routes'
import AuthorAvatar from '../shared/AuthorAvatar.vue'
import VideoShareSheet from './VideoShareSheet.vue'
import type { VideoShareTarget } from './video-share-runtime'

// One video (board ContentVideo): the player, the title, the author with 进店 / 主页, the caption,
// 内容中提到 read from each module, and at the bottom 收藏 (board ContentVideo, plan 08 S5-6) and 点赞
// with the first mentions' pages. 分享 opens the Taobao-style sheet (WeChat, QQ, share code, link).
const props = defineProps<{
  videoId: string
  cityCode: string
  api: Pick<ContentVideoApi, 'loadVideo' | 'setLiked' | 'loadShareCode'>
  accessToken: string | null
}>()

const emit = defineEmits<{
  back: []
  // Back to 发现 when the video cannot be shown here.
  browse: []
  open: [url: string]
  // 点赞 needs a login.
  login: []
  // 看更多视频: the vertical stream from this video.
  stream: [videoId: string]
}>()

type VideoState =
  | { kind: 'loading' }
  | { kind: 'ready'; video: ContentVideo }
  | { kind: 'missing' }
  | { kind: 'error' }

const PLAYER_ID = 'content-video-player'
let singleEntry = false
// #ifdef MP-WEIXIN
singleEntry = typeof getCurrentPages === 'function' && getCurrentPages().length <= 1
// #endif
function onHeaderBack(): void {
  if (singleEntry && typeof uni !== 'undefined' && typeof uni.switchTab === 'function') {
    uni.switchTab({ url: '/pages/home/index' })
  } else {
    emit('back')
  }
}
const instance = getCurrentInstance()
const currentCityStore = useCurrentCityStore()
const state = ref<VideoState>({ kind: 'loading' })
const refs = ref<ContentRefView[] | null>(null)
const playing = ref(false)
const videoActivated = ref(false)
const playbackFailed = ref(false)
const position = ref(0)
const length = ref(0)
const seeking = ref(false)
const seekPreview = ref<VideoSeekTarget | null>(null)
const liking = ref(false)
const shareTarget = ref<VideoShareTarget | null>(null)
let requestVersion = 0
let refreshVersion = 0
let unmounted = false
let seekingUntil = 0
let pendingSeekSeconds: number | null = null
let lastSavedProgressAt = 0
let restoredProgressFor = ''

const video = computed(() => (state.value.kind === 'ready' ? state.value.video : null))

// #ifdef MP-WEIXIN
watch(video, (item) => {
  if (item) {
    setMpPageShare('/pages/content/video', { title: item.title, imageUrl: item.coverImage?.url })
    recordBrowseHistory({
      key: `VIDEO:${item.videoId}`,
      kind: 'VIDEO',
      title: item.title,
      subtitle: item.author.name,
      imageUrl: item.coverImage?.url,
      url: buildContentVideoUrl(item.videoId, props.cityCode),
    })
  }
}, { immediate: true })
onBeforeUnmount(() => { clearMpPageShare('/pages/content/video') })
// #endif
const source = computed(() => (video.value ? video.value.playUrl : null))
const poster = computed(() => (video.value ? video.value.coverImage : null))
const home = computed(() => (video.value ? videoAuthorHome(video.value, props.cityCode) : { kind: 'NONE' as const }))
const homeLabel = computed(() => (video.value?.author.kind === 'MERCHANT' ? '进店' : '主页'))
const routeCity = ref<{ code: string; name: string } | null>(null)
const resolvedCity = computed(() => {
  const code = video.value?.cityCode
  if (!code) return null
  if (currentCityStore.currentCity?.code === code) return currentCityStore.currentCity
  return routeCity.value?.code === code ? routeCity.value : null
})
const metaLine = computed(() => (video.value ? articleMetaLine({ ...video.value, kind: 'VIDEO' }, resolvedCity.value) : ''))
// The clock under the player: the clip's own length once it is known, else the listed duration.
const total = computed(() => length.value || video.value?.durationSeconds || 0)
const canSeek = computed(() => Boolean(source.value && !playbackFailed.value && total.value > 0))
const displayPosition = computed(() => (seekPreview.value ? seekPreview.value.seconds : position.value))
const progress = computed(() => (seekPreview.value
  ? seekPreview.value.percent
  : (total.value ? Math.min(100, (position.value / total.value) * 100) : 0)))
const primaryRef = computed(() => refs.value?.[0] ?? null)
const secondaryRef = computed(() => refs.value?.[1] ?? null)
const footnote = computed(() => {
  switch (video.value?.author.kind) {
    case 'MERCHANT': return '内容由商家发布，价格和在售情况以商品页为准。'
    case 'PROVIDER': return '内容由服务商发布，实际范围、周期和费用以报价方案为准。'
    case 'USER': return '内容由用户发布，经平台审核，只代表发布人的看法。'
    default: return '内容由城市运营发布，活动安排以详情页为准。'
  }
})

// Icons copied from the board ContentVideo.
const ICONS = {
  back: 'M15 5l-7 7 7 7',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7',
  play: 'M8 5l12 7-12 7z',
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  heart: 'M12 20s-7-4.6-9-9.1C1.7 7.7 3.8 5 6.7 5c2 0 3.6 1 5.3 3 1.7-2 3.3-3 5.3-3 2.9 0 5 2.7 3.7 5.9-2 4.5-9 9.1-9 9.1z',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v5M12 7.5h.01',
}

async function load(): Promise<void> {
  if (!props.videoId || !props.cityCode) {
    state.value = { kind: 'missing' }
    return
  }
  const requested = ++requestVersion
  seekController.reset()
  seekingUntil = 0
  pendingSeekSeconds = null
  lastSavedProgressAt = 0
  restoredProgressFor = ''
  playing.value = false
  videoActivated.value = false
  playbackFailed.value = false
  position.value = 0
  length.value = 0
  state.value = { kind: 'loading' }
  refs.value = null
  try {
    const loaded = await props.api.loadVideo(props.videoId, props.cityCode, props.accessToken)
    if (requested !== requestVersion) return
    state.value = { kind: 'ready', video: loaded }
    if (loaded.cityCode && !resolvedCity.value) {
      void platformCityApi.load().then((directory) => {
        if (unmounted || requested !== requestVersion) return
        const found = directory.provinces.flatMap((province) => province.cities).find((item) => item.code === loaded.cityCode)
        if (found) routeCity.value = { code: found.code, name: found.name }
      }).catch(() => undefined)
    }
    const views = await resolveContentRefs(loaded.refs, props.cityCode, contentLinkedApis)
    if (requested !== requestVersion) return
    refs.value = views
  } catch (error) {
    if (requested !== requestVersion) return
    const missing = error instanceof ApiRequestError && (error.status === 404 || error.status === 400)
    state.value = { kind: missing ? 'missing' : 'error' }
  }
}

async function refresh(token: string | null = props.accessToken): Promise<void> {
  if (unmounted || !props.videoId || !props.cityCode || state.value.kind !== 'ready') return
  const requested = requestVersion
  const currentRefresh = ++refreshVersion
  try {
    const loaded = await props.api.loadVideo(props.videoId, props.cityCode, token)
    if (unmounted || requested !== requestVersion || currentRefresh !== refreshVersion || liking.value || state.value.kind !== 'ready') {
      return
    }
    state.value = {
      kind: 'ready',
      video: {
        ...state.value.video,
        liked: loaded.liked,
        likeCount: loaded.likeCount,
        commentCount: loaded.commentCount,
        followingAuthor: loaded.followingAuthor,
      },
    }
  } catch (error) {
    if (unmounted || requested !== requestVersion || currentRefresh !== refreshVersion) return
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) {
      state.value = { kind: 'missing' }
    }
  }
}

function player() {
  return uni.createVideoContext(PLAYER_ID, instance?.proxy)
}

function saveCurrentProgress(force = false): void {
  const current = video.value
  if (!current || !videoActivated.value) return
  const now = Date.now()
  if (!force && now - lastSavedProgressAt < 5000) return
  lastSavedProgressAt = now
  saveVideoPlaybackPosition(current.videoId, position.value, total.value)
}

const showComments = ref(false)
function openComments() {
  pause()
  showComments.value = true
}
function countPosted() {
  if (video.value) video.value.commentCount++
}
function togglePlay(): void {
  if (!source.value) return
  if (!videoActivated.value) {
    void checkMpCellularVideoNotice()
    videoActivated.value = true
    return
  }
  if (playing.value) {
    saveCurrentProgress(true)
    player().pause()
  } else {
    player().play()
  }
}

function pause(): void {
  if (videoActivated.value && playing.value) {
    saveCurrentProgress(true)
    player().pause()
  }
}

async function retryPlayback(): Promise<void> {
  videoActivated.value = true
  playbackFailed.value = false
  playing.value = false
  position.value = 0
  await nextTick()
  player().play()
}

function onLoadedMetadata(event: Event): void {
  const duration = (event as Event & { detail?: { duration?: number } }).detail?.duration
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) length.value = duration
  if (pendingSeekSeconds !== null) {
    const targetSeconds = pendingSeekSeconds
    pendingSeekSeconds = null
    player().seek(targetSeconds)
    return
  }
  const current = video.value
  const clipTotal = typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration : total.value
  if (current && clipTotal >= 60 && restoredProgressFor !== current.videoId) {
    restoredProgressFor = current.videoId
    const saved = readVideoPlaybackPosition(current.videoId)
    if (saved >= 5 && saved < clipTotal - 5) {
      position.value = saved
      player().seek(saved)
      uni.showToast({ title: '已恢复上次播放进度', icon: 'none' })
    }
  }
}

function onTime(event: Event): void {
  const detail = (event as Event & { detail?: { currentTime?: number; duration?: number } }).detail
  if (typeof detail?.duration === 'number' && Number.isFinite(detail.duration) && detail.duration > 0) {
    length.value = detail.duration
  }
  if (seeking.value || Date.now() < seekingUntil) return
  position.value = detail?.currentTime || 0
  if (playing.value) saveCurrentProgress(false)
}

function readTrackRect(done: (rect: VideoTrackRect | null) => void): void {
  if (unmounted || typeof uni === 'undefined' || typeof uni.createSelectorQuery !== 'function') {
    done(null)
    return
  }
  const query = uni.createSelectorQuery().in(instance?.proxy)
  query.select('.video__track').boundingClientRect()
  query.exec((rects) => {
    const rect = Array.isArray(rects) ? rects[0] : rects
    done(typeof rect?.left === 'number' && typeof rect?.width === 'number' ? { left: rect.left, width: rect.width } : null)
  })
}

function applySeek(target: VideoSeekTarget): void {
  if (!canSeek.value) return
  seekingUntil = Date.now() + 250
  position.value = target.seconds
  if (!videoActivated.value) {
    pendingSeekSeconds = target.seconds
    videoActivated.value = true
    return
  }
  player().seek(target.seconds)
}

function onSeekKey(deltaSeconds: number): void {
  if (!canSeek.value) return
  const target = stepVideoSeekTarget(position.value, deltaSeconds, total.value)
  if (target) applySeek(target)
}

const seekController = createVideoSeekController({
  canSeek: () => canSeek.value,
  getDuration: () => total.value,
  readTrackRect,
  onPreview: (target, active) => {
    seeking.value = active
    seekPreview.value = target
  },
  onCommit: applySeek,
})

onBeforeUnmount(() => {
  saveCurrentProgress(true)
  unmounted = true
  seekController.reset()
})

async function toggleLike(): Promise<void> {
  const current = video.value
  if (!current || liking.value) return
  if (!props.accessToken) {
    emit('login')
    return
  }
  const want = !current.liked
  liking.value = true
  state.value = { kind: 'ready', video: { ...current, liked: want, likeCount: Math.max(0, current.likeCount + (want ? 1 : -1)) } }
  try {
    const result = await props.api.setLiked(current.videoId, want, props.accessToken)
    if (video.value) state.value = { kind: 'ready', video: { ...video.value, ...result } }
  } catch (error) {
    if (video.value) state.value = { kind: 'ready', video: { ...video.value, liked: current.liked, likeCount: current.likeCount } }
    if (error instanceof ApiRequestError && error.status === 401) emit('login')
    else uni.showToast({ title: '操作失败，请稍后重试', icon: 'none' })
  } finally {
    liking.value = false
  }
}

function openHome(): void {
  const target = home.value
  if (target.kind === 'PAGE') emit('open', target.url)
  else if (target.kind === 'NOTICE') uni.showToast({ title: target.message, icon: 'none' })
}

function share(): void {
  const current = video.value
  if (!current) return
  shareTarget.value = {
    videoId: current.videoId,
    title: current.title,
    owner: current.author.name,
    imageUrl: current.coverImage?.url ?? null,
    link: buildShareLink(buildContentVideoUrl(current.videoId, props.cityCode)),
  }
}

void load()

defineExpose({ refresh, pause })
</script>

<template>
  <view class="video" data-testid="content-video" :data-state="state.kind">
    <view class="video__nav" :style="videoNavStyle">
      <button class="video__nav-button video__reset" data-testid="content-video-back" :aria-label="singleEntry ? '返回首页' : '返回'" @click="onHeaderBack">
        <view class="video__nav-circle"><LineIcon :name="singleEntry ? 'tabHome' : undefined" :d="singleEntry ? undefined : ICONS.back" :size="20" color="#ffffff" :stroke-width="2" /></view>
      </button>
      <button v-if="video" class="video__nav-button video__reset" data-testid="content-video-share" aria-label="分享" aria-haspopup="dialog" @click="share">
        <view class="video__nav-circle"><LineIcon :d="ICONS.share" :size="20" color="#ffffff" /></view>
      </button>
    </view>

    <view v-if="state.kind === 'loading'" class="video__loading" aria-label="正在加载">
      <view class="video__skeleton video__skeleton--player" />
      <view class="video__skeleton" />
      <view class="video__skeleton" />
    </view>

    <view v-else-if="state.kind === 'missing' || state.kind === 'error'" class="video__state" data-testid="content-video-unavailable">
      <LineIcon :d="ICONS.info" :size="42" color="#b5bac1" />
      <text class="video__state-title">视频暂不可用</text>
      <text class="video__state-copy">
        {{ state.kind === 'missing' ? '视频已下线，或不在当前城市展示' : '视频加载失败，请检查网络后重试' }}
      </text>
      <button class="video__state-action video__reset" data-testid="content-video-recover" @click="state.kind === 'missing' ? emit('browse') : load()">
        {{ state.kind === 'missing' ? '看看其他内容' : '重新加载' }}
      </button>
    </view>

    <template v-else-if="video">
      <!-- Starts below the player (same height as .video__player). -->
      <AppHeadBacking top="calc(100vw * 9 / 16 + var(--status-bar-height))" />
      <view class="video__player" data-testid="content-video-player">
        <video
          v-if="videoActivated && source && !playbackFailed"
          :id="PLAYER_ID"
          class="video__media"
          :src="source"
          :poster="poster?.url ?? ''"
          :autoplay="true"
          :controls="false"
          :show-center-play-btn="false"
          :show-fullscreen-btn="false"
          :enable-progress-gesture="false"
          object-fit="contain"
          @play="playing = true"
          @pause="playing = false"
          @ended="playing = false"
          @error="playbackFailed = true"
          @loadedmetadata="onLoadedMetadata"
          @seeked="seekingUntil = 0"
          @timeupdate="onTime"
        />
        <image v-else-if="poster" class="video__media" :src="poster.url" mode="aspectFill" :aria-label="poster.alt" lazy-load />
        <button
          v-if="source && !playbackFailed"
          class="video__play video__reset"
          data-testid="content-video-play"
          :aria-label="playing ? '暂停' : '播放'"
          :aria-pressed="playing"
          @click="togglePlay"
        >
          <LineIcon :d="playing ? ICONS.pause : ICONS.play" :size="28" fill="#ffffff" color="#ffffff" />
        </button>
        <button v-else-if="playbackFailed" class="video__no-source video__retry video__reset" role="button" @click="retryPlayback">视频播放失败，重试播放</button>
        <text v-else class="video__no-source" data-testid="content-video-no-source">暂时没有可播放的视频</text>
        <view class="video__bar">
          <text class="video__clock" data-testid="content-video-clock-current">{{ formatPlayerClock(displayPosition) }}</text>
          <view
            :class="['video__track-hit', { 'video__track-hit--active': seeking, 'video__track-hit--disabled': !canSeek }]"
            data-testid="content-video-progress"
            role="slider"
            aria-label="播放进度"
            :tabindex="canSeek ? 0 : -1"
            :aria-valuemin="0"
            :aria-valuemax="Math.round(total)"
            :aria-valuenow="Math.round(displayPosition)"
            @touchstart.stop="seekController.onTouchStart"
            @touchmove.stop.prevent="seekController.onTouchMove"
            @touchend.stop="seekController.onTouchEnd"
            @touchcancel.stop="seekController.onTouchCancel"
            @mousedown.stop="seekController.onMouseDown"
            @keydown.left.stop.prevent="onSeekKey(-5)"
            @keydown.right.stop.prevent="onSeekKey(5)"
          >
            <view class="video__track"><view class="video__track-fill" :style="{ width: `${progress}%` }" /></view>
            <view v-if="seeking" class="video__track-thumb" :style="{ left: `${progress}%` }" />
          </view>
          <text class="video__clock" data-testid="content-video-clock-total">{{ formatPlayerClock(total) }}</text>
        </view>
      </view>

      <view class="video__main">
        <text class="video__title" role="heading" aria-level="1" data-testid="content-video-title">{{ video.title }}</text>
        <view class="video__author" data-testid="content-video-author" @click="openHome">
          <AuthorAvatar
            class="video__author-badge"
            data-testid="content-video-author-avatar"
            :author="video.author"
            :style="{ background: AUTHOR_AVATAR_COLORS[video.author.kind] }"
          />
          <view class="video__author-copy">
            <view class="video__author-line">
              <text class="video__author-name">{{ video.author.name }}</text>
              <text v-if="video.author.kind === 'USER'" class="video__contributor">用户投稿</text>
              <text v-if="video.sponsored" class="video__ad" data-testid="content-sponsored">广告</text>
            </view>
            <view class="video__author-meta-line">
              <text class="video__author-meta" data-testid="content-video-meta">{{ metaLine }}</text>
              <text v-if="video.sample" class="video__sample" data-testid="content-sample">示例</text>
            </view>
          </view>
          <PersonalFollow v-if="video.author.kind === 'USER'" />
          <button v-if="home.kind !== 'NONE'" class="video__home video__reset" data-testid="content-video-home" @click.stop="openHome">{{ homeLabel }}</button>
        </view>
        <text v-if="video.caption" class="video__caption" data-testid="content-video-caption">{{ video.caption }}</text>
        <text v-if="video.tags.length" class="video__tags">{{ formatVideoTags(video.tags) }}</text>
        <view class="detail-actions">
          <WorkMenu @open="pause" />
          <button class="video__reset detail-comment" data-testid="video-detail-comments" @tap="openComments">
            <LineIcon name="chat" :size="16" />{{ video.commentCount ? video.commentCount + ' 条评论' : '写评论' }}
          </button>
        </view>
      </view>

      <view v-if="refs === null && video.refs.length" class="video__refs" aria-label="正在读取内容中提到的商品和服务">
        <text class="video__refs-title">内容中提到</text>
        <view v-for="mention in video.refs" :key="`${mention.type}:${mention.refId}`" class="video__ref video__ref--loading" />
      </view>
      <view v-else-if="refs && refs.length" class="video__refs" data-testid="content-video-refs">
        <text class="video__refs-title" role="heading" aria-level="2">内容中提到</text>
        <button
          v-for="(item, index) in refs"
          :key="item.key"
          class="video__ref video__reset"
          :data-testid="`content-ref-${item.refId}`"
          :data-type="item.type"
          @click="emit('open', item.url)"
        >
          <view
            :class="['video__ref-thumb', { 'video__ref-thumb--contain': item.imagePadded }]"
            :style="{ background: item.imagePadded ? '#fff0e3' : item.imageContain ? '#f0edff' : item.imageUrl ? '#eef2f8' : item.tagTone.background }"
          >
            <image v-if="item.imageUrl" class="video__ref-image" :src="item.imageUrl" :mode="item.imageContain ? 'aspectFit' : 'aspectFill'" :aria-label="item.title" lazy-load />
            <text v-else class="video__ref-initial" :style="{ color: item.tagTone.color }">{{ item.tag }}</text>
          </view>
          <view class="video__ref-copy">
            <view class="video__ref-line">
              <text class="video__ref-tag" :style="{ background: item.tagTone.background, color: item.tagTone.color }">{{ item.tag }}</text>
              <text class="video__ref-title">{{ item.title }}</text>
            </view>
            <view v-if="item.price" class="video__ref-price">
              <text class="video__ref-amount">{{ item.price.amount }}</text>
              <text v-if="item.price.unit">{{ item.price.unit }}</text>
            </view>
          </view>
          <!-- The board: the first mention carries the orange button, the next ones an outlined one. -->
          <text :class="['video__ref-action', { 'video__ref-action--primary': index === 0 }]">{{ item.actionLabel }}</text>
        </button>
        <text class="video__footnote" data-testid="content-video-footnote">{{ footnote }}</text>
      </view>
      <view v-else-if="refs !== null" class="video__refs">
        <text class="video__footnote" data-testid="content-video-footnote">{{ footnote }}</text>
      </view>

      <view class="video__bottom">
        <FavoriteButton
          v-if="FAVORITE_PREVIEW_ENABLED"
          type="CONTENT"
          :target-id="video.videoId"
          :city-code="cityCode"
          :return-url="buildContentVideoUrl(video.videoId, cityCode)"
          icon="star"
        />
        <button
          class="video__like video__reset"
          data-testid="content-video-like"
          :aria-pressed="video.liked"
          :aria-label="video.liked ? '取消点赞' : '点赞'"
          @click="toggleLike"
        >
          <LineIcon :d="ICONS.heart" :size="22" :color="video.liked ? '#ff6a00' : '#536178'" :fill="video.liked ? '#ff6a00' : undefined" />
          <text :style="{ color: video.liked ? '#ff6a00' : '#536178' }">{{ video.likeCount ? formatVideoCount(video.likeCount) : '点赞' }}</text>
        </button>
        <button v-if="secondaryRef" class="video__secondary video__reset" data-testid="content-video-secondary" @click="emit('open', secondaryRef.url)">
          {{ secondaryRef.actionLabel }}
        </button>
        <button v-if="primaryRef" class="video__primary video__reset" data-testid="content-video-primary" @click="emit('open', primaryRef.url)">
          {{ primaryRef.actionLabel }}
        </button>
        <button v-else-if="refs !== null" class="video__primary video__reset" data-testid="content-video-stream" @click="emit('stream', video.videoId)">
          看更多视频
        </button>
      </view>
    </template>

    <DetailComments v-if="showComments && video" :key="video.videoId" :id="video.videoId"
      :count="video.commentCount" :access-token="accessToken" @close="showComments = false"
      @login="emit('login')" @posted="countPosted" />
    <VideoShareSheet :target="shareTarget" :load-share-code="api.loadShareCode" @close="shareTarget = null" />
  </view>
</template>

<style scoped>
/* Sizes and colours follow the 2026-11-14 prototype board ContentVideo (390 wide). */
.video {
  position: relative;
  min-height: 100vh;
  padding-bottom: calc(80px + env(safe-area-inset-bottom));
  color: #202c42;
  background: #f5f7fc;
  box-sizing: border-box;
  font-family:
    "PingFang SC", "Noto Sans SC", system-ui, -apple-system, BlinkMacSystemFont,
    "Microsoft YaHei", sans-serif;
}

.video__reset {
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

.video__reset::after {
  border: 0;
}

.video__nav {
  position: fixed;
  z-index: 20;
  top: calc(var(--status-bar-height) + 4px);
  right: 8px;
  left: 8px;
  display: flex;
  justify-content: space-between;
  pointer-events: none;
}

.video__nav-button {
  display: flex;
  width: 44px;
  height: 44px;
  /* #ifdef MP-WEIXIN */
  width: 34px;
  height: 34px;
  /* #endif */
  align-items: center;
  justify-content: center;
  pointer-events: auto;
}

.video__nav-circle {
  display: flex;
  width: 36px;
  height: 36px;
  /* #ifdef MP-WEIXIN */
  width: 32px;
  height: 32px;
  /* #endif */
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.35);
}

.video__player {
  position: relative;
  /* The picture is 16:9: a fixed 240px left black bands above and below it on a 390-wide screen. */
  height: calc(100vw * 9 / 16 + var(--status-bar-height));
  padding-top: var(--status-bar-height);
  box-sizing: border-box;
  background: #202c42;
}

.video__media {
  display: block;
  width: 100%;
  height: 100%;
}

.video__play {
  position: absolute;
  top: calc(50% + var(--status-bar-height) / 2);
  left: 50%;
  display: flex;
  width: 64px;
  height: 64px;
  align-items: center;
  justify-content: center;
  margin: -32px 0 0 -32px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.45);
}

.video__no-source {
  position: absolute;
  top: calc(50% + var(--status-bar-height) / 2);
  right: 16px;
  left: 16px;
  margin-top: -10px;
  color: rgba(255, 255, 255, 0.85);
  font-size: 13px;
  text-align: center;
}

.video__retry {
  width: fit-content;
  margin: -22px auto 0;
  padding: 0 16px;
  border-radius: 22px;
  background: rgba(0, 0, 0, 0.75);
  line-height: 44px;
}

.video__bar {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 20px 12px 10px;
  color: #ffffff;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.55) 100%);
  font-size: 12px;
  line-height: 17px;
  pointer-events: none;
}

.video__clock {
  flex-shrink: 0;
}

.video__track-hit {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  height: 28px;
  margin: -12px 0;
  align-items: center;
  cursor: pointer;
  pointer-events: auto;
  touch-action: none;
}

.video__track-hit--disabled {
  cursor: default;
  pointer-events: none;
}

.video__track {
  width: 100%;
  height: 3px;
  overflow: hidden;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.35);
}

.video__track-hit--active .video__track {
  height: 5px;
}

.video__track-fill {
  height: 100%;
  border-radius: 2px;
  background: #ff6a00;
}

.video__track-thumb {
  position: absolute;
  top: 50%;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  box-sizing: border-box;
  background: #ff6a00;
  pointer-events: none;
}

.video__main {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px 16px;
  background: #ffffff;
}

.video__title {
  font-size: 20px;
  font-weight: 700;
  line-height: 28px;
  overflow-wrap: anywhere;
}

.video__author {
  display: flex;
  min-height: 44px;
  align-items: center;
  gap: 10px;
}

.video__author-badge {
  display: flex;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: #ffffff;
  font-size: 15px;
  font-weight: 700;
  line-height: 1;
  text-align: center;
}

.video__author-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.video__author-line,
.video__author-meta-line {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.video__contributor {
  flex-shrink: 0;
  color: #667388;
  font-size: 12px;
  font-weight: 400;
  white-space: nowrap;
}

.video__author-name {
  min-width: 0;
  overflow: hidden;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.video__ad {
  flex-shrink: 0;
  padding: 0 4px;
  border: 1px solid #c9d3e1;
  border-radius: 4px;
  color: #627187;
  font-size: 11px;
  line-height: 15px;
  white-space: nowrap;
}

.video__author-meta {
  color: #738096;
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
}

.video__sample {
  flex-shrink: 0;
  color: #738096;
  font-size: 11px;
  line-height: 17px;
}

.video__home {
  flex-shrink: 0;
  height: 30px;
  padding: 0 14px;
  border: 1px solid #ff6a00;
  border-radius: 999px;
  box-sizing: border-box;
  color: #ba470b;
  font-size: 13px;
  font-weight: 500;
  line-height: 28px;
  white-space: nowrap;
}

.video__caption {
  color: #536178;
  font-size: 14px;
  line-height: 24px;
  overflow-wrap: anywhere;
}

.video__tags {
  color: #1d63c4;
  font-size: 13px;
  line-height: 20px;
  overflow-wrap: anywhere;
}

.video__refs {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px 16px;
}

.video__refs-title {
  font-size: 16px;
  font-weight: 700;
  line-height: 22px;
}

.video__ref {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: var(--app-card-shadow);
}

.video__ref--loading {
  height: 84px;
  box-sizing: border-box;
  background: linear-gradient(90deg, #eef1f6 25%, #f6f8fb 50%, #eef1f6 75%);
}

.video__ref-thumb {
  display: flex;
  flex-shrink: 0;
  width: 60px;
  height: 60px;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 10px;
}

.video__ref-thumb--contain {
  padding: 10px;
  box-sizing: border-box;
}

.video__ref-image {
  width: 100%;
  height: 100%;
}

.video__ref-initial {
  font-size: 13px;
  font-weight: 700;
}

.video__ref-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 6px;
}

.video__ref-line {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.video__ref-tag {
  flex-shrink: 0;
  padding: 0 5px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}

.video__ref-title {
  min-width: 0;
  overflow: hidden;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.video__ref-price {
  display: flex;
  align-items: baseline;
  gap: 3px;
  color: #627187;
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
}

.video__ref-amount {
  color: #e85400;
  font-size: 16px;
  font-weight: 700;
  line-height: 22px;
}

.video__ref-action {
  flex-shrink: 0;
  height: 36px;
  padding: 0 14px;
  border: 1px solid #159a70;
  border-radius: 999px;
  box-sizing: border-box;
  color: #11804a;
  font-size: 14px;
  font-weight: 500;
  line-height: 34px;
  white-space: nowrap;
}

.video__ref-action--primary {
  border-color: #ff6a00;
  color: #ffffff;
  background: #ff6a00;
}

.video__footnote {
  color: #738096;
  font-size: 12px;
  line-height: 17px;
}

.video__bottom {
  position: fixed;
  z-index: 15;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
  border-top: 1px solid #e5ebf3;
  background: #ffffff;
  box-shadow: var(--app-bar-shadow);
}

.video__like {
  display: flex;
  flex-shrink: 0;
  width: 46px;
  height: 46px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-size: 11px;
  line-height: 15px;
  white-space: nowrap;
}

.video__secondary,
.video__primary {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  height: 46px;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  box-sizing: border-box;
  font-size: 16px;
  font-weight: 500;
  white-space: nowrap;
}

.video__secondary {
  border: 1.5px solid #ff6a00;
  color: #ba470b;
  background: #ffffff;
}

.video__primary {
  color: #ffffff;
  background: #ff6a00;
}

.video__loading {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.video__skeleton {
  height: 72px;
  margin: 0 16px;
  border-radius: 12px;
  background: linear-gradient(90deg, #eef1f6 25%, #f6f8fb 50%, #eef1f6 75%);
}

.video__skeleton--player {
  height: calc(100vw * 9 / 16 + var(--status-bar-height));
  margin: 0;
  border-radius: 0;
}

.video__state {
  display: flex;
  min-height: 70vh;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 0 24px;
  text-align: center;
}

.video__state-title {
  font-size: 16px;
  font-weight: 600;
}

.video__state-copy {
  color: #738096;
  font-size: 13px;
}

.video__state-action {
  min-height: 40px;
  margin-top: 6px;
  padding: 0 20px;
  border: 1px solid #ff6a00;
  border-radius: 999px;
  color: #ba470b;
  font-size: 14px;
  line-height: 38px;
  text-align: center;
}
.detail-actions, .detail-comment { display: flex; align-items: center; gap: 5px; }
.detail-actions { justify-content: space-between; }
.detail-comment { font-size: 14px; padding: 7px 12px; border-radius: 20px; background: #f4f5f6; }
</style>
