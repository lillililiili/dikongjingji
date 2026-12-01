<script setup lang="ts">
import { onHide, onPageScroll, onReachBottom, onShow } from '@dcloudio/uni-app'
import { storeToRefs } from 'pinia'
import { computed, nextTick, ref, watch } from 'vue'

import HomeHeader from '@/app-shell/components/HomeHeader.vue'
import { ACCOUNT_PREVIEW_ENABLED } from '@/features/account/application/account-preview'
import { prefersManualHomeCity, shouldOpenOnboardingNow, takeManualHomeCityRequest } from '@/features/account/application/onboarding-consent'
import { ONBOARDING_PATH } from '@/features/account/navigation/account-routes'
import RootAppTabBar from '@/app-shell/components/RootAppTabBar.vue'
import type { HomeCarouselSlide } from '@/app-shell/navigation/home-carousel'
import { loadHomeCarousel } from '@/features/recommend/data/home-carousel-api'
import {
  isHomeChannelSearchable,
  resolveHomeChannelCards,
  resolveHomeKingEntries,
  resolveHomeSearchPlaceholder,
  resolveVisibleHomeChannels,
  type HomeChannelCode,
  type HomeEntryTarget,
  type HomeMallCategory,
} from '@/app-shell/navigation/home-channels'
import { useHomeChannelStore } from '@/app-shell/state/home-channel'
import ActivityChannel from '@/features/activity/presentation/channel/ActivityChannel.vue'
import ExperienceChannel from '@/features/experience/presentation/channel/ExperienceChannel.vue'
import MallChannel from '@/features/mall/presentation/channel/MallChannel.vue'
import { buildPortalHotServiceUrl, buildPortalSearchUrl } from '@/features/inspection/application/portal/build-portal-navigation'
import {
  inspectionCatalogApi,
  platformCityApi,
} from '@/features/inspection/data/service-flow/uni-booking-http-client'
import PlatformHomePage from '@/features/inspection/presentation/platform/home/PlatformHomePage.vue'
import {
  createPlatformHomeContentFromPortal,
  resolvePlatformHomeState,
  type PlatformHomeFeaturedService,
  type PlatformHomeViewState,
} from '@/features/inspection/presentation/platform/home/platform-home'
import { createPlatformFeatureGateway } from '@/features/platform/application/platform-feature-gateway'
import HomeRecommendBlocks from '@/features/recommend/presentation/HomeRecommendBlocks.vue'
import { PLATFORM_PREVIEW_ENABLED } from '@/features/platform/application/platform-preview'
import type { PlatformFeatureIntent } from '@/features/platform/domain/platform-feature-intent'
import PlatformServiceChannel from '@/features/platform/presentation/service/PlatformServiceChannel.vue'
import { PLACE_PREVIEW_ENABLED } from '@/features/place/application/place-preview'
import {
  CLOSED_CITY_CHANNELS,
  isCityClosed,
  openCityToSwitchTo,
  resolveCityOpening,
  restoreHomeCity,
} from '@/features/platform/application/city-opening'
import type { CityDirectory } from '@/shared/city/domain/city-directory'
import CityClosedPanel from '@/features/platform/presentation/closed/CityClosedPanel.vue'
import { SCAN_PATH } from '@/features/scan/navigation/scan-routes'
import { SEARCH_PREVIEW_ENABLED } from '@/features/search/application/search-preview'
import {
  buildSearchPreUrl,
  searchScopeOfHomeChannel,
} from '@/features/search/navigation/search-routes'
import { resolveCurrentCity } from '@/shared/city/application/resolve-current-city'
import CitySelectionSheet from '@/shared/city/presentation/CitySelectionSheet.vue'
import { useCitySheet } from '@/shared/city/presentation/use-city-sheet'
import {
  resolveLocatedCityName,
  useCurrentCityStore,
  type CurrentCity,
} from '@/shared/city/state/current-city'

