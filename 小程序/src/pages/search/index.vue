<script setup lang="ts">
import { onLoad, onReachBottom, onShow } from '@dcloudio/uni-app'
import { computed, ref } from 'vue'

import { openHomeChannel, openHomeMall } from '@/app-shell/navigation/home-entry'
import { HOME_ROOT_PATH } from '@/app-shell/navigation/root-tabs'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import type { DiscoverChannel } from '@/features/content/domain/content'
import type { SearchCategoryEntry } from '@/features/search/application/search-categories'
import { SEARCH_PREVIEW_ENABLED } from '@/features/search/application/search-preview'
import { searchCityOrDefault } from '@/features/search/application/search-city'
import { searchApi } from '@/features/search/data/search-api-client'
import type { SearchScope } from '@/features/search/domain/search'
import { SEARCH_PRE_PATH, buildSearchResultsUrl, parseDiscoverSearchChannel, parseSearchTarget } from '@/features/search/navigation/search-routes'
import SearchPrePage from '@/features/search/presentation/SearchPrePage.vue'
import SearchUnavailable from '@/features/search/presentation/SearchUnavailable.vue'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { pageSearchKeyword } from '@/shared/search/page-search-keyword'
import {
  DISCOVER_RECENT_SEARCH_KEY,
  GLOBAL_RECENT_SEARCH_KEY,
  createRecentSearches,
  uniSearchWordStorage,
} from '@/shared/search/recent-searches'

const cityStore = useCurrentCityStore()
const searchPage = ref<{ loadMore(): void; refresh(): void } | null>(null)
const channel = ref<DiscoverChannel | null>(null)
const enabled = computed(() => SEARCH_PREVIEW_ENABLED && (!channel.value || CONTENT_PREVIEW_ENABLED))
const recentSearches = computed(() => createRecentSearches(
  uniSearchWordStorage, channel.value ? DISCOVER_RECENT_SEARCH_KEY : GLOBAL_RECENT_SEARCH_KEY,
))
const loaded = ref(false)
const scope = ref<SearchScope>('ALL')
const keyword = ref('')
const recent = ref<string[]>([])
const city = computed(() => searchCityOrDefault(cityStore.currentCity))

onLoad((query) => {
  const target = parseSearchTarget({ ...query, keyword: pageSearchKeyword(query, SEARCH_PRE_PATH) })
  channel.value = parseDiscoverSearchChannel(query)
  scope.value = target.scope
  keyword.value = target.keyword
  loaded.value = true
})

onShow(() => {
  recent.value = recentSearches.value.load()
  searchPage.value?.refresh()
})
onReachBottom(() => searchPage.value?.loadMore())

function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  uni.switchTab({ url: channel.value ? '/pages/discover/index' : HOME_ROOT_PATH })
}

function remember(word: string): void {
  recent.value = recentSearches.value.add(word)
}

function submit(word: string, chosen: SearchScope): void {
  remember(word)
  uni.navigateTo({ url: buildSearchResultsUrl(word, chosen) })
}

function open(url: string): void {
  uni.navigateTo({ url })
}

function clearRecent(): void {
  recentSearches.value.clear()
  recent.value = []
}

function openCategory(entry: SearchCategoryEntry): void {
  if ('mallCategory' in entry.target) openHomeMall({ category: entry.target.mallCategory })
  else openHomeChannel(entry.target.channel)
}
</script>

<template>
  <SearchPrePage
    v-if="enabled && loaded"
    ref="searchPage"
    :api="searchApi"
    :city-code="city?.code ?? null"
    :city-name="city?.name ?? null"
    :initial-scope="scope"
    :initial-discover-channel="channel"
    :initial-keyword="keyword"
    :recent="recent"
    @back="goBack"
    @submit="submit"
    @remember="remember"
    @open="open"
    @category="openCategory"
    @clear-recent="clearRecent"
  />
  <SearchUnavailable v-else-if="!enabled" />
</template>
