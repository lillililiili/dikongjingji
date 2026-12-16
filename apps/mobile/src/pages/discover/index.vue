<script setup lang="ts">
import { onHide, onPageScroll, onReachBottom, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'

import RootAppTabBar from '@/app-shell/components/RootAppTabBar.vue'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import type { DiscoverChannel } from '@/features/content/domain/content'
import {
  buildContentArticleUrl,
  buildContentTopicUrl,
  buildContentVideoFeedUrl,
} from '@/features/content/navigation/content-routes'
import { buildDiscoverSearchUrl } from '@/features/search/navigation/search-routes'
import ContentDiscoverPage from '@/features/content/presentation/discover/ContentDiscoverPage.vue'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'

// Keep the discovery release gate local so the public build can drop preview content.
const currentCityStore = useCurrentCityStore()
const discover = ref<{ cancelPlayback(): void; loadMore(): void; refresh(): void; setScrollTop(scrollTop: number): void } | null>(null)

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

function openTopic(topicId: string, cityCode: string): void {
  uni.navigateTo({ url: buildContentTopicUrl(topicId, cityCode) })
}

onHide(() => discover.value?.cancelPlayback())

onShow(() => {
  if (!CONTENT_PREVIEW_ENABLED) return
  restoreDefaultCity()
  discover.value?.refresh()
})

onPageScroll(({ scrollTop }) => {
  discover.value?.setScrollTop(scrollTop)
})

onReachBottom(() => {
  discover.value?.loadMore()
})
</script>

<template>
  <view data-testid="discover-page">
    <ContentDiscoverPage
      v-if="CONTENT_PREVIEW_ENABLED"
      ref="discover"
      @open-article="openArticle"
      @open-video="openVideo"
      @open-topic="openTopic"
      @search="openSearch"
      @publish="openPublish"
    />
    <view v-else class="platform-page-unavailable">
      <text>发现频道尚未开通</text>
    </view>
    <RootAppTabBar active="DISCOVER" />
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