const currentCityStore = useCurrentCityStore()
const channelStore = useHomeChannelStore()
const { activeChannel } = storeToRefs(channelStore)
const state = ref<PlatformHomeViewState>({ kind: 'loading' })
const keyword = ref('')
const serviceSearchPlaceholder = ref<string | null>(null)
// The mall channel's words follow its category tab (MallDrone: 搜索无人机型号或品牌, …).
const mallSearchPlaceholder = ref<string | null>(null)
const scrollPositions = new Map<HomeChannelCode, number>()
let currentScrollTop = 0
let contentRequestVersion = 0
let loadedHomeCityCode: string | undefined

const visibleChannels = resolveVisibleHomeChannels(PLATFORM_PREVIEW_ENABLED)
const channelCards = resolveHomeChannelCards(PLATFORM_PREVIEW_ENABLED)
const kingEntries = resolveHomeKingEntries(PLATFORM_PREVIEW_ENABLED)
const carouselSlides = ref<HomeCarouselSlide[]>([])
const carouselError = ref(false)
const pageVisible = ref(false)
let carouselRequest = 0
async function refreshCarousel(): Promise<void> {
  const request = ++carouselRequest
  const city = currentCityStore.currentCity?.code
  carouselError.value = false
  if (!city || !pageVisible.value) return
  try {
    const slides = await loadHomeCarousel(city, PLATFORM_PREVIEW_ENABLED)
    if (request === carouselRequest) carouselSlides.value = slides
  } catch {
    if (request === carouselRequest) {
      carouselSlides.value = []
      carouselError.value = true
    }
  }
}
watch([() => currentCityStore.currentCity?.code, pageVisible], ([city], [previousCity]) => {
  if (city !== previousCity) carouselSlides.value = []
  void refreshCarousel()
})
const serviceChannelOpened = ref(activeChannel.value === 'SERVICE')
const activityChannelOpened = ref(activeChannel.value === 'ACTIVITY')
const activityChannel = ref<{ loadMore(): Promise<void> } | null>(null)
const experienceChannelOpened = ref(activeChannel.value === 'EXPERIENCE')
const experienceChannel = ref<{ loadMore(): Promise<void> } | null>(null)
const mallChannelOpened = ref(activeChannel.value === 'MALL')
const mallChannel = ref<{ loadMore(): Promise<void> } | null>(null)
const serviceChannel = ref<{ searchServices(keyword: string): boolean } | null>(null)
// Set when a home entry asks for one mall category; the token makes a repeated request count.
const requestedMallCategory = ref<{ category: HomeMallCategory; token: number } | null>(null)
// The search box searches the mall while the mall channel is showing; an empty keyword ends it.
const requestedMallKeyword = ref<{ keyword: string; token: number } | null>(null)

function searchMall(searchKeyword: string): void {
  requestedMallKeyword.value = {
    keyword: searchKeyword.trim(),
    token: (requestedMallKeyword.value?.token ?? 0) + 1,
  }
}
const activeChannelLabel = computed(() =>
  visibleChannels.find((channel) => channel.code === activeChannel.value)?.label ?? '',
)
// Every channel now has its own content; kept so a channel added later shows a clear placeholder.
const CHANNELS_WITH_CONTENT: readonly HomeChannelCode[] = [
  'RECOMMEND',
  'SERVICE',
  'ACTIVITY',
  'EXPERIENCE',
  'MALL',
]
const isPlaceholderChannel = computed(() =>
  !CHANNELS_WITH_CONTENT.includes(activeChannel.value),
)
// Board CityClosed (preview builds, plan 08 S5-10): a city the directory marks 筹备中 or 未开通
// keeps only the nationwide channels and shows the closed card on 推荐 (features/platform/application/city-opening.ts).
const cityDirectoryForOpening = ref<CityDirectory | null>(null)
const cityOpening = computed(() => resolveCityOpening(
  cityDirectoryForOpening.value,
  currentCityStore.currentCity?.code ?? '',
))
const cityClosed = computed(() => PLACE_PREVIEW_ENABLED && isCityClosed(cityOpening.value))
const headerChannels = computed(() => (cityClosed.value
  ? visibleChannels.filter((channel) => (CLOSED_CITY_CHANNELS as readonly string[]).includes(channel.code))
  : visibleChannels))
// The open city a closed one offers to switch to.
const openCity = computed<CurrentCity | null>(() => openCityToSwitchTo(
  cityDirectoryForOpening.value,
  currentCityStore.currentCity?.code ?? null,
  defaultCity(),
))

