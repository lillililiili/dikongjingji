<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'

import { platformCityApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import CircleFeed from '../../../circle/CircleFeed.vue'
import { go as circleGo, canWrite, takeCircleEntry } from '../../../circle/circle'
import { CIRCLE_PREVIEW_ENABLED } from '../../../circle/application/circle-preview'
import CitySelectionSheet from '@/shared/city/presentation/CitySelectionSheet.vue'
import { useCitySheet } from '@/shared/city/presentation/use-city-sheet'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import LineIcon from '@/shared/ui/LineIcon.vue'

import {
  AUTHOR_AVATAR_COLORS,
  CONTENT_KIND_LABELS,
  DISCOVER_CHANNEL_LABELS,
  NEWS_CATEGORIES,
  type NewsCategory,
  newsLabel,
  DISCOVER_CHANNEL_NOTES,
  DISCOVER_EMPTY_TEXT,
  articleCoverTone,
  formatContentDay,
  isWaterfallChannel,
  shortCityName,
  splitWaterfallColumns,
} from '../../application/content-view'
import {
  createDiscoverFeedLoader,
  createDiscoverFeedSource,
  emptyDiscoverFeed,
  type DiscoverFeedLoader,
  type DiscoverFeedState,
} from '../../application/discover-feed'
import { formatVideoCount } from '../../application/video-view'
import { channelStartVideo } from '../../application/discover-video-entry'
import { contentVideoApi } from '../../data/content-video-api-client'
import { visibleCards } from '../../data/social-api'
import { contentApi } from '../../data/content-api-client'
import {
  DISCOVER_CHANNELS,
  type ContentArticleCard,
  type ContentImage,
  type DiscoverChannel,
} from '../../domain/content'
import ContentThumb from '../shared/ContentThumb.vue'
import AuthorAvatar from '../shared/AuthorAvatar.vue'
import DiscoverVideoCard from './DiscoverVideoCard.vue'

const emit = defineEmits<{
  openArticle: [articleId: string, cityCode: string]
  // A video opens the vertical stream at that video.
  openVideo: [videoId: string, cityCode: string]
  search: [channel: DiscoverChannel]
  publish: [kind: 'VIDEO' | 'KNOWLEDGE' | 'MINE']
}>()

const currentCityStore = useCurrentCityStore()
const props = defineProps<{ initialChannel?: DiscoverChannel }>()
const channel = ref<DiscoverChannel>(props.initialChannel ?? 'RECOMMEND')
type DiscoverTab = DiscoverChannel | 'CIRCLE'
const tabs: readonly DiscoverTab[] = CIRCLE_PREVIEW_ENABLED
  ? ['RECOMMEND', 'CIRCLE', 'VIDEO', 'KNOWLEDGE'] : DISCOVER_CHANNELS
const circle = ref(false)
const circleView = ref<InstanceType<typeof CircleFeed>>()
const circleActive = ref(true)
const selected = computed<DiscoverTab>(() => circle.value ? 'CIRCLE' : channel.value)
const newsCategory = ref<NewsCategory>()
const sections = [{ code: undefined, label: '全部' }, ...NEWS_CATEGORIES]
const feeds = reactive<Record<DiscoverChannel, DiscoverFeedState>>({
  RECOMMEND: emptyDiscoverFeed('RECOMMEND', ''),
  VIDEO: emptyDiscoverFeed('VIDEO', ''),
  KNOWLEDGE: emptyDiscoverFeed('KNOWLEDGE', ''),
})
const scrollPositions = new Map<DiscoverChannel, number>()
let currentScrollTop = 0

const cityCode = computed(() => currentCityStore.currentCity?.code ?? '')
const cityLabel = computed(() => shortCityName(currentCityStore.currentCity?.name) || '选择城市')

function createChannelLoader(target: DiscoverChannel): DiscoverFeedLoader {
  return createDiscoverFeedLoader({
    source: createDiscoverFeedSource({ content: contentApi, visible: visibleCards, newsCategory: () => newsCategory.value }),
    getState: () => feeds[target],
    setState: (state) => {
      if (state.cityCode && cityCode.value && state.cityCode !== cityCode.value) return
      feeds[target] = state
    },
  })
}

const loaders: Record<DiscoverChannel, DiscoverFeedLoader> = {
  RECOMMEND: createChannelLoader('RECOMMEND'),
  VIDEO: createChannelLoader('VIDEO'),
  KNOWLEDGE: createChannelLoader('KNOWLEDGE'),
}
const feed = computed(() => feeds[channel.value])

const citySheet = useCitySheet(platformCityApi, () => refresh())
const {
  isOpen: citySheetOpen,
  directory: cityDirectory,
  isLoading: cityDirectoryLoading,
  error: cityDirectoryError,
  recentCities,
  isRelocating,
} = citySheet

const view = computed<'loading' | 'error' | 'empty' | 'list' | 'no-city'>(() => {
  if (!cityCode.value) return 'no-city'
  const status = feed.value.status
  if (status === 'idle' || status === 'loading') return 'loading'
  if (status === 'error') return 'error'
  return feed.value.entries.length ? 'list' : 'empty'
})
const isGrid = computed(() => isWaterfallChannel(feed.value.channel))
const columns = computed(() => splitWaterfallColumns(feed.value.entries))

function reload(): void {
  if (!cityCode.value) return
  const active = channel.value
  void loaders[active].reload(active, cityCode.value, false)
}

function chooseCategory(next?: NewsCategory): void {
  if (channel.value !== 'KNOWLEDGE' || newsCategory.value === next) return
  newsCategory.value = next
  scrollPositions.set('KNOWLEDGE', 0)
  currentScrollTop = 0
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  reload()
}

function tabLabel(code: DiscoverTab): string {
  if (code === 'CIRCLE') return '飞行圈'
  return DISCOVER_CHANNEL_LABELS[code]
}

const publishing = ref(false)
const single = computed(() => feed.value.entries.length === 1 && !feed.value.hasMore)
const canRecommend = computed(() => channel.value !== 'RECOMMEND'
  && feeds.RECOMMEND.entries.length > 0)
let playbackRequest = 0
let pageActive = true

function cancelPlayback(): void {
  playbackRequest++
}

function deactivate(): void {
  pageActive = false
  circleActive.value = false
  cancelPlayback()
}

function shareNew(): void {
  cancelPlayback()
  publishing.value = true
}

function publish(kind: 'VIDEO' | 'KNOWLEDGE' | 'MINE'): void {
  cancelPlayback()
  publishing.value = false
  emit('publish', kind)
}

function postCircle() {
  publishing.value = false
  circleGo('edit', { cityCode: cityCode.value })
}

async function pickChannel(next: DiscoverTab): Promise<void> {
  if (next === 'CIRCLE') {
    cancelPlayback()
    if (circle.value) void circleView.value?.refresh()
    else {
      scrollPositions.set(channel.value, readScrollTop())
      circle.value = true
      uni.pageScrollTo({ scrollTop: 0, duration: 0 })
    }
    return
  }
  if (circle.value) {
    circle.value = false
    if (next === channel.value && next !== 'VIDEO') {
      void nextTick(() => uni.pageScrollTo({ scrollTop: scrollPositions.get(next) ?? 0, duration: 0 }))
      refresh()
      return
    }
  }
  if (next === channel.value && feeds[next].status === 'loading') return
  const play = next === 'VIDEO' && channel.value !== 'VIDEO'
  const request = ++playbackRequest
  const city = cityCode.value
  await selectChannel(next)
  if (!play || !city || request !== playbackRequest || city !== cityCode.value) return
  const videos = feeds.VIDEO
  if (videos.cityCode !== city || videos.status !== 'ready') return
  const ids = videos.entries.filter(card => card.kind === 'VIDEO').map(card => card.articleId)
  const id = await channelStartVideo(city, ids, videos.hasMore, videoId => contentVideoApi.loadVideo(videoId, city, null))
  if (id && request === playbackRequest && city === cityCode.value && channel.value === 'VIDEO') {
    emit('openVideo', id, city)
  }
}

function openCard(id: string): void {
  cancelPlayback()
  emit('openVideo', id, feed.value.cityCode)
}

function selectCity(): void {
  cancelPlayback()
  citySheet.open()
}

function search(): void {
  cancelPlayback()
  emit('search', channel.value)
}

function resetOtherChannels(nextCity: string): void {
  for (const code of DISCOVER_CHANNELS) {
    if (code !== channel.value && feeds[code].cityCode !== nextCity) {
      feeds[code] = emptyDiscoverFeed(code, '')
    }
  }
}

function readScrollTop(): number {
  let top = currentScrollTop
  // #ifdef H5
  if (typeof window !== 'undefined') top = window.scrollY
  // #endif
  return top
}

function setScrollTop(scrollTop: number): void {
  currentScrollTop = scrollTop
}

/** On show: refreshes silently on return in the same city, or reloads when the city changed. */
function refresh(target?: DiscoverChannel): void {
  pageActive = true
  circleActive.value = true
  if (CIRCLE_PREVIEW_ENABLED && takeCircleEntry() && !target) circle.value = true
  if (target) circle.value = false
  if (circle.value) return
  if (target === 'KNOWLEDGE' && newsCategory.value) {
    newsCategory.value = undefined
    feeds.KNOWLEDGE = emptyDiscoverFeed('KNOWLEDGE', '')
  }
  if (target && target !== channel.value) {
    void selectChannel(target)
    return
  }
  if (!cityCode.value) return
  const active = channel.value
  const current = feeds[active]
  if (current.cityCode !== cityCode.value) {
    newsCategory.value = undefined
    scrollPositions.clear()
    currentScrollTop = 0
    resetOtherChannels(cityCode.value)
    uni.pageScrollTo({ scrollTop: 0, duration: 0 })
    void nextTick(() => {
      if (pageActive && currentScrollTop === 0) {
        uni.pageScrollTo({ scrollTop: 0, duration: 0 })
      }
    })
    void loaders[active].reload(active, cityCode.value, false)
    return
  }
  if (current.status === 'idle') {
    void loaders[active].reload(active, cityCode.value, false)
    return
  }
  if (current.status === 'ready') {
    void loaders[active].reload(active, cityCode.value, true)
  }
}

function loadMore(): void {
  if (circle.value) void circleView.value?.loadMore()
  else void loaders[channel.value].loadMore()
}

async function selectChannel(next: DiscoverChannel): Promise<void> {
  if (!cityCode.value) {
    channel.value = next
    return
  }
  if (next === channel.value) {
    if (feeds[next].status === 'loading') return
    scrollPositions.set(next, 0)
    currentScrollTop = 0
    uni.pageScrollTo({ scrollTop: 0, duration: 200 })
    void loaders[next].reload(next, cityCode.value, feeds[next].status === 'ready')
    return
  }
  scrollPositions.set(channel.value, readScrollTop())
  channel.value = next
  const targetFeed = feeds[next]
  if (targetFeed.cityCode !== cityCode.value || targetFeed.status !== 'ready') {
    scrollPositions.set(next, 0)
    currentScrollTop = 0
    uni.pageScrollTo({ scrollTop: 0, duration: 0 })
    await loaders[next].reload(next, cityCode.value, false)
    return
  }
  const savedTop = scrollPositions.get(next) ?? 0
  currentScrollTop = savedTop
  void nextTick(() => {
    if (channel.value === next) {
      uni.pageScrollTo({ scrollTop: savedTop, duration: 0 })
    }
  })
  if (targetFeed.status === 'ready') {
    await loaders[next].reload(next, cityCode.value, true)
  }
}

function articleSub(article: ContentArticleCard): string {
  return article.author.name
}

function articleImage(article: ContentArticleCard): (ContentImage & { cutout?: boolean }) | null {
  return article.coverImage ?? null
}

// Icons copied from the board Discover.
const ICONS = {
  caret: 'M6 9l6 6 6-6z',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v5M12 7.5h.01',
}

function openArticle(article: ContentArticleCard): void {
  emit('openArticle', article.articleId, feed.value.cityCode)
}

// The App's city can change on another tab (首页, a catalog); the list follows it once shown.
watch(cityCode, () => {
  cancelPlayback()
  if (pageActive) refresh()
}, { immediate: true })

defineExpose({ loadMore, refresh, setScrollTop, cancelPlayback, deactivate })
</script>

<template>
  <view class="discover" data-testid="content-discover" :data-channel="selected" :data-state="feed.status">
    <view class="discover__top">
      <view class="discover__head" :class="{'has-circle': CIRCLE_PREVIEW_ENABLED}">
        <button
          class="discover__city"
          data-testid="discover-city"
          aria-haspopup="dialog"
          :aria-label="`切换城市，当前${cityLabel}`"
          @click="selectCity"
        >
          <text>{{ cityLabel }}</text>
          <LineIcon :d="ICONS.caret" :size="14" fill="#202c42" />
        </button>
        <view class="discover__tabs" role="tablist" aria-label="内容频道">
          <button
            v-for="code in tabs"
            :key="code"
            :class="['discover__tab', { 'discover__tab--on': code === selected }]"
            role="tab"
            :aria-selected="code === selected"
            :data-testid="`discover-channel-${code.toLowerCase()}`"
            @click="pickChannel(code)"
          >
            <text>{{ tabLabel(code) }}</text>
            <view v-if="code === selected" class="discover__tab-bar" />
          </button>
        </view>
        <button class="discover__search" data-testid="discover-search" :aria-label="circle ? '搜索飞行圈' : '搜索'" @click="circle ? circleView?.search() : search()">
          <LineIcon name="search" :size="22" color="#202c42" :stroke-width="1.8" />
        </button>
        <button v-if="!circle || canWrite" class="discover__publish" data-testid="discover-publish"
          :aria-label="circle ? '飞行圈发帖' : '发布'" :aria-haspopup="circle ? undefined : 'dialog'"
          @click="circle ? circleView?.create() : shareNew()">
          <view class="discover__plus"><LineIcon name="plus" :size="20" color="#fff" :stroke-width="2.4" /></view>
        </button>
      </view>
      <view v-if="!circle && channel === 'KNOWLEDGE'" class="sections" role="group" aria-label="资讯分类">
        <button
          v-for="item in sections" :key="item.label"
          :data-testid="`news-category-${item.code ?? 'ALL'}`"
          :class="{ selected: newsCategory === item.code }"
          :aria-pressed="newsCategory === item.code"
          @click="chooseCategory(item.code)"
        ><text>{{ item.label }}</text></button>
      </view>
    </view>

    <CircleFeed v-if="circle" ref="circleView" :active="circleActive" :city-code="cityCode" :city-name="cityLabel" />
    <view v-else class="discover__body" :class="{ news: channel === 'KNOWLEDGE' }">
      <view v-if="view === 'no-city'" class="discover__state" data-testid="discover-no-city">
        <LineIcon name="pin" :size="36" color="#b5bac1" />
        <text class="discover__state-title">先选择城市</text>
        <button class="discover__state-action" @click="selectCity">选择城市</button>
      </view>

      <template v-else-if="view === 'loading'">
        <view v-for="index in 3" :key="index" class="discover__skeleton" data-testid="discover-loading" />
      </template>

      <view v-else-if="view === 'error'" class="discover__state" data-testid="discover-error">
        <LineIcon :d="ICONS.info" :size="36" color="#b5bac1" />
        <text class="discover__state-title">内容加载失败</text>
        <text class="discover__state-copy">请检查网络后重试</text>
        <button class="discover__state-action" data-testid="discover-retry" @click="reload">重新加载</button>
      </view>

      <view v-else-if="view === 'empty' && feed.hasMore" class="discover__state">
        <text class="discover__state-title">本页没有可见内容</text>
        <button class="discover__state-action" :disabled="feed.loadingMore" @click="loadMore">
          {{ feed.loadingMore ? '加载中…' : feed.loadMoreFailed ? '重新加载' : '查看更多' }}
        </button>
      </view>

      <view v-else-if="view === 'empty' && channel === 'KNOWLEDGE' && newsCategory" class="discover__state" data-testid="discover-empty">
        <text class="discover__state-title">暂时没有这类资讯</text>
        <button class="discover__state-action" @click="chooseCategory()">查看全部资讯</button>
      </view>

      <view v-else-if="view === 'empty'" class="discover__state" data-testid="discover-empty">
        <view class="discover__empty-icon">
          <LineIcon :name="channel === 'VIDEO' ? 'play' : 'doc'" :size="32" color="#e96112" />
        </view>
        <text class="discover__state-title">{{ channel === 'VIDEO' ? cityLabel + '还没有视频' : DISCOVER_EMPTY_TEXT[feed.channel] }}</text>
        <text class="discover__state-copy">{{ channel === 'VIDEO' ? '拍一段设备实测，分享给同城的人' : '分享你的使用经验，帮同城的人少走弯路' }}</text>
        <button v-if="channel === 'VIDEO'" class="discover__primary discover__primary--video" @click="publish('VIDEO')">
          <LineIcon name="plus" :size="20" color="#fff" :stroke-width="2.2" />
          <text>发布视频</text>
        </button>
        <button v-else-if="channel === 'KNOWLEDGE'" class="discover__primary" @click="publish('KNOWLEDGE')">资讯投稿</button>
        <button v-else class="discover__primary" @click="shareNew">发布内容</button>
        <button v-if="canRecommend" class="discover__secondary" @click="pickChannel('RECOMMEND')">看看推荐 ›</button>
        <button v-else class="discover__secondary" @click="selectCity">切换城市 ›</button>
      </view>

      <template v-else>
        <view v-if="isGrid" :class="['discover__grid', { 'discover__grid--single': single }]" data-testid="discover-grid">
          <view v-for="(column, columnIndex) in columns" :key="columnIndex" class="discover__column">
            <template v-for="article in column" :key="article.articleId">
              <DiscoverVideoCard
                v-if="article.kind === 'VIDEO'"
                :card="article"
                :wide="single"
                @open="openCard(article.articleId)"
              />
              <button
                v-else
                class="discover__card"
                :data-testid="`discover-article-${article.articleId}`"
                @click="openArticle(article)"
              >
                <view :class="['discover__card-cover', { 'discover__card-cover--image': articleImage(article) }]">
                  <ContentThumb
                    :image="articleImage(article)"
                    :tone="articleCoverTone(article)"
                    :tag="CONTENT_KIND_LABELS[article.kind]"
                    :title="article.title"
                  />
                </view>
                <text v-if="articleImage(article)" class="discover__card-title">{{ article.title }}</text>
                <view class="discover__card-meta">
                  <AuthorAvatar class="discover__avatar" :author="article.author" :style="{ background: AUTHOR_AVATAR_COLORS[article.author.kind] }" />
                  <text class="discover__card-author">{{ article.author.name }}</text>
                  <text v-if="article.sample" class="discover__sample" data-testid="content-sample">示例</text>
                  <text v-if="article.sponsored" class="discover__ad" data-testid="content-sponsored">广告</text>
                  <text class="discover__card-date">{{ formatContentDay(article.publishedAt) }}</text>
                </view>
              </button>
            </template>
          </view>
        </view>

        <template v-else>
          <button
            v-for="(article, index) in feed.entries"
            :key="article.articleId"
            :class="['discover__row', { 'discover__row--lead': index === 0 && articleImage(article) }]"
            :data-testid="`discover-article-${article.articleId}`"
            @click="openArticle(article)"
          >
            <view v-if="articleImage(article)" class="discover__row-thumb">
              <ContentThumb
                :image="articleImage(article)"
                :tone="articleCoverTone(article)"
                :tag="article.newsCategory ? newsLabel(article.newsCategory)
                  : index === 0 && article.coverImage && feed.entries.length > 1 ? '精选资讯' : CONTENT_KIND_LABELS[article.kind]"
              />
            </view>
            <view class="discover__row-copy">
              <text class="discover__row-title">{{ article.title }}</text>
              <view class="discover__row-sub">
                <AuthorAvatar class="discover__avatar" :author="article.author" :style="{ background: AUTHOR_AVATAR_COLORS[article.author.kind] }" />
                <text class="discover__row-sub-text">{{ articleSub(article) }}</text>
                <text v-if="article.sponsored" class="discover__ad" data-testid="content-sponsored">广告</text>
                <text v-if="article.sample" class="discover__sample" data-testid="content-sample">示例</text>
                <text class="discover__row-date">{{ formatContentDay(article.publishedAt) }}</text>
                <text v-if="article.likeCount" class="discover__likes">{{ formatVideoCount(article.likeCount) }} 赞</text>
              </view>
            </view>
          </button>
        </template>

        <view v-if="feed.loadingMore" class="discover__more" data-testid="discover-loading-more">正在加载…</view>
        <button v-else-if="feed.loadMoreFailed" class="discover__more discover__more--retry" data-testid="discover-more-retry" @click="loadMore">
          加载失败，点此重试
        </button>
        <view v-else-if="!feed.hasMore && feed.entries.length > 1" class="discover__more" data-testid="discover-no-more">没有更多内容了</view>
        <button v-if="single" class="discover__invite" @click="publish(channel === 'VIDEO' ? 'VIDEO' : 'KNOWLEDGE')">
          <text>分享你的使用经验，帮更多人了解无人机和机器人。</text>
          <text>{{ channel === 'VIDEO' ? '发布视频' : '资讯投稿' }} ›</text>
        </button>
        <text v-if="channel === 'KNOWLEDGE'" class="discover__note">{{ DISCOVER_CHANNEL_NOTES.KNOWLEDGE }}</text>
      </template>
    </view>

    <view v-if="publishing" class="discover__mask" @click="publishing = false" @touchmove.stop.prevent>
      <view role="dialog" aria-label="分享新内容" aria-modal="true" class="discover__sheet" @click.stop>
        <view class="discover__sheet-head">
          <text>分享新内容</text>
          <button aria-label="关闭" @click="publishing = false">×</button>
        </view>
        <text v-if="cityCode" class="discover__sheet-hint">审核通过后，内容将在{{ cityLabel }}公开展示。</text>
        <button data-testid="publish-video" @click="publish('VIDEO')">
          <LineIcon name="play" color="#ed620a" :size="22" />发布视频<text>›</text>
        </button>
        <button data-testid="publish-knowledge" @click="publish('KNOWLEDGE')">
          <LineIcon name="edit" color="#ed620a" :size="22" />资讯投稿<text>›</text>
        </button>
        <button v-if="canWrite" data-testid="publish-circle" @click="postCircle">
          <LineIcon name="chat" color="#ed620a" :size="22" />飞行圈发帖<text>›</text>
        </button>
        <button data-testid="publish-mine" @click="publish('MINE')">
          <LineIcon d="M4 5h16v15H4zM8 3v4M16 3v4M8 11h8M8 15h5" :size="22" />我的发布<text>›</text>
        </button>
      </view>
    </view>

    <CitySelectionSheet
      v-if="citySheetOpen"
      :directory="cityDirectory"
      :current-city="currentCityStore.currentCity"
      :located-city-name="currentCityStore.locatedCityName"
      :recent-cities="recentCities"
      :loading="cityDirectoryLoading"
      :error="cityDirectoryError"
      :relocating="isRelocating"
      @close="citySheet.close"
      @retry="citySheet.loadDirectory"
      @relocate="citySheet.relocate"
      @select="citySheet.select"
    />
  </view>
</template>

<style scoped>
.discover[data-channel="KNOWLEDGE"] { background: #fff; }

.discover {
  min-height: 100vh;
  padding-bottom: var(--app-root-tabbar-content-offset);
  color: #202c42;
  background: #f5f6f8;
  box-sizing: border-box;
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

.discover__top {
  position: sticky;
  z-index: 10;
  top: 0;
  padding-top: var(--status-bar-height, 0px);
  background: #fff;
  border-bottom: 1px solid #edf0f5;
}

.discover__head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(156px, 46%) minmax(0, 1fr);
  align-items: center;
  min-height: 54px;
  padding: 0 6px;
}

.discover__city {
  display: flex;
  align-items: center;
  justify-self: start;
  max-width: 100%;
  min-height: 44px;
  padding-left: 8px;
  font-size: 14px;
  font-weight: 600;
}

.discover__city text {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.discover__search, .discover__publish {
  grid-row: 1;
  grid-column: 3;
  justify-self: end;
  display: flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
}

.discover__search { margin-right: 44px; }
.discover__plus {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 10px;
  background: linear-gradient(135deg, #ff8a23, #ff5700);
}
.discover__tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.discover__tab {
  position: relative;
  display: flex;
  min-height: 46px;
  align-items: center;
  justify-content: center;
  color: #626b7c;
  font-size: 16px;
  line-height: 24px;
  white-space: nowrap;
}

.discover__tab--on {
  color: #172238;
  font-size: 18px;
  font-weight: 750;
}
.discover__tab-bar {
  position: absolute;
  bottom: 1px;
  left: 50%;
  width: 22px;
  height: 4px;
  border-radius: 999px;
  background: #ff6700;
  transform: translateX(-50%);
}

.has-circle .discover__tabs { grid-template-columns: 1fr 1.35fr 1fr 1fr; }
.has-circle .discover__tab { font-size: 14px; }
.has-circle .discover__tab--on { font-size: 16px; }
@media (min-width: 22.01em) {
  .discover__head.has-circle { grid-template-columns: minmax(58px, 1fr) minmax(184px, 54%) minmax(88px, 1fr); }
}
@media (max-width: 22em) {
  .discover__head { grid-template-columns: 1fr 1fr 1fr; }
  .discover__city { grid-column: 1 / 3; }
  .discover__tabs { grid-row: 2; grid-column: 1 / -1; }
}

.discover__body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 10px 20px;
}
.discover__note {
  display: block;
  padding: 4px 8px;
  color: #67758a;
  font-size: 12px;
  line-height: 18px;
}

.discover__sample {
  flex-shrink: 0;
  color: #687588;
  font-size: 11px;
  line-height: 17px;
  white-space: nowrap;
}

.discover__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 10px;
}

.discover__grid--single { grid-template-columns: minmax(0, 1fr); gap: 0; }
.discover__grid--single .discover__card-cover--image { height: auto; aspect-ratio: 16 / 9; }
.discover__grid--single .discover__card-title { font-size: 18px; line-height: 25px; padding: 12px 12px 0; }
.discover__grid--single .discover__card-meta { padding: 8px 12px 12px; }

.discover__column {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 10px;
}

.discover__card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(25, 39, 56, 0.04);
}

.discover__card-cover {
  display: flex;
}

.discover__card-cover--image {
  height: 120px;
}

.discover__card-title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
  padding: 8px 10px 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
}

