<script setup lang="ts">
import { onReachBottom, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'

import RootAppTabBar from '@/app-shell/components/RootAppTabBar.vue'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import {
  buildContentArticleUrl,
  buildContentTopicUrl,
  buildContentVideoFeedUrl,
} from '@/features/content/navigation/content-routes'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { SEARCH_PRE_PATH } from '@/features/search/navigation/search-routes'
import ContentDiscoverPage from '@/features/content/presentation/discover/ContentDiscoverPage.vue'
import { useCurrentCityStore } from '@/shared/city/state/current-city'

// Keep the discovery release gate local so the public build can drop preview content.
const currentCityStore = useCurrentCityStore()
const discover = ref<{ loadMore(): void; refresh(): void } | null>(null)

function restoreDefaultCity(): void {
  if (currentCityStore.currentCity) return
  const code = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_CODE?.trim()
  const name = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_NAME?.trim()
  if (code && name) currentCityStore.setCurrentCity({ code, name })
}

// Board Discover: the search icon opens the search page on 综合 (plan 08 S5-1).
function openSearch(): void {
  uni.navigateTo({ url: SEARCH_PRE_PATH })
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

// 直播 (M20): a live room, a preview page or a replay, by the route the live feature built.
function openUrl(url: string): void {
  uni.navigateTo({ url })
}

// 提醒我 without a login: sign in, then land on that room's preview page.
function openLogin(returnUrl: string): void {
  uni.navigateTo({ url: buildInspectionLoginUrl(returnUrl) })
}

onShow(() => {
  if (!CONTENT_PREVIEW_ENABLED) return
  restoreDefaultCity()
  discover.value?.refresh()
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
      @open-url="openUrl"
      @login="openLogin"
      @search="openSearch"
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