watch(cityClosed, (closed) => {
  if (closed && !(CLOSED_CITY_CHANNELS as readonly string[]).includes(activeChannel.value)) selectChannel('RECOMMEND')
})

function switchToOpenCity(): void {
  if (!openCity.value) return
  currentCityStore.setCurrentCity(openCity.value)
  void loadHomeContent()
}

function notifyWhenOpen(): void {
  uni.showToast({ title: '城市开通提醒尚未上线，开通后首页会直接显示本地内容', icon: 'none' })
}

function openNationwide(target: 'EXPERIENCE' | 'MALL' | 'COURSE'): void {
  if (target === 'COURSE') {
    openEntry({ type: 'CHANNEL', channel: 'MALL', mallCategory: 'COURSE' })
    return
  }
  selectChannel(target)
}

const searchPlaceholder = computed(() =>
  (cityClosed.value && activeChannel.value === 'RECOMMEND' ? '搜索全国发货商品与线上体验' : null)
    ?? (activeChannel.value === 'MALL' ? mallSearchPlaceholder.value : null)
    ?? serviceSearchPlaceholder.value
    ?? resolveHomeSearchPlaceholder(activeChannel.value, PLATFORM_PREVIEW_ENABLED),
)
// Preview builds (S5-1): every channel's box opens the search page except 专业服务, whose box
// keeps going straight to the inspection catalog (AGENTS §9).
const searchEntry = computed(() => SEARCH_PREVIEW_ENABLED && activeChannel.value !== 'SERVICE')

function openSearchPage(): void {
  uni.navigateTo({ url: buildSearchPreUrl({ scope: searchScopeOfHomeChannel(activeChannel.value) }) })
}

// Preview builds open the scan landing page (board Scan); public builds hide the button.
function openScan(): void {
  if (PLACE_PREVIEW_ENABLED) {
    uni.navigateTo({ url: SCAN_PATH })
    return
  }
  handleIntent({ type: 'SCAN' })
}

// A mall tab or keyword asked for by the search pages (按类目找, 在商城里筛选).
function takePendingMall(): void {
  const request = channelStore.takePendingMall()
  if (!request) return
  if (request.category) {
    requestedMallCategory.value = {
      category: request.category,
      token: (requestedMallCategory.value?.token ?? 0) + 1,
    }
  }
  searchMall(request.keyword)
}

const cityName = computed(
  () => currentCityStore.currentCity?.name ?? '选择城市',
)
const featureGateway = createPlatformFeatureGateway(PLATFORM_PREVIEW_ENABLED
  ? { HOME_SEARCH: 'NEXT_PHASE', SCAN: 'NEXT_PHASE' }
  : { HOME_SEARCH: 'HIDDEN', SCAN: 'HIDDEN' })
const citySheet = useCitySheet(platformCityApi, () => {
  void loadHomeContent()
})
const {
  isOpen: citySheetOpen,
  directory: cityDirectory,
  isLoading: cityDirectoryLoading,
  error: cityDirectoryError,
  recentCities,
  isRelocating,
} = citySheet

function defaultCity(): CurrentCity | null {
  const code = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_CODE?.trim()
  const name = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_NAME?.trim()
  return code && name ? { code, name } : null
}

async function restoreDefaultCity(): Promise<CurrentCity> {
  if (currentCityStore.currentCity) return currentCityStore.currentCity
  const previousCode = prefersManualHomeCity() ? recentCities.value[0]?.code : undefined
  const city = await restoreHomeCity(previousCode, defaultCity(), () => platformCityApi.load())
  if (currentCityStore.currentCity) return currentCityStore.currentCity
  if (!city) {
    void citySheet.open()
    throw new Error('CITY_NOT_SELECTED')
  }
  currentCityStore.setCurrentCity(city)
  return city
}

// How long the first city waits for the location. Past this the default city is used, as when
// location is refused; the city sheet can still locate again later.
const LOCATE_TIMEOUT_MS = 6000

