<script setup lang="ts">
import { onLoad, onPageScroll, onShow } from '@dcloudio/uni-app'
import { computed, ref } from 'vue'
import BackToTopButton from '@/shared/ui/BackToTopButton.vue'

import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { buildMallCatalogUrl } from '@/features/mall/navigation/mall-routes'
import { buildDemandPublishUrl } from '@/features/demand/navigation/demand-routes'
import { buildPortalSearchUrl } from '@/features/inspection/application/portal/build-portal-navigation'
import { SEARCH_PREVIEW_ENABLED } from '@/features/search/application/search-preview'
import { searchCityOrDefault } from '@/features/search/application/search-city'
import { searchApi } from '@/features/search/data/search-api-client'
import type { SearchScope } from '@/features/search/domain/search'
import {
  SEARCH_PRE_PATH,
  SEARCH_RESULTS_PATH,
  buildSearchPreUrl,
  buildSearchResultsUrl,
  parseSearchTarget,
} from '@/features/search/navigation/search-routes'
import SearchResultsPage from '@/features/search/presentation/SearchResultsPage.vue'
import SearchUnavailable from '@/features/search/presentation/SearchUnavailable.vue'
import { buildSupportOpenUrl } from '@/features/support/navigation/support-routes'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { pageSearchKeyword } from '@/shared/search/page-search-keyword'
import {
  GLOBAL_RECENT_SEARCH_KEY,
  createRecentSearches,
  uniSearchWordStorage,
} from '@/shared/search/recent-searches'

const cityStore = useCurrentCityStore()
const resultsPage = ref<{ refresh(): void } | null>(null)
const loaded = ref(false)
const keyword = ref('')
const scope = ref<SearchScope>('ALL')
const cityCode = computed(() => searchCityOrDefault(cityStore.currentCity)?.code ?? null)

onLoad((query) => {
  const target = parseSearchTarget({ ...query, keyword: pageSearchKeyword(query, SEARCH_RESULTS_PATH) })
  if (SEARCH_PREVIEW_ENABLED && MALL_PREVIEW_ENABLED && target.scope === 'PRODUCT') {
    uni.redirectTo({ url: buildMallCatalogUrl({ keyword: target.keyword }) })
    return
  }
  keyword.value = target.keyword
  scope.value = target.scope
  loaded.value = true
})

onShow(() => resultsPage.value?.refresh())
const scrollTop = ref(0)
onPageScroll((event) => { scrollTop.value = event.scrollTop })

function previousIsSearchPre(): boolean {
  const pages = getCurrentPages()
  const previous = pages[pages.length - 2] as { route?: string } | undefined
  return Boolean(previous?.route && `/${previous.route}` === SEARCH_PRE_PATH)
}

// Board MallSearch: 返回 and the box both lead to SearchPre, which still holds the words.
function backToSearch(): void {
  if (previousIsSearchPre()) {
    uni.navigateBack()
    return
  }
  uni.redirectTo({ url: buildSearchPreUrl({ scope: scope.value, keyword: keyword.value }) })
}

function correct(word: string): void {
  createRecentSearches(uniSearchWordStorage, GLOBAL_RECENT_SEARCH_KEY).add(word)
  uni.redirectTo({ url: buildSearchResultsUrl(word, scope.value) })
}

function open(url: string): void {
  uni.navigateTo({ url })
}

// The channel's own list, with its filters, sorting and paging.
function openChannel(target: 'PRODUCT' | 'SERVICE'): void {
  if (target === 'PRODUCT') {
    open(buildMallCatalogUrl({ keyword: keyword.value }))
    return
  }
  uni.navigateTo({ url: buildPortalSearchUrl(cityCode.value ?? undefined, keyword.value) })
}
</script>

<template>
  <template v-if="SEARCH_PREVIEW_ENABLED && loaded">
    <SearchResultsPage
      v-if="cityCode && keyword"
      :key="`${cityCode}:${keyword}`"
      ref="resultsPage"
      :api="searchApi"
      :city-code="cityCode"
      :keyword="keyword"
      :initial-scope="scope"
      @back="backToSearch"
      @edit="backToSearch"
      @open="open"
      @channel="openChannel"
      @demand="open(buildDemandPublishUrl())"
      @support="open(buildSupportOpenUrl({ kind: 'PLATFORM' }))"
      @scope-change="scope = $event"
      @correct="correct"
    />
    <SearchUnavailable v-else message="链接缺少搜索词，请回到搜索页重新输入" />
  </template>
  <SearchUnavailable v-else-if="!SEARCH_PREVIEW_ENABLED" />
  <BackToTopButton :visible="scrollTop > 700" bottom-offset="calc(28px + env(safe-area-inset-bottom))" />
</template>