.discover__card-meta {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px 10px;
  color: #738096;
  font-size: 12px;
  line-height: 17px;
}

.discover__avatar {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
}

.discover__card-author {
  flex: 1;
  min-width: 3em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.discover__ad {
  flex-shrink: 0;
  padding: 0 4px;
  border: 1px solid #c9d3e1;
  border-radius: 4px;
  color: #627187;
  font-size: 11px;
  line-height: 15px;
  white-space: nowrap;
}

.sections {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  padding: 0 16px 6px;
}

.sections button {
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1;
  min-height: 44px;
  font-size: 14px;
  color: #535765;
}

.sections button text {
  flex: 1;
  line-height: 32px;
  text-align: center;
  border-radius: 8px;
  background: #f5f6f7;
}

.sections button.selected text {
  background: #fff1e6;
  color: #b34400;
  font-weight: 650;
}

.discover__body.news {
  padding: 4px 16px 28px;
  gap: 0;
}

.discover__row {
  display: flex;
  flex-direction: row-reverse;
  gap: 12px;
  padding: 17px 0;
  border-bottom: 1px solid #edf0f4;
  background: #ffffff;
}

.discover__row-thumb {
  flex-shrink: 0;
  width: 31%;
  height: auto;
  aspect-ratio: 1.35;
  align-self: center;
  overflow: hidden;
  border-radius: 10px;
}

.discover__row-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.discover__row-title {
  display: -webkit-box;
  overflow: hidden;
  font-size: 17px;
  font-weight: 600;
  line-height: 24px;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.discover__row-sub {
  flex-wrap: wrap;
  margin-top: auto;
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.discover__row-sub-text {
  flex: 1;
  min-width: 3em;
  overflow: hidden;
  color: #627187;
  font-size: 12px;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.discover__row:not(.discover__row--lead) .discover__avatar,
.discover__row:not(.discover__row--lead) :deep(.content-thumb__tag) {
  display: none;
}

.discover__likes {
  flex: none;
  font-size: 11px;
  color: #627187;
}

.discover__row--lead {
  position: relative;
  width: 100%;
  margin-bottom: 4px;
  border: 0;
  border-radius: 13px;
  flex-direction: column;
  gap: 0;
  padding: 0;
  overflow: hidden;
}
.discover__row--lead .discover__row-thumb {
  width: 100%;
  height: auto;
  aspect-ratio: 1.65;
  border-radius: 0;
}

.discover__row--lead .discover__row-copy {
  position: absolute;
  right: 0;
  left: 0;
  bottom: 0;
  padding: 48px 16px 15px;
  background: linear-gradient(transparent, rgba(9, 15, 22, 0.86));
  color: #fff;
  gap: 5px;
}

.discover__row--lead .discover__row-title {
  font-size: 20px;
  line-height: 28px;
  font-weight: 700;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
}

.discover__row--lead .discover__row-sub text { color: #fff; }
.discover__row--lead :deep(.content-thumb__tag) {
  left: 14px;
  top: 14px;
  background: rgba(13, 17, 22, 0.58);
  font-size: 12px;
  line-height: 23px;
  height: 23px;
}

@media (max-width: 360px) {
  .sections { padding: 0 10px 6px; gap: 4px; }
  .discover__row:not(.discover__row--lead) .discover__row-date { display: none; }
  .discover__row--lead .discover__row-copy { padding: 34px 12px 12px; }
  .discover__row--lead .discover__row-title { font-size: 18px; line-height: 25px; }
}

.discover__card-date,
.discover__row-date {
  flex-shrink: 0;
  margin-left: auto;
  white-space: nowrap;
  color: #738096;
  font-size: 12px;
  font-weight: 400;
}

.discover__skeleton {
  height: 132px;
  border-radius: 12px;
  background: linear-gradient(90deg, #eef1f6 25%, #f6f8fb 50%, #eef1f6 75%);
}

.discover__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 56px 24px;
  text-align: center;
}

.discover__state-title {
  color: #202c42;
  font-size: 16px;
  font-weight: 600;
}

.discover__state-copy {
  color: #626f82;
  font-size: 13px;
}

.discover__state-action {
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

.discover__more {
  padding: 6px 0 2px;
  color: #687588;
  font-size: 12px;
  line-height: 17px;
  text-align: center;
}

.discover__more--retry {
  min-height: 44px;
  color: #ba470b;
  text-align: center;
}

.discover__invite {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 14px;
  border-radius: 12px;
  font-size: 14px;
  line-height: 20px;
  color: #634835;
  background: #fff3e8;
}
.discover__invite text:last-child { margin-left: auto; font-weight: 600; white-space: nowrap; color: #bb4200; }
.discover__empty-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 70px;
  height: 70px;
  margin: 7vh auto 10px;
  background: #ffebdc;
  border-radius: 24px;
}
.discover__primary, .discover__secondary {
  min-height: 44px;
  padding: 0 26px;
  color: #4c5c73;
  font-size: 14px;
  text-align: center;
}
.discover__primary {
  margin-top: 14px;
  color: white;
  background: #f56200;
  border-radius: 30px;
  font-size: 16px;
  font-weight: 600;
}
.discover__primary--video {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  box-sizing: border-box;
  min-width: 152px;
  min-height: 46px;
  line-height: 22px;
  background: #fb5a09;
}
.discover__primary--video:active { background: #df4f08; }

.discover__mask {
  display: flex;
  position: fixed;
  z-index: 100;
  inset: 0;
  align-items: flex-end;
  background: rgba(15, 23, 37, .43);
}
.discover__sheet {
  box-sizing: border-box;
  width: 100%;
  max-height: 90vh;
  overflow: auto;
  padding: 12px 20px calc(20px + env(safe-area-inset-bottom));
  background: white;
  border-radius: 24px 24px 0 0;
}
.discover__sheet-head, .discover__sheet > button {
  display: flex;
  align-items: center;
}
.discover__sheet-head { font-size: 20px; font-weight: 700; justify-content: space-between; }
.discover__sheet-head button {
  height: 44px;
  width: 44px;
  margin-right: -10px;
  color: #67758a;
  font-size: 26px;
  font-weight: 400;
  text-align: center;
}
.discover__sheet-hint {
  display: block;
  font-size: 13px;
  color: #617086;
  margin-bottom: 14px;
}
.discover__sheet > button {
  width: 100%;
  font-size: 16px;
  font-weight: 600;
  gap: 12px;
  min-height: 56px;
  border-top: 1px solid #eff2f5;
}
.discover__sheet > button text { margin-left: auto; color: #98a4b4; font-size: 24px; font-weight: 400; }
</style>