function locateCurrentCityName(): Promise<string> {
  return new Promise((resolve, reject) => {
    // An unanswered permission prompt or a stuck location service never calls back.
    setTimeout(() => reject(new Error('LOCATION_TIMEOUT')), LOCATE_TIMEOUT_MS)
    uni.getLocation({
      type: 'gcj02',
      geocode: true,
      isHighAccuracy: true,
      highAccuracyExpireTime: 5000,
      success: (result) => {
        try {
          resolve(resolveLocatedCityName(result.address))
        } catch (error) {
          reject(error)
        }
      },
      fail: reject,
    })
  })
}

async function loadHomeContent(): Promise<void> {
  const requestVersion = ++contentRequestVersion
  if (state.value.kind !== 'ready' || loadedHomeCityCode !== currentCityStore.currentCity?.code) {
    state.value = { kind: 'loading' }
  }
  try {
    const city = prefersManualHomeCity() ? await restoreDefaultCity() : await resolveCurrentCity({
      getCurrentCity: () => currentCityStore.currentCity,
      setCurrentCity: (located) => currentCityStore.setCurrentCity(located),
      locateCityName: locateCurrentCityName,
      loadDirectory: () => platformCityApi.load(),
      restoreDefaultCity,
    })
    if (PLACE_PREVIEW_ENABLED) {
      // The status is read with the directory every time the page is shown, so an operator's
      // change shows up without restarting the App. A failed read leaves the page as it is.
      void platformCityApi.load()
        .then((directory) => {
          if (requestVersion === contentRequestVersion) cityDirectoryForOpening.value = directory
        })
        .catch(() => undefined)
    }
    const portal = await inspectionCatalogApi.loadPortal(city.code, { homeFeatured: !PLATFORM_PREVIEW_ENABLED })
    if (requestVersion !== contentRequestVersion) return
    loadedHomeCityCode = city.code
    state.value = resolvePlatformHomeState({
      status: 'ready',
      content: createPlatformHomeContentFromPortal(portal),
    })
  } catch (error) {
    if (requestVersion !== contentRequestVersion) return
    const message = error instanceof Error && error.message === 'CITY_NOT_SELECTED'
      ? '请选择服务城市' : '首页内容加载失败，请稍后重试'
    state.value = { kind: 'error', message }
  }
}

function openCatalog(searchKeyword = ''): void {
  const cityCode = currentCityStore.currentCity?.code
  if (!cityCode) {
    void citySheet.open()
    return
  }

  uni.navigateTo({ url: buildPortalSearchUrl(cityCode, searchKeyword) })
}

function selectFeatured(service: PlatformHomeFeaturedService): void {
  uni.navigateTo({
    url: buildPortalHotServiceUrl(currentCityStore.currentCity?.code, service.id),
  })
}

function showUnavailable(): void {
  uni.showToast({ title: '该能力将在下一阶段接入', icon: 'none' })
}

function handleIntent(intent: PlatformFeatureIntent): void {
  const resolution = featureGateway.resolve(intent)
  if (resolution.action === 'SHOW_NEXT_PHASE') {
    uni.showToast({ title: resolution.message, icon: 'none' })
  }
}

function submitSearch(): void {
  if (activeChannel.value === 'MALL') {
    searchMall(keyword.value)
    return
  }
  // Aerial, survey, maintenance and support search their own catalog (F2, preview builds).
  if (activeChannel.value === 'SERVICE' && serviceChannel.value?.searchServices(keyword.value)) return
  if (
    isHomeChannelSearchable(activeChannel.value)
    && serviceSearchPlaceholder.value === null
  ) {
    openCatalog(keyword.value)
    return
  }
  handleIntent({ type: 'HOME_SEARCH', channel: activeChannel.value })
}

function selectChannel(channel: HomeChannelCode): void {
  channelStore.selectChannel(channel)
}

function openEntry(target: HomeEntryTarget): void {
  if (target.type === 'CHANNEL') {
    if (target.mallCategory) {
      requestedMallCategory.value = {
        category: target.mallCategory,
        token: (requestedMallCategory.value?.token ?? 0) + 1,
      }
    }
    selectChannel(target.channel)
    return
  }
  uni.navigateTo({ url: target.url })
}

function restoreChannelScroll(channel: HomeChannelCode): void {
  uni.pageScrollTo({
    scrollTop: scrollPositions.get(channel) ?? 0,
    duration: 0,
  })
}

