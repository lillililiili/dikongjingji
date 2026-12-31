<script setup lang="ts">
import { onHide, onLoad, onPageScroll, onReachBottom, onShareAppMessage, onShareTimeline, onShow } from '@dcloudio/uni-app'
import { buildMpShareAppMessage, buildMpShareTimeline } from '@/shared/platform/share'
import BackToTopButton from '@/shared/ui/BackToTopButton.vue'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import HomeHeader from '@/app-shell/components/HomeHeader.vue'
import { ACCOUNT_PREVIEW_ENABLED } from '@/features/account/application/account-preview'
import { prefersManualHomeCity, shouldOpenOnboardingNow, takeManualHomeCityRequest } from '@/features/account/application/onboarding-consent'
import { ONBOARDING_PATH } from '@/features/account/navigation/account-routes'
import { useMessageScroll } from '@/app-shell/state/message-position'
import RootAppTabBar from '@/app-shell/components/RootAppTabBar.vue'
import { availableInClosedCity, homeCarouselTarget, type HomeCarouselSlide } from '@/app-shell/navigation/home-carousel'
import { promotionPreviewPath, readHomeCityCode, readPromotionPreview } from '@packages/home-carousel/destination'
import { openHomeMall } from '@/app-shell/navigation/home-entry'
import { loadHomeCarousel } from '@/features/recommend/data/home-carousel-api'
import {
  isHomeChannelSearchable,
  isHomeEntryTargetVisible,
  homeBrowsePath,
  readHomeBrowseView,
  resolveHomeSearchPlaceholder,
  resolveVisibleHomeChannels,
  type HomeChannelCode,
  type HomeBrowseView,
  type HomeEntryTarget,
} from '@/app-shell/navigation/home-channels'
import { useHomeChannelStore } from '@/app-shell/state/home-channel'
import ActivityBrowseChannel from '@/features/activity/presentation/channel/ActivityBrowseChannel.vue'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import type { MallCatalogTarget } from '@/features/mall/navigation/mall-routes'
import { buildPortalSearchUrl } from '@/features/inspection/application/portal/build-portal-navigation'
import { platformCityApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import PlatformHomePage from '@/features/inspection/presentation/platform/home/PlatformHomePage.vue'
import { createPlatformFeatureGateway } from '@/features/platform/application/platform-feature-gateway'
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
import { SERVICE_SEARCH_PLACEHOLDER } from '@/features/search/domain/search'
import {
  buildSearchPreUrl,
  searchScopeOfHomeChannel,
} from '@/features/search/navigation/search-routes'
import { resolveCurrentCity } from '@/shared/city/application/resolve-current-city'
import { findCityByLocatedName } from '@/shared/city/domain/city-directory'
import { locateCurrentCityName } from '@/shared/city/data/uni-city-location'
import { mpPrivacyPromptState } from '@/shared/platform/privacy'
import CitySelectionSheet from '@/shared/city/presentation/CitySelectionSheet.vue'
import { useCitySheet } from '@/shared/city/presentation/use-city-sheet'
import {
  useCurrentCityStore,
  type CurrentCity,
} from '@/shared/city/state/current-city'

const currentCityStore = useCurrentCityStore()
const channelStore = useHomeChannelStore()
const { activeChannel, activeView } = storeToRefs(channelStore)
const cityError = ref('')
const requestedHomeCity = ref<string | null>(null)
const browseCity = computed(() => {
  const city = currentCityStore.currentCity
  return requestedHomeCity.value && city?.code !== requestedHomeCity.value ? null : city
})
const keyword = ref('')
const serviceSearchPlaceholder = ref<string | null>(null)
const recommendPage = ref<{ loadMore(): Promise<void> } | null>(null)
const scrollPositions = new Map<HomeBrowseView, number>()
const showBackToTop = ref(false)
let currentScrollTop = 0
let contentRequestVersion = 0

const visibleChannels = resolveVisibleHomeChannels(PLATFORM_PREVIEW_ENABLED)
const carouselSlides = ref<HomeCarouselSlide[]>([])

// #ifdef MP-WEIXIN
onShareAppMessage(() => buildMpShareAppMessage({
  title: '汇智地空 · 机器人与低空服务平台',
  path: '/pages/home/index',
}))
onShareTimeline(() => buildMpShareTimeline({
  title: '汇智地空 · 机器人与低空服务平台',
}))
// #endif
const carouselError = ref(false)
const pageVisible = ref(false)
const browserVisible = ref(true)
let carouselRequest = 0
let carouselTimer: ReturnType<typeof setTimeout> | undefined
function syncBrowserVisibility(): void { browserVisible.value = !document.hidden }
function stopCarouselTimer(): void { clearTimeout(carouselTimer) }
onMounted(() => {
  if (typeof document === 'undefined') return
  syncBrowserVisibility()
  document.addEventListener('visibilitychange', syncBrowserVisibility)
})
onBeforeUnmount(() => {
  ++carouselRequest
  stopCarouselTimer()
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', syncBrowserVisibility)
})
async function refreshCarousel(): Promise<void> {
  stopCarouselTimer()
  const request = ++carouselRequest
  const city = currentCityStore.currentCity?.code
  carouselError.value = false
  if (!city || !pageVisible.value || !browserVisible.value) return
  try {
    const { slides, refreshAfterMs } = await loadHomeCarousel(city, PLATFORM_PREVIEW_ENABLED)
    if (request !== carouselRequest) return
    carouselSlides.value = slides
    if (refreshAfterMs !== null) {
      // Browsers interpret values beyond a signed 32-bit delay as an immediate timer.
      carouselTimer = setTimeout(refreshCarousel, Math.min(refreshAfterMs + 100, 2_147_483_647))
    }
  } catch {
    if (request === carouselRequest) {
      carouselSlides.value = []
      carouselError.value = true
    }
  }
}
watch([() => currentCityStore.currentCity?.code, pageVisible, browserVisible], ([city], [previousCity]) => {
  if (city !== previousCity) carouselSlides.value = []
  void refreshCarousel()
})
const serviceChannelOpened = ref(activeChannel.value === 'SERVICE')
const activityChannelOpened = ref(activeChannel.value === 'ACTIVITY')
const activityChannel = ref<InstanceType<typeof ActivityBrowseChannel> | null>(null)
const serviceChannel = ref<{ searchServices(keyword: string): boolean; loadMore(): void } | null>(null)
// Board CityClosed (preview builds, plan 08 S5-10): a city the directory marks 筹备中 or 未开通
// keeps only the nationwide channels and shows the closed card on 推荐 (features/platform/application/city-opening.ts).
const cityDirectoryForOpening = ref<CityDirectory | null>(null)
const cityOpening = computed(() => resolveCityOpening(
  cityDirectoryForOpening.value,
  browseCity.value?.code ?? '',
))
const cityClosed = computed(() => PLACE_PREVIEW_ENABLED && isCityClosed(cityOpening.value))
const localShoppingAvailable = computed(() => !PLACE_PREVIEW_ENABLED || cityOpening.value === 'OPEN')
const visibleCarousel = computed(() => cityClosed.value
  ? carouselSlides.value.filter(slide => slide.nationwide)
  : carouselSlides.value)
const headerChannels = computed(() => (cityClosed.value
  ? visibleChannels.filter((channel) => (CLOSED_CITY_CHANNELS as readonly string[]).includes(channel.code))
  : visibleChannels))
// The open city a closed one offers to switch to.
const openCity = computed<CurrentCity | null>(() => openCityToSwitchTo(
  cityDirectoryForOpening.value,
  currentCityStore.currentCity?.code ?? null,
  defaultCity(),
))

watch([cityClosed, activeChannel], ([closed]) => {
  if (closed && !(CLOSED_CITY_CHANNELS as readonly string[]).includes(activeChannel.value)) selectChannel('RECOMMEND')
})

function switchToOpenCity(): void {
  if (!openCity.value) return
  usedFallbackDefaultCity.value = false
  currentCityStore.setCurrentCity(openCity.value)
  rememberHomeCityInHistory(openCity.value.code)
  void loadHomeContent()
}

function notifyWhenOpen(): void {
  uni.showToast({ title: '城市开通提醒尚未上线，开通后首页会直接显示本地内容', icon: 'none' })
}

function openNationwide(target: 'MALL' | 'COURSE'): void {
  if (target === 'COURSE') {
    // This entrance opens the existing online course channel, separate from shopping offers.
    openHomeMall({ category: 'COURSE' })
    return
  }
  selectChannel(target)
}

const searchPlaceholder = computed(() => {
  const channel = activeView.value
  if (channel === 'SERVICE') {
    if (SEARCH_PREVIEW_ENABLED) return SERVICE_SEARCH_PLACEHOLDER
    if (serviceSearchPlaceholder.value) return serviceSearchPlaceholder.value
  }
  if (channel === 'RECOMMEND' && cityClosed.value && MALL_PREVIEW_ENABLED) return '搜索全国发货商品'
  return resolveHomeSearchPlaceholder(channel, PLATFORM_PREVIEW_ENABLED)
})

function openSearchPage(): void {
  uni.navigateTo({ url: buildSearchPreUrl({ scope: searchScopeOfHomeChannel(activeView.value) }) })
}

function openScan(): void {
  if (PLACE_PREVIEW_ENABLED) {
    uni.navigateTo({ url: SCAN_PATH })
    return
  }
  handleIntent({ type: 'SCAN' })
}

const cityName = computed(
  () => browseCity.value?.name ?? '选择城市',
)
const featureGateway = createPlatformFeatureGateway(PLATFORM_PREVIEW_ENABLED
  ? { HOME_SEARCH: 'NEXT_PHASE', SCAN: 'NEXT_PHASE' }
  : { HOME_SEARCH: 'HIDDEN', SCAN: 'HIDDEN' })
const citySheet = useCitySheet(platformCityApi, () => {
  usedFallbackDefaultCity.value = false
  if (currentCityStore.currentCity) rememberHomeCityInHistory(currentCityStore.currentCity.code)
  void loadHomeContent()
})
const {
  isOpen: citySheetOpen,
  directory: cityDirectory,
  isLoading: cityDirectoryLoading,
  error: cityDirectoryError,
  recentCities,
  isRelocating,
  locationDenied,
} = citySheet

function defaultCity(): CurrentCity | null {
  const code = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_CODE?.trim()
  const name = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_NAME?.trim()
  return code && name ? { code, name } : null
}

const usedFallbackDefaultCity = ref(false)
let fallbackRelocating = false

async function restoreDefaultCity(): Promise<CurrentCity> {
  if (currentCityStore.currentCity) return currentCityStore.currentCity
  const previousCode = prefersManualHomeCity() ? recentCities.value[0]?.code : undefined
  const city = await restoreHomeCity(previousCode, defaultCity(), () => platformCityApi.load())
  if (currentCityStore.currentCity) return currentCityStore.currentCity
  if (!city) {
    void citySheet.open()
    throw new Error('CITY_NOT_SELECTED')
  }
  usedFallbackDefaultCity.value = true
  currentCityStore.setCurrentCity(city)
  return city
}

async function locateHomeCity(): Promise<string> {
  const request = currentCityStore.beginLocation()
  try {
    const name = await locateCurrentCityName(6000)
    if (!currentCityStore.finishLocation(request, name)) throw new Error('CITY_LOCATION_SUPERSEDED')
    return name
  } catch (error) {
    currentCityStore.finishLocation(request, null)
    throw error
  }
}

async function retryLocateFromFallback(): Promise<void> {
  if (fallbackRelocating || !usedFallbackDefaultCity.value || prefersManualHomeCity()) return
  fallbackRelocating = true
  const cityBeforeRetry = currentCityStore.currentCity?.code
  try {
    const locatedName = await locateHomeCity()
    const directory = await platformCityApi.load()
    if (!usedFallbackDefaultCity.value || prefersManualHomeCity()) return
    if (currentCityStore.currentCity?.code !== cityBeforeRetry) return
    const locatedCity = findCityByLocatedName(directory, locatedName)
    if (!locatedCity || !(locatedCity.serviceStatus === 'OPEN'
      || directory.openCities?.some((city) => city.code === locatedCity.code))) {
      return
    }
    usedFallbackDefaultCity.value = false
    cityDirectoryForOpening.value = directory
    currentCityStore.setCurrentCity({
      code: locatedCity.code,
      name: locatedCity.name,
      provinceCode: locatedCity.provinceCode,
    })
    rememberHomeCityInHistory(locatedCity.code)
  } catch {
    // Keep the fallback city silently if location is still unavailable or denied.
  } finally {
    fallbackRelocating = false
  }
}

watch(() => mpPrivacyPromptState.visible, (visible, wasVisible) => {
  if (wasVisible && !visible && usedFallbackDefaultCity.value && !prefersManualHomeCity()) {
    void retryLocateFromFallback()
  }
})

let resolvingCity: Promise<CurrentCity> | null = null
function resolveHomeCity(): Promise<CurrentCity> {
  if (prefersManualHomeCity()) return restoreDefaultCity()
  resolvingCity ??= resolveCurrentCity({
    getCurrentCity: () => currentCityStore.currentCity,
    setCurrentCity: (city) => {
      usedFallbackDefaultCity.value = false
      currentCityStore.setCurrentCity(city)
    },
    locateCityName: locateHomeCity,
    loadDirectory: () => platformCityApi.load(),
    restoreDefaultCity,
  }).finally(() => { resolvingCity = null })
  return resolvingCity
}

let promotionPreview: ReturnType<typeof readPromotionPreview> = null
onLoad(query => {
  requestedHomeCity.value = readHomeCityCode(query)
  promotionPreview = readPromotionPreview(query)
  const view = readHomeBrowseView(query)
  if (view) channelStore.selectChannel(view)
})

function rememberHomeCityInHistory(code?: string | null): void {
  // #ifdef H5
  const url = new URL(window.location.href)
  const currentPath = url.hash.slice(1).split('?')[0]
  if (currentPath && currentPath !== '/' && currentPath !== '/pages/home/index') return
  const path = homeBrowsePath(activeView.value, code)
  url.hash = path
  const state = window.history.state
  // Vue Router also uses state.current when it writes the previous entry during navigateTo.
  window.history.replaceState(state?.current ? { ...state, current: path } : state, '', url)
  // #endif
}

async function loadHomeContent(): Promise<void> {
  const requestVersion = ++contentRequestVersion
  cityError.value = ''
  try {
    if (requestedHomeCity.value) {
      const cityCode = requestedHomeCity.value
      const target = promotionPreview?.target
      const directory = await platformCityApi.load()
      if (!pageVisible.value || requestVersion !== contentRequestVersion) return
      promotionPreview = null
      requestedHomeCity.value = null
      const city = directory.provinces.flatMap(province => province.cities).find(item => item.code === cityCode)
      if (city) {
        usedFallbackDefaultCity.value = false
        cityDirectoryForOpening.value = directory
        currentCityStore.setCurrentCity(city)
        rememberHomeCityInHistory(cityCode)
        if (!target) return
        const entry = homeCarouselTarget(target, cityCode)
        if (isHomeEntryTargetVisible(entry, PLATFORM_PREVIEW_ENABLED) && (!cityClosed.value || availableInClosedCity(target))) {
          openEntry(entry)
        } else {
          uni.showToast({ title: '此推广在当前城市或版本暂未开放', icon: 'none' })
        }
        return
      }
      uni.showToast({ title: '所选城市已不可用', icon: 'none' })
    }
    const city = await resolveHomeCity()
    if (requestVersion !== contentRequestVersion) return
    if (pageVisible.value && activeView.value !== 'RECOMMEND') rememberHomeCityInHistory(city.code)
    if (PLACE_PREVIEW_ENABLED) {
      // The status is read with the directory every time the page is shown, so an operator's
      // change shows up without restarting the App. A failed read leaves the page as it is.
      void platformCityApi.load()
        .then((directory) => {
          if (requestVersion === contentRequestVersion) cityDirectoryForOpening.value = directory
        })
        .catch(() => undefined)
    }
  } catch (error) {
    if (requestVersion !== contentRequestVersion) return
    cityError.value = error instanceof Error && error.message === 'CITY_NOT_SELECTED'
      ? '请选择城市后继续浏览' : '城市信息暂时无法加载'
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

function handleIntent(intent: PlatformFeatureIntent): void {
  const resolution = featureGateway.resolve(intent)
  if (resolution.action === 'SHOW_NEXT_PHASE') {
    uni.showToast({ title: resolution.message, icon: 'none' })
  }
}

// Inline search is used only in builds with unified search disabled.
function submitSearch(): void {
  if (activeChannel.value === 'RECOMMEND' && MALL_PREVIEW_ENABLED) {
    void openMallForCity({ keyword: keyword.value })
    return
  }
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

async function openMallForCity(filter: Pick<MallCatalogTarget, 'category' | 'keyword'> = {}): Promise<void> {
  const code = currentCityStore.currentCity?.code
  if (!code) { void citySheet.open(); return }
  if (PLACE_PREVIEW_ENABLED && cityOpening.value === 'UNKNOWN') {
    try {
      const directory = await platformCityApi.load()
      if (currentCityStore.currentCity?.code !== code || !pageVisible.value) return
      cityDirectoryForOpening.value = directory
    } catch {
      uni.showToast({ title: '城市信息暂时无法加载，请重试', icon: 'none' })
      return
    }
  }
  rememberHomeCityInHistory(code)
  openHomeMall({ ...filter, shelf: localShoppingAvailable.value ? 'CITY' : 'NATIONWIDE', cityCode: code })
}

function selectChannel(channel: HomeChannelCode): void {
  if (channel === 'MALL') {
    void openMallForCity()
    return
  }
  channelStore.selectChannel(channel)
}

function openEntry(target: HomeEntryTarget): void {
  if (target.type === 'CHANNEL') {
    if (target.channel === 'MALL') {
      void openMallForCity({ category: target.mallCategory })
      return
    }
    selectChannel(target.channel)
    return
  }
  uni.navigateTo({ url: target.url })
}

function restoreChannelScroll(channel: HomeBrowseView): void {
  uni.pageScrollTo({
    scrollTop: scrollPositions.get(channel) ?? 0,
    duration: 0,
  })
}

function scrollToTop(): void {
  uni.pageScrollTo({ scrollTop: 0, duration: 200 })
}

watch(activeView, async (channel, previousChannel) => {
  keyword.value = ''
  if (channel === 'SERVICE') serviceChannelOpened.value = true
  if (activeChannel.value === 'ACTIVITY') activityChannelOpened.value = true
  if (!pageVisible.value) return
  // A tap can follow a scroll before H5 delivers its next onPageScroll event.
  let previousTop = currentScrollTop
  // #ifdef H5
  previousTop = window.scrollY
  // #endif
  scrollPositions.set(previousChannel, previousTop)
  if (!promotionPreview && !requestedHomeCity.value) {
    rememberHomeCityInHistory(currentCityStore.currentCity?.code)
  }
  await nextTick()
  if (pageVisible.value && channel === activeView.value) restoreChannelScroll(channel)
})

onPageScroll(({ scrollTop }) => {
  currentScrollTop = scrollTop
  showBackToTop.value = scrollTop > 700
})

onReachBottom(() => {
  if (activeChannel.value === 'RECOMMEND') void recommendPage.value?.loadMore()
  if (activeChannel.value === 'SERVICE') serviceChannel.value?.loadMore()
  if (activeChannel.value === 'ACTIVITY') void activityChannel.value?.loadMore()
})

onShow(() => {
  // 首次启动 (S5-8): a built preview asks for the privacy consent once before anything else.
  if (shouldOpenOnboardingNow(ACCOUNT_PREVIEW_ENABLED)) {
    const previewPath = promotionPreview ? promotionPreviewPath(
      promotionPreview.target.type, promotionPreview.target.id, promotionPreview.cityCode)
      : homeBrowsePath(activeView.value, requestedHomeCity.value)
    const query = previewPath?.split('?')[1]
    uni.reLaunch({ url: query ? ONBOARDING_PATH + '?' + query : ONBOARDING_PATH })
    return
  }
  pageVisible.value = true
  if (takeManualHomeCityRequest() && !requestedHomeCity.value) void citySheet.open()
  void loadHomeContent()
  if (usedFallbackDefaultCity.value && !prefersManualHomeCity() && !currentCityStore.locatedCityName) {
    void retryLocateFromFallback()
  }
  void nextTick(() => {
    if (!pageVisible.value) return
    if (activeView.value !== 'RECOMMEND' && !promotionPreview && !requestedHomeCity.value) {
      rememberHomeCityInHistory(currentCityStore.currentCity?.code)
    }
    restoreChannelScroll(activeView.value)
  })
})

onHide(() => {
  pageVisible.value = false
  scrollPositions.set(activeView.value, currentScrollTop)
})
const { scrolling, noteScroll } = useMessageScroll()
onPageScroll(noteScroll)
const searchFocused = ref(false)
</script>

<template>
  <view class="home-page message-host" :class="{ 'home-page--channel': activeChannel !== 'RECOMMEND' }" data-testid="home-page">
    <!-- The status bar is drawn over the page in the App; this strip keeps scrolled content from
         showing under the clock. Its height is 0 in a browser. -->
    <view class="home-page__status-bar" />
    <view class="home-page__sticky">
      <HomeHeader
        v-model:keyword="keyword"
        :city-name="cityName"
        :channels="headerChannels"
        :active-channel="activeChannel"
        :search-placeholder="searchPlaceholder"
        :show-search="activeChannel !== 'ACTIVITY' || SEARCH_PREVIEW_ENABLED"
        :show-scan="PLACE_PREVIEW_ENABLED"
        :search-entry="SEARCH_PREVIEW_ENABLED"
        @focus-change="searchFocused = $event"
        @select-city="citySheet.open"
        @select-channel="channelStore.selectTab"
        @search="submitSearch"
        @scan="openScan"
        @open-search="openSearchPage"
      />
    </view>

    <view v-if="cityClosed" v-show="activeChannel === 'RECOMMEND'">
      <CityClosedPanel
        :compact="MALL_PREVIEW_ENABLED"
        :city-name="currentCityStore.currentCity?.name ?? ''"
        :opening="cityOpening"
        :open-city-name="openCity?.name ?? null"
        @switch-city="switchToOpenCity"
        @notify="notifyWhenOpen"
        @open="openNationwide"
      />
    </view>
    <view v-show="activeChannel === 'RECOMMEND'">
      <PlatformHomePage
        v-if="browseCity"
        ref="recommendPage"
        :city-code="browseCity.code"
        :city-name="browseCity.name"
        :show-local="localShoppingAvailable"
        :carousel-slides="visibleCarousel"
        :carousel-error="carouselError"
        :carousel-active="pageVisible && activeChannel === 'RECOMMEND'"
        @retry-carousel="refreshCarousel"
        @select-entry="openEntry"
      />
      <view v-else class="home-page__placeholder">
        <text>{{ cityError || '正在确定所在城市' }}</text>
        <button v-if="cityError" class="home-page__retry" @click="loadHomeContent">重试</button>
      </view>
    </view>

    <!-- Stays mounted behind v-show so returning to the channel does not refetch M01. -->
    <view
      v-if="serviceChannelOpened && browseCity"
      v-show="activeChannel === 'SERVICE'"
    >
      <PlatformServiceChannel
        ref="serviceChannel"
        :active="activeChannel === 'SERVICE'"
        :city-code="browseCity.code"
        @search-placeholder-change="serviceSearchPlaceholder = $event"
      />
    </view>
    <view
      v-else-if="activeChannel === 'SERVICE'"
      class="home-page__placeholder"
      data-testid="home-city-pending"
    >
      <text>{{ cityError || '正在确定服务城市' }}</text>
      <button v-if="cityError" class="home-page__retry" @click="loadHomeContent">重试</button>
    </view>

    <!-- Mounted on first visit and kept, so filters and the loaded pages survive a channel switch. -->
    <view
      v-if="activityChannelOpened && browseCity"
      v-show="activeChannel === 'ACTIVITY'"
    >
      <ActivityBrowseChannel
        ref="activityChannel"
        :active="pageVisible && activeChannel === 'ACTIVITY'"
        :section="activeView === 'VENUE' ? 'VENUE' : 'ACTIVITY'"
        :city-code="browseCity.code"
        @select="channelStore.selectChannel"
      />
    </view>
    <view
      v-else-if="activeChannel === 'ACTIVITY'"
      class="home-page__placeholder"
      data-testid="home-city-pending"
    >
      <text>{{ cityError || '正在确定所在城市' }}</text>
      <button v-if="cityError" class="home-page__retry" @click="loadHomeContent">重试</button>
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
    <BackToTopButton :visible="showBackToTop && !citySheetOpen && !searchFocused" />
    <RootAppTabBar :message-hidden="citySheetOpen || searchFocused" :scrolling="scrolling" :back-top-visible="showBackToTop" active="HOME" @reselect="scrollToTop" />
  </view>
</template>

<style scoped>
.home-page {
  min-height: 100vh;
  padding-bottom: var(--app-root-tabbar-content-offset);
  background: #fff;
  box-sizing: border-box;
}

.home-page--channel { background: #f5f7fc; }
.home-page__sticky { position: sticky; top: 0; z-index: 10; background: #fff; }

.home-page__status-bar {
  position: fixed;
  z-index: 30;
  top: 0;
  right: 0;
  left: 0;
  height: var(--status-bar-height);
  background: #fff;
}

.home-page__placeholder {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 360px;
  margin: 4px var(--app-page-horizontal-gutter) 0;
  align-items: center;
  justify-content: center;
  border-radius: 16px;
  color: #8a929b;
  background: #ffffff;
  font-size: 14px;
}
.home-page__retry {
  padding: 6px 18px;
  color: #b34400;
  background: #fff4e8;
  font-size: 14px;
}
</style>
