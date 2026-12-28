<script setup lang="ts">
import { onHide, onPageScroll, onReachBottom, onShareAppMessage, onShareTimeline, onShow } from '@dcloudio/uni-app'
import { buildMpShareAppMessage, buildMpShareTimeline } from '@/shared/platform/share'
import BackToTopButton from '@/shared/ui/BackToTopButton.vue'
import { ref } from 'vue'

import { useMessageScroll } from '@/app-shell/state/message-position'
import RootAppTabBar from '@/app-shell/components/RootAppTabBar.vue'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import type { DiscoverChannel } from '@/features/content/domain/content'
import {
  buildContentArticleUrl,
  buildContentVideoFeedUrl,
} from '@/features/content/navigation/content-routes'
import { buildDiscoverSearchUrl } from '@/features/search/navigation/search-routes'
import ContentDiscoverPage from '@/features/content/presentation/discover/ContentDiscoverPage.vue'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'

// Keep the discovery release gate local so the public build can drop preview content.
const currentCityStore = useCurrentCityStore()
const pageVisible = ref(true)
const scrollTop = ref(0)
const discover = ref<{
  cancelPlayback(): void
  deactivate(): void
  loadMore(): void
  refresh(): void
  setScrollTop(scrollTop: number): void
} | null>(null)

function restoreDefaultCity(): void {
  if (currentCityStore.currentCity) return
  const code = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_CODE?.trim()
  const name = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_NAME?.trim()
  if (code && name) currentCityStore.setCurrentCity({ code, name })
}

function openSearch(channel: DiscoverChannel): void {
  uni.navigateTo({ url: buildDiscoverSearchUrl(channel) })
}

const publishPaths = {
  VIDEO: '/pages/content/publish',
  KNOWLEDGE: '/pages/content/write',
  MINE: '/pages/content/my-videos',
}

function openPublish(kind: keyof typeof publishPaths): void {
  const path = publishPaths[kind]
  uni.navigateTo({ url: getBookingAuthContext().getAccessToken() ? path : buildInspectionLoginUrl(path) })
}

function openArticle(articleId: string, cityCode: string): void {
  uni.navigateTo({ url: buildContentArticleUrl(articleId, cityCode) })
}

// A video card opens the vertical stream at that video (board Discover → VideoFeed).
function openVideo(videoId: string, cityCode: string): void {
  uni.navigateTo({ url: buildContentVideoFeedUrl(cityCode, videoId) })
}

onHide(() => {
  pageVisible.value = false
  discover.value?.deactivate()
})

onShow(() => {
  pageVisible.value = true
  if (!CONTENT_PREVIEW_ENABLED) return
  restoreDefaultCity()
  discover.value?.refresh()
})

onPageScroll((event) => {
  scrollTop.value = event.scrollTop
  discover.value?.setScrollTop(event.scrollTop)
})

function reselectTab(): void {
  if (!pageVisible.value) return
  uni.pageScrollTo({ scrollTop: 0, duration: 240 })
  discover.value?.refresh()
}

onReachBottom(() => {
  discover.value?.loadMore()
})

// #ifdef MP-WEIXIN
onShareAppMessage(() => buildMpShareAppMessage({
  title: '百工智汇 · 发现精选内容',
  path: '/pages/discover/index',
}))
onShareTimeline(() => buildMpShareTimeline({
  title: '百工智汇 · 发现精选内容',
}))
// #endif
const { scrolling, noteScroll } = useMessageScroll()
onPageScroll(noteScroll)
const overlayOpen = ref(false)
</script>

<template>
  <view data-testid="discover-page">
    <ContentDiscoverPage
      v-if="CONTENT_PREVIEW_ENABLED"
      ref="discover"
      @overlay-change="overlayOpen = $event"
      @open-article="openArticle"
      @open-video="openVideo"
      @search="openSearch"
      @publish="openPublish"
    />
    <BackToTopButton v-if="CONTENT_PREVIEW_ENABLED" :visible="scrollTop > 700 && !overlayOpen" />
    <view v-if="!CONTENT_PREVIEW_ENABLED" class="platform-page-unavailable">
      <text>发现频道尚未开通</text>
    </view>
    <RootAppTabBar active="DISCOVER" :message-hidden="overlayOpen" :scrolling="scrolling" :back-top-visible="scrollTop > 700" @reselect="reselectTab" />
  </view>
</template>

<style scoped>
.platform-page-unavailable {
  display: flex;
  min-height: 100vh;
  align-items: center;
  justify-content: center;
  color: #8a929b;
  background: #f7f8fa;
  font-size: 14px;
}
</style>