function scrollToTop(): void {
  uni.pageScrollTo({ scrollTop: 0, duration: 200 })
}

watch(activeChannel, async (channel, previousChannel) => {
  // A tap can follow a scroll before H5 delivers its next onPageScroll event.
  let previousTop = currentScrollTop
  // #ifdef H5
  previousTop = window.scrollY
  // #endif
  scrollPositions.set(previousChannel, previousTop)
  keyword.value = ''
  // The box is emptied on every channel change, so a mall search ends with it.
  if (previousChannel === 'MALL' && requestedMallKeyword.value?.keyword) searchMall('')
  if (channel === 'SERVICE') serviceChannelOpened.value = true
  if (channel === 'ACTIVITY') activityChannelOpened.value = true
  if (channel === 'EXPERIENCE') experienceChannelOpened.value = true
  if (channel === 'MALL') mallChannelOpened.value = true
  await nextTick()
  if (channel === activeChannel.value) restoreChannelScroll(channel)
})

onPageScroll(({ scrollTop }) => {
  currentScrollTop = scrollTop
})

// The activity, experience and mall channels page through lists; the others have nothing to load at the bottom.
onReachBottom(() => {
  if (activeChannel.value === 'ACTIVITY') void activityChannel.value?.loadMore()
  if (activeChannel.value === 'EXPERIENCE') void experienceChannel.value?.loadMore()
  if (activeChannel.value === 'MALL') void mallChannel.value?.loadMore()
})

onShow(() => {
  // 首次启动 (S5-8): a built preview asks for the privacy consent once before anything else.
  if (shouldOpenOnboardingNow(ACCOUNT_PREVIEW_ENABLED)) {
    uni.reLaunch({ url: ONBOARDING_PATH })
    return
  }
  pageVisible.value = true
  takePendingMall()
  if (takeManualHomeCityRequest()) void citySheet.open()
  void loadHomeContent()
  void nextTick(() => restoreChannelScroll(activeChannel.value))
})

onHide(() => {
  pageVisible.value = false
  scrollPositions.set(activeChannel.value, currentScrollTop)
})
</script>

