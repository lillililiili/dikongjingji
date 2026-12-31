<script setup lang="ts">
import { takeDiscoverChannel } from '@/app-shell/navigation/discover-entry'
import CircleFeed from '@/features/circle/CircleFeed.vue'
import { preview, openCircle, syncPreviewAccount } from '@/features/circle/preview'
import { computed, nextTick, reactive, ref, watch } from 'vue'

import { platformCityApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import CitySelectionSheet from '@/shared/city/presentation/CitySelectionSheet.vue'
import { useCitySheet } from '@/shared/city/presentation/use-city-sheet'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { dismissDiscoverCard, readDismissedDiscoverIds } from '@/shared/platform/video-prefs'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { mpBelowCapsuleStyle } from '@/shared/ui/mp-nav-metrics'

const discoverTopStyle = mpBelowCapsuleStyle(0)

import {
  AUTHOR_AVATAR_COLORS,
  CONTENT_KIND_LABELS,
  DISCOVER_CHANNEL_LABELS,
  DISCOVER_CHANNEL_NOTES,
  DISCOVER_EMPTY_TEXT,
  articleCoverTone,
  NEWS_SECTIONS,
  newsSection,
  type NewsSection,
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
import { extractShareCode } from '../../application/video-share'
import { contentApi } from '../../data/content-api-client'
import { contentVideoApi } from '../../data/content-video-api-client'
import {
  DISCOVER_CHANNELS,
  type ContentArticleCard,
  type ContentImage,
  type DiscoverChannel,
} from '../../domain/content'
import ContentThumb from '../shared/ContentThumb.vue'
import AuthorAvatar from '../shared/AuthorAvatar.vue'
import DiscoverCount from './DiscoverCount.vue'
import DiscoverVideoCard from './DiscoverVideoCard.vue'

const emit = defineEmits<{
  overlayChange: [open: boolean]
  openArticle: [articleId: string, cityCode: string]
  // A video opens the vertical stream at that video.
  openVideo: [videoId: string, cityCode: string]
  search: [channel: DiscoverChannel]
  publish: [kind: 'VIDEO' | 'KNOWLEDGE' | 'MINE']
}>()

const currentCityStore = useCurrentCityStore()
const channel = ref<DiscoverChannel>('RECOMMEND')
const circleActive = ref(false)
const circleSearch = ref(false)
const tabs: (DiscoverChannel | 'CIRCLE')[] = [...DISCOVER_CHANNELS]
if (preview) tabs.splice(1, 0, 'CIRCLE')
const selectedTab = computed(() => circleActive.value ? 'CIRCLE' : channel.value)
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
    source: createDiscoverFeedSource({ content: contentApi }),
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
  locationDenied,
} = citySheet

const dismissedIds = ref<string[]>(readDismissedDiscoverIds())
const revision = ref(0)
const section = ref<NewsSection>('全部')
const filtered = computed(() => channel.value === 'KNOWLEDGE' && section.value !== '全部')
function selectSection(next: NewsSection) {
  section.value = next
  currentScrollTop = 0
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  if (filtered.value && visibleEntries.value.length < 4 && feed.value.hasMore) loadMore()
}

const visibleEntries = computed(() => {
  const hidden = new Set(dismissedIds.value)
  return feed.value.entries.filter((entry) => !hidden.has(entry.articleId)
    && (!filtered.value || newsSection(entry.title) === section.value))
})

function dismissCard(id: string): void {
  if (typeof uni === 'undefined' || typeof uni.showActionSheet !== 'function') {
    dismissedIds.value = dismissDiscoverCard(id)
    return
  }
  uni.showActionSheet({
    itemList: ['不感兴趣，减少此类推荐'],
    success: (res) => {
      if (res.tapIndex === 0) {
        dismissedIds.value = dismissDiscoverCard(id)
        uni.showToast({ title: '已减少此类内容推荐', icon: 'none' })
      }
    },
  })
}

const view = computed<'loading' | 'error' | 'empty' | 'list' | 'no-city'>(() => {
  if (!cityCode.value) return 'no-city'
  const status = feed.value.status
  if (status === 'idle' || status === 'loading') return 'loading'
  if (status === 'error') return 'error'
  return visibleEntries.value.length || filtered.value ? 'list' : 'empty'
})
const isGrid = computed(() => isWaterfallChannel(feed.value.channel))
const columns = computed(() => splitWaterfallColumns(visibleEntries.value))

function reload(): void {
  if (!cityCode.value) return
  const active = channel.value
  void loaders[active].reload(active, cityCode.value, false)
}

function tabLabel(code: DiscoverChannel | 'CIRCLE'): string {
  if (code === 'CIRCLE') return '飞行圈'
  return DISCOVER_CHANNEL_LABELS[code]
}

const publishing = ref(false)
watch(() => publishing.value || citySheetOpen.value, open => emit('overlayChange', open))
const single = computed(() => feed.value.entries.length === 1 && !feed.value.hasMore)
const canRecommend = computed(() => channel.value !== 'RECOMMEND'
  && feeds.RECOMMEND.entries.length > 0)
let pageActive = true

function cancelPlayback(): void {
  // Video playback only starts when the user taps a specific card.
}

function deactivate(): void {
  pageActive = false
  cancelPlayback()
}

function shareNew(): void {
  if (circleActive.value) return openCircle('edit')
  cancelPlayback()
  publishing.value = true
}

function publish(kind: 'VIDEO' | 'KNOWLEDGE' | 'MINE'): void {
  cancelPlayback()
  publishing.value = false
  emit('publish', kind)
}

function pasteShareCode(): void {
  cancelPlayback()
  publishing.value = false
  if (typeof uni === 'undefined' || typeof uni.getClipboardData !== 'function') {
    uni.showToast({ title: '当前环境不支持读取剪贴板', icon: 'none' })
    return
  }
  uni.getClipboardData({
    success: (res) => {
      const code = extractShareCode(res?.data ?? '')
      if (!code) {
        uni.showToast({ title: '剪贴板里没有找到视频口令', icon: 'none' })
        return
      }
      void contentVideoApi.resolveShareCode(code)
        .then((target) => {
          emit('openVideo', target.videoId, target.cityCode)
        })
        .catch(() => {
          uni.showToast({ title: '口令无效或视频已下线', icon: 'none' })
        })
    },
    fail: () => {
      uni.showToast({ title: '未能读取剪贴板', icon: 'none' })
    },
  })
}

function pickTab(next: DiscoverChannel | 'CIRCLE'): void {
  if (next === 'CIRCLE') {
    if (!preview) return
    cancelPlayback()
    if (!circleActive.value) scrollPositions.set(channel.value, readScrollTop())
    circleActive.value = true
    uni.pageScrollTo({ scrollTop: 0, duration: 0 })
    return
  }
  if (circleActive.value) {
    circleActive.value = false
    circleSearch.value = false
    currentScrollTop = scrollPositions.get(channel.value) ?? 0
    if (feeds[channel.value].cityCode !== cityCode.value) {
      channel.value = next
      refresh()
      return
    }
    if (next === channel.value) {
      const scrollTop = currentScrollTop
      void nextTick(() => uni.pageScrollTo({ scrollTop, duration: 0 }))
      return
    }
  }
  void pickChannel(next)
}

async function pickChannel(next: DiscoverChannel): Promise<void> {
  if (next === channel.value && feeds[next].status === 'loading') return
  cancelPlayback()
  await selectChannel(next)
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
  if (circleActive.value) {
    circleSearch.value = !circleSearch.value
    uni.pageScrollTo({ scrollTop: 0, duration: 0 })
    return
  }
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
function refresh(): void {
  pageActive = true
  revision.value++
  const requested = takeDiscoverChannel()
  if (preview) syncPreviewAccount()
  if (circleActive.value && !requested) return
  if (requested) {
    circleActive.value = false
    circleSearch.value = false
    cancelPlayback()
    channel.value = requested
    scrollPositions.set(requested, 0)
    currentScrollTop = 0
    uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  }
  if (!cityCode.value) return
  const active = channel.value
  const current = feeds[active]
  if (current.cityCode !== cityCode.value) {
    section.value = '全部'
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
  if (current.status === 'idle' || (requested && current.status === 'error')) {
    void loaders[active].reload(active, cityCode.value, false)
    return
  }
  if (current.status === 'ready') {
    void loaders[active].reload(active, cityCode.value, true)
  }
}

function loadMore(): void {
  if (circleActive.value) return
  void loaders[channel.value].loadMore()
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
  <view class="discover" data-testid="content-discover" :data-channel="selectedTab" :data-state="circleActive ? 'ready' : feed.status">
    <view class="discover__top" :style="discoverTopStyle">
      <view class="discover__head">
        <button
          class="discover__button discover__city"
          data-testid="discover-city"
          aria-haspopup="dialog"
          :aria-label="`切换城市，当前${cityLabel}`"
          @click="selectCity"
        >
          <text class="discover__city-name">{{ cityLabel }}</text>
          <LineIcon :d="ICONS.caret" :size="14" fill="#17191d" />
        </button>
        <view class="discover__tabs" :class="{ 'discover__tabs--four': preview }" role="tablist" aria-label="内容频道">
          <button class="discover__button"
            v-for="code in tabs"
            :key="code"
            :class="['discover__tab', { 'discover__tab--on': code === selectedTab }]"
            role="tab"
            :aria-selected="code === selectedTab"
            :data-testid="`discover-channel-${code.toLowerCase()}`"
            @click="pickTab(code)"
          >
            <text>{{ tabLabel(code) }}</text>
            <view v-if="code === selectedTab" class="discover__tab-bar" />
          </button>
        </view>
        <button class="discover__button discover__search" data-testid="discover-search" aria-label="搜索" @click="search">
          <LineIcon name="search" :size="22" color="#17191d" :stroke-width="1.8" />
        </button>
        <button class="discover__button discover__publish" data-testid="discover-publish" aria-label="发布" aria-haspopup="dialog" @click="shareNew">
          <view class="discover__plus"><LineIcon name="plus" :size="20" color="#fff" :stroke-width="2.4" /></view>
        </button>
      </view>
    </view>

    <CircleFeed v-if="circleActive" :city="cityLabel" :searching="circleSearch" />
    <template v-else>
    <scroll-view v-if="channel === 'KNOWLEDGE' && cityCode" scroll-x :show-scrollbar="false" class="sections">
      <button v-for="item in NEWS_SECTIONS" :key="item" class="discover__button sections__item"
        :class="{ 'sections__item--selected': item === section }" :aria-pressed="item === section"
        @tap="selectSection(item)">{{ item }}</button>
    </scroll-view>
    <view class="discover__body" :class="{ 'discover__body--news': !isGrid }">
      <view v-if="view === 'no-city'" class="discover__state" data-testid="discover-no-city">
        <LineIcon name="pin" :size="36" color="#b5bac1" />
        <text class="discover__state-title">先选择城市</text>
        <button class="discover__button discover__state-action" @click="selectCity">选择城市</button>
      </view>

      <template v-else-if="view === 'loading'">
        <view v-for="index in 3" :key="index" class="discover__skeleton" data-testid="discover-loading" />
      </template>

      <view v-else-if="view === 'error'" class="discover__state" data-testid="discover-error">
        <LineIcon :d="ICONS.info" :size="36" color="#b5bac1" />
        <text class="discover__state-title">内容加载失败</text>
        <text class="discover__state-copy">请检查网络后重试</text>
        <button class="discover__button discover__state-action" data-testid="discover-retry" @click="reload">重新加载</button>
      </view>

      <view v-else-if="view === 'empty'" class="discover__state" data-testid="discover-empty">
        <view class="discover__empty-icon">
          <LineIcon :name="channel === 'VIDEO' ? 'play' : 'doc'" :size="32" color="#e96112" />
        </view>
        <text class="discover__state-title">{{ channel === 'VIDEO' ? cityLabel + '还没有视频' : DISCOVER_EMPTY_TEXT[feed.channel] }}</text>
        <text class="discover__state-copy">{{ channel === 'VIDEO' ? '拍一段设备实测，分享给同城的人' : '分享你的使用经验，帮同城的人少走弯路' }}</text>
        <button v-if="channel === 'VIDEO'" class="discover__button discover__primary discover__primary--video" @click="publish('VIDEO')">
          <LineIcon name="plus" :size="20" color="#fff" :stroke-width="2.2" />
          <text>发布视频</text>
        </button>
        <button v-else-if="channel === 'KNOWLEDGE'" class="discover__button discover__primary" @click="publish('KNOWLEDGE')">写资讯</button>
        <button v-else class="discover__button discover__primary" @click="shareNew">发布内容</button>
        <button v-if="canRecommend" class="discover__button discover__secondary" @click="pickChannel('RECOMMEND')">看看推荐<LineIcon name="chevronRight" :size="14" /></button>
        <button v-else class="discover__button discover__secondary" @click="selectCity">切换城市<LineIcon name="chevronRight" :size="14" /></button>
      </view>

      <template v-else>
        <view v-if="isGrid" :class="['discover__grid', { 'discover__grid--single': single }]" data-testid="discover-grid">
          <view v-for="(column, columnIndex) in columns" :key="columnIndex" class="discover__column">
            <template v-for="(article, position) in column" :key="article.articleId">
              <DiscoverVideoCard
                v-if="article.kind === 'VIDEO'"
                :card="article"
                :wide="single"
                  :city-code="feed.cityCode"
                  :revision="revision"
                @open="openCard(article.articleId)"
                @dismiss="dismissCard(article.articleId)"
              />
              <button
                v-else
                class="discover__button discover__card"
                :data-testid="`discover-article-${article.articleId}`"
                @click="openArticle(article)"
              >
                <view :class="['discover__card-cover', { 'discover__card-cover--image': articleImage(article), 'discover__card-cover--portrait': !single && (columnIndex + position) % 2 === 1 }]">
                  <ContentThumb class="discover__thumb"
                    :image="articleImage(article)"
                    :tone="articleCoverTone(article)"
                    :tag="CONTENT_KIND_LABELS[article.kind]"
                    hide-image-tag
                    :title="article.title"
                  />
                </view>
                <text v-if="articleImage(article)" class="discover__card-title">{{ article.title }}</text>
                <view class="discover__card-meta">
                  <AuthorAvatar class="discover__avatar" :author="article.author" :style="{ background: AUTHOR_AVATAR_COLORS[article.author.kind] }" />
                  <text class="discover__card-author">{{ article.author.name }}</text>
                  <text v-if="article.sample" class="discover__sample" data-testid="content-sample">示例</text>
                  <text v-if="article.sponsored" class="discover__ad" data-testid="content-sponsored">广告</text>
                  <DiscoverCount :article-id="article.articleId" :city-code="feed.cityCode" :revision="revision" />
                </view>
              </button>
            </template>
          </view>
        </view>

        <template v-else>
          <button class="discover__button"
            v-for="(article, index) in visibleEntries"
            :key="article.articleId"
            :class="['discover__row', { 'discover__row--lead': index === 0 && articleImage(article) }]"
            :data-testid="`discover-article-${article.articleId}`"
            @click="openArticle(article)"
          >
            <view class="discover__row-thumb">
              <ContentThumb class="discover__thumb"
                :image="articleImage(article)"
                :tone="articleCoverTone(article)"
                :tag="CONTENT_KIND_LABELS[article.kind]" hide-image-tag
              />
            </view>
            <view class="discover__row-copy">
              <text class="discover__row-title">{{ article.title }}</text>
              <view class="discover__row-sub">
                <text class="discover__row-sub-text">{{ article.author.name }}</text>
                <text v-if="article.sponsored" class="discover__ad" data-testid="content-sponsored">广告</text>
                <text v-if="article.sample" class="discover__sample" data-testid="content-sample">示例</text>
                <DiscoverCount :article-id="article.articleId" :city-code="feed.cityCode" :revision="revision" readers />
              </view>
            </view>
          </button>
        </template>

        <view v-if="filtered && !visibleEntries.length && !feed.loadingMore" class="discover__state">
          <text class="discover__state-title">{{ feed.hasMore ? '已加载的资讯中暂无此类内容' : '暂时没有这类资讯' }}</text>
          <button class="discover__button discover__state-action" @tap="selectSection('全部')">查看全部资讯</button>
        </view>
        <view v-if="feed.loadingMore" class="discover__more" data-testid="discover-loading-more">正在加载…</view>
        <button v-else-if="feed.loadMoreFailed" class="discover__button discover__more discover__more--retry" data-testid="discover-more-retry" @click="loadMore">
          加载失败，点此重试
        </button>
        <button v-else-if="filtered && feed.hasMore" class="discover__button discover__more discover__more--retry" @tap="loadMore">继续查找{{ section }}资讯</button>
        <view v-else-if="!feed.hasMore && visibleEntries.length > 1" class="discover__more" data-testid="discover-no-more">没有更多内容了</view>
        <button v-if="single" class="discover__button discover__invite" @click="publish(channel === 'VIDEO' ? 'VIDEO' : 'KNOWLEDGE')">
          <text>分享你的使用经验，帮更多人了解机器人和无人机。</text>
          <view class="discover__invite-action">{{ channel === 'VIDEO' ? '发布视频' : '写资讯' }}<LineIcon name="chevronRight" :size="14" color="#bb4200" /></view>
        </button>
        <text v-if="channel === 'KNOWLEDGE'" class="discover__note">{{ DISCOVER_CHANNEL_NOTES.KNOWLEDGE }}</text>
      </template>
    </view>

    </template>
    <view v-if="publishing" class="discover__mask" @click="publishing = false" @touchmove.stop.prevent>
      <view role="dialog" aria-label="分享新内容" aria-modal="true" class="discover__sheet" @click.stop>
        <view class="discover__sheet-head">
          <text>分享新内容</text>
          <button class="discover__button discover__sheet-close" aria-label="关闭" @click="publishing = false">×</button>
        </view>
        <text v-if="cityCode" class="discover__sheet-hint">审核通过后，内容将在{{ cityLabel }}公开展示。</text>
        <button class="discover__button discover__sheet-item discover__sheet-item--detail" data-testid="publish-video" @click="publish('VIDEO')">
          <view class="symbol"><LineIcon name="play" color="#ed620a" :size="22" /></view>
          <view class="discover__sheet-copy">发布视频
            <text class="explanation">分享设备实测和使用体验</text></view>
          <LineIcon name="chevronRight" :size="17" color="#98a4b4" />
        </button>
        <button class="discover__button discover__sheet-item discover__sheet-item--detail" data-testid="publish-knowledge" @click="publish('KNOWLEDGE')">
          <view class="symbol"><LineIcon name="edit" color="#ed620a" :size="22" /></view>
          <view class="discover__sheet-copy">写资讯
            <text class="explanation">用图文记录经验和行业见闻</text></view>
          <LineIcon name="chevronRight" :size="17" color="#98a4b4" />
        </button>
        <button v-if="preview" class="discover__button discover__sheet-item" data-testid="publish-circle" @tap="publishing = false; openCircle('edit')">
          <view class="symbol"><LineIcon name="edit" color="#ed620a" :size="22" /></view>
          <view class="discover__sheet-copy">飞行圈发帖</view>
          <LineIcon name="chevronRight" :size="17" color="#98a4b4" />
        </button>
        <button class="discover__button discover__sheet-item" data-testid="publish-mine" @click="publish('MINE')">
          <view class="symbol"><LineIcon d="M4 5h16v15H4zM8 3v4M16 3v4M8 11h8M8 15h5" :size="22" /></view>
          <view class="discover__sheet-copy">我的发布</view>
          <LineIcon name="chevronRight" :size="17" color="#98a4b4" />
        </button>
        <!-- #ifdef MP-WEIXIN -->
        <button class="discover__button discover__sheet-item" data-testid="discover-paste-code" @click="pasteShareCode">
          <view class="symbol"><LineIcon name="search" :size="22" /></view>
          <view class="discover__sheet-copy">粘贴口令看视频</view>
          <LineIcon name="chevronRight" :size="17" color="#98a4b4" />
        </button>
        <!-- #endif -->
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
      :location-denied="locationDenied"
      @close="citySheet.close"
      @retry="citySheet.loadDirectory"
      @relocate="citySheet.relocate"
      @open-setting="citySheet.openLocationSetting"
      @select="citySheet.select"
    />
  </view>
</template>

<style scoped>
.discover {
  min-height: 100vh;
  padding-bottom: var(--app-root-tabbar-content-offset);
  color: #17191d;
  background: #fff;
  box-sizing: border-box;
  font-family:
    "PingFang SC", "Noto Sans SC", system-ui, -apple-system, BlinkMacSystemFont,
    "Microsoft YaHei", sans-serif;
}

.discover__button {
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

.discover__button::after {
  border: 0;
}

.discover__top {
  position: sticky;
  z-index: 10;
  top: 0;
  padding-top: var(--status-bar-height, 0px);
  background: #fff;
  border-bottom: 0;
}

.discover__head {
  display: grid;
  grid-template-columns: minmax(55px, 1fr) minmax(193px, 55%) minmax(77px, 1fr);
  align-items: center;
  min-height: 58px;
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

.discover__city-name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.discover__search, .discover__publish {
  grid-row: 1;
  grid-column: 3;
  justify-self: end;
  display: flex;
  width: 37px;
  height: 44px;
  align-items: center;
  justify-content: center;
}

.discover__search { margin-right: 37px; }
.discover__plus {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 31px;
  height: 31px;
  border-radius: 11px;
  background: var(--app-orange, #ff6a00);
}
.discover__tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.discover__tabs--four { grid-template-columns: 1fr 1.42fr 1fr 1fr; }
@media (max-width: 350px) {
  .discover__tabs--four .discover__tab { font-size: 13px; }
}
.discover__tab {
  position: relative;
  display: flex;
  min-height: 46px;
  align-items: center;
  justify-content: center;
  color: #666b73;
  font-size: 15px;
  line-height: 24px;
  white-space: nowrap;
}

.discover__tab--on {
  color: #181a1e;
  font-size: 17px;
  font-weight: 750;
}
.discover__tab-bar {
  position: absolute;
  bottom: 0;
  left: 50%;
  width: 19px;
  height: 4px;
  border-radius: 999px;
  background: #ff6a00;
  transform: translateX(-50%);
}

@media (max-width: 350px) {
  .discover__head { grid-template-columns: minmax(48px, 1fr) minmax(150px, 54%) 77px; }
}
.sections { white-space: nowrap; width: 100%; padding: 4px 0 10px; }
.sections__item {
  display: inline-block;
  margin-left: 7px;
  padding: 0 clamp(10px, 3vw, 16px);
  border-radius: 18px;
  background: #f5f6f8;
  color: #525760;
  line-height: 32px;
  font-size: 13px;
}
.sections__item--selected { background: #fff1e6; color: #c14a00; font-weight: 600; }
.discover__body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 7px 10px 22px;
}
.discover__body--news { gap: 0; padding-inline: 16px; }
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
  gap: 20px;
}

.discover__card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #ffffff;
}

.discover__thumb { display: block; width: 100%; height: 100%; min-width: 0; }
.discover__card-cover {
  width: 100%;
  border-radius: 11px;
  overflow: hidden;
  display: flex;
  min-height: 120px;
}

.discover__card-cover--image { aspect-ratio: 1.12; }
.discover__card-cover--image.discover__card-cover--portrait { aspect-ratio: .87; }

.discover__card-title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
  padding: 8px 3px 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 21px;
}

.discover__card-meta {
  flex-wrap: nowrap;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 3px 0;
  color: #738096;
  font-size: 12px;
  line-height: 17px;
}

.discover__avatar {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: #ffffff;
  font-size: 10px;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
}

.discover__card-author {
  flex: 1;
  min-width: 0;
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

.discover__row {
  display: flex;
  flex-direction: row-reverse;
  gap: 12px;
  padding: 17px 0;
  border-bottom: 1px solid #f0f1f3;
}

.discover__row-thumb {
  flex-shrink: 0;
  width: 31%;
  aspect-ratio: 1.35;
  align-self: flex-start;
  overflow: hidden;
  border-radius: 9px;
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
  line-height: 23px;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.discover__row-sub {
  flex-wrap: wrap;
  margin-top: auto;
  display: flex;
  color: #738096;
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

.discover__row--lead {
  position: relative;
  border-radius: 13px;
  padding: 0;
  overflow: hidden;
  border: 0;
}
.discover__row--lead .discover__row-thumb { width: 100%; aspect-ratio: 1.65; border-radius: 0; }
.discover__row--lead .discover__row-copy {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  background: linear-gradient(transparent, rgba(5, 9, 17, .87));
  padding: 42px 16px 14px;
  gap: 9px;
  color: white;
}
.discover__row--lead .discover__row-title { font-size: 21px; line-height: 28px; font-weight: 700; }
.discover__row--lead .discover__row-sub, .discover__row--lead .discover__row-sub-text,
.discover__row--lead .discover__ad, .discover__row--lead .discover__sample { color: white; }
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
  color: #17191d;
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
.discover__secondary, .discover__invite-action { display: flex; align-items: center; }
.discover__invite-action { margin-left: auto; font-weight: 600; white-space: nowrap; color: #bb4200; }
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
.discover__sheet-head, .discover__sheet-item {
  display: flex;
  align-items: center;
}
.discover__sheet-head { font-size: 20px; font-weight: 700; justify-content: space-between; }
.discover__sheet-close {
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
.discover__sheet-item {
  width: 100%;
  font-size: 16px;
  font-weight: 600;
  gap: 12px;
  min-height: 62px;
  border-top: 1px solid #eff2f5;
}
.discover__sheet-item--detail { min-height: 78px; }
.discover__sheet-copy { flex: 1; }
.symbol {
  display: flex;
  width: 42px;
  height: 42px;
  border-radius: 14px;
  align-items: center;
  justify-content: center;
  background: #fff2e8;
}
.explanation { display: block; margin-top: 4px; font-size: 13px; color: #67758a; font-weight: 400; }
</style>