<template>
  <view class="home-page" data-testid="home-page">
    <!-- The status bar is drawn over the page in the App; this strip keeps scrolled content from
         showing under the clock. Its height is 0 in a browser. -->
    <view class="home-page__status-bar" />
    <HomeHeader
      v-model:keyword="keyword"
      :city-name="cityName"
      :channels="headerChannels"
      :active-channel="activeChannel"
      :search-placeholder="searchPlaceholder"
      :show-scan="PLATFORM_PREVIEW_ENABLED"
      :search-entry="searchEntry"
      @select-city="citySheet.open"
      @select-channel="selectChannel"
      @search="submitSearch"
      @scan="openScan"
      @open-search="openSearchPage"
    />

    <view v-if="cityClosed" v-show="activeChannel === 'RECOMMEND'">
      <CityClosedPanel
        :city-name="currentCityStore.currentCity?.name ?? ''"
        :opening="cityOpening"
        :open-city-name="openCity?.name ?? null"
        @switch-city="switchToOpenCity"
        @notify="notifyWhenOpen"
        @open="openNationwide"
      />
    </view>
    <view v-else v-show="activeChannel === 'RECOMMEND'">
      <PlatformHomePage
        :state="state"
        :city-name="currentCityStore.currentCity?.name"
        :cards="channelCards"
        :king-entries="kingEntries"
        :carousel-slides="carouselSlides"
        :carousel-error="carouselError"
        :carousel-active="pageVisible && activeChannel === 'RECOMMEND'"
        :show-sections="!PLATFORM_PREVIEW_ENABLED"
        @retry="loadHomeContent"
        @retry-carousel="refreshCarousel"
        @search="openCatalog"
        @select-entry="openEntry"
        @select-featured-service="selectFeatured"
        @select-activity="showUnavailable"
        @select-enterprise-solution="showUnavailable"
      />
      <!-- The blocks read the activity, mall and venue channels, which only preview builds have. -->
      <HomeRecommendBlocks
        v-if="PLATFORM_PREVIEW_ENABLED && currentCityStore.currentCity"
        :city-code="currentCityStore.currentCity.code"
        :city-name="currentCityStore.currentCity.name"
        @select-entry="openEntry"
      />
    </view>

    <!-- Stays mounted behind v-show so returning to the channel does not refetch M01. -->
    <view
      v-if="serviceChannelOpened && currentCityStore.currentCity"
      v-show="activeChannel === 'SERVICE'"
    >
      <PlatformServiceChannel
        ref="serviceChannel"
        :active="activeChannel === 'SERVICE'"
        :city-code="currentCityStore.currentCity.code"
        @search-placeholder-change="serviceSearchPlaceholder = $event"
      />
    </view>
    <view
      v-else-if="activeChannel === 'SERVICE'"
      class="home-page__placeholder"
      data-testid="home-city-pending"
    >
      <text>正在确定服务城市</text>
    </view>

    <!-- Mounted on first visit and kept, so filters and the loaded pages survive a channel switch. -->
    <view
      v-if="activityChannelOpened && currentCityStore.currentCity"
      v-show="activeChannel === 'ACTIVITY'"
    >
      <ActivityChannel
        ref="activityChannel"
        :active="pageVisible && activeChannel === 'ACTIVITY'"
        :city-code="currentCityStore.currentCity.code"
      />
    </view>
    <view
      v-else-if="activeChannel === 'ACTIVITY'"
      class="home-page__placeholder"
      data-testid="home-city-pending"
    >
      <text>正在确定所在城市</text>
    </view>

    <view
      v-if="experienceChannelOpened && currentCityStore.currentCity"
      v-show="activeChannel === 'EXPERIENCE'"
    >
      <ExperienceChannel
        ref="experienceChannel"
        :active="pageVisible && activeChannel === 'EXPERIENCE'"
        :city-code="currentCityStore.currentCity.code"
      />
    </view>
    <view
      v-else-if="activeChannel === 'EXPERIENCE'"
      class="home-page__placeholder"
      data-testid="home-city-pending"
    >
      <text>正在确定所在城市</text>
    </view>

    <view
      v-if="mallChannelOpened && currentCityStore.currentCity"
      v-show="activeChannel === 'MALL'"
    >
      <MallChannel
        ref="mallChannel"
        :active="pageVisible && activeChannel === 'MALL'"
        :city-code="currentCityStore.currentCity.code"
        :requested-category="requestedMallCategory"
        :requested-keyword="requestedMallKeyword"
        @keyword-change="keyword = $event"
        @search-placeholder-change="mallSearchPlaceholder = $event"
      />
    </view>
    <view
      v-else-if="activeChannel === 'MALL'"
      class="home-page__placeholder"
      data-testid="home-city-pending"
    >
      <text>正在确定所在城市</text>
    </view>

    <view
      v-if="isPlaceholderChannel"
      class="home-page__placeholder"
      data-testid="home-channel-placeholder"
    >
      <text>{{ activeChannelLabel }}频道建设中</text>
    </view>

    <CitySelectionSheet
      v-if="citySheetOpen"
      :directory="cityDirectory"
      :current-city="currentCityStore.currentCity"
      :recent-cities="recentCities"
      :loading="cityDirectoryLoading"
      :error="cityDirectoryError"
      :relocating="isRelocating"
      @close="citySheet.close"
      @retry="citySheet.loadDirectory"
      @relocate="citySheet.relocate"
      @select="citySheet.select"
    />
    <RootAppTabBar active="HOME" @reselect="scrollToTop" />
  </view>
</template>

<style scoped>
.home-page {
  min-height: 100vh;
  padding-bottom: var(--app-root-tabbar-content-offset);
  background: #f5f7fc;
  box-sizing: border-box;
}

.home-page__status-bar {
  position: fixed;
  z-index: 30;
  top: 0;
  right: 0;
  left: 0;
  height: var(--status-bar-height);
  background: #fff0e3;
}

.home-page__placeholder {
  display: flex;
  min-height: 360px;
  margin: 4px var(--app-page-horizontal-gutter) 0;
  align-items: center;
  justify-content: center;
  border-radius: 16px;
  color: #8a929b;
  background: #ffffff;
  font-size: 14px;
}
</style>
