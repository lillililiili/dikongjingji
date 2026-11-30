<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import { storeToRefs } from 'pinia'

import RootAppTabBar from '@/app-shell/components/RootAppTabBar.vue'
import { useCurrentCityStore } from '@/shared/city/state/current-city'

import { getInspectionCatalogQuery } from '../../../contracts/inspection-runtime'
import type {
  ActionResult,
  InspectionHostActionPort,
} from '../../../application/ports/inspection-host-action-port'
import type { ServiceIntent } from '../../../application/catalog/inspection-service-intent'
import {
  loadDevelopmentCatalog,
  type DevelopmentCatalogScenario,
} from '../fixtures/development-catalog-source'
import CatalogFilterSheet, {
  type CatalogFilterValue,
} from '../components/CatalogFilterSheet.vue'
import CatalogHeader from '../components/CatalogHeader.vue'
import CatalogToolbar from '../components/CatalogToolbar.vue'
import InspectionServiceCard from '../components/InspectionServiceCard.vue'
import {
  DEFAULT_CATALOG_QUERY,
  EMPTY_CATALOG_CONTENT,
  EMPTY_CATALOG_FILTER_OPTIONS,
  applyCatalogCategory,
  applyCatalogSearch,
  applyCatalogSort,
  getCatalogLoadErrorCopy,
  mergeCatalogPage,
  normalizeCatalogRouteEntry,
  normalizeCatalogQuery,
  resolveCatalogEmptyReason,
  type CatalogCategory,
  type CatalogFilterOptions,
  type CatalogLoadErrorCode,
  type CatalogSort,
  type InspectionCatalogContent,
  type InspectionCatalogService,
} from '../model/inspection-catalog'

interface CatalogRouteQuery {
  cityCode?: string
  categoryCode?: string
  keyword?: string
  sort?: string
  openFilter?: string
  catalogFixtureState?: string
}

const DEVELOPMENT_CITIES = [
  { code: '370500', name: '东营市' },
  { code: '370100', name: '济南市' },
  { code: '370200', name: '青岛市' },
] as const

const currentCityStore = useCurrentCityStore()
const { currentCity } = storeToRefs(currentCityStore)
const content = ref<InspectionCatalogContent>(EMPTY_CATALOG_CONTENT)
const query = ref({ ...DEFAULT_CATALOG_QUERY })
const keywordInput = ref('')
const filters = ref<CatalogFilterValue>({
  method: 'ALL',
  availability: 'ALL',
  priceMode: 'ALL',
  includesReport: false,
})
const filterOptions = ref<CatalogFilterOptions>(
  EMPTY_CATALOG_FILTER_OPTIONS,
)
const isLoading = ref(true)
const isRefreshing = ref(false)
const isLoadingMore = ref(false)
const hasMore = ref(false)
const loadError = ref<CatalogLoadErrorCode | null>(null)
const refreshError = ref('')
const filterSheetOpen = ref(false)
const hasValidLocation = ref(false)
const currentLocation = ref<{
  latitude: number
  longitude: number
} | null>(null)
const showCustomerServiceEntry = import.meta.env.DEV
const showServiceActions = import.meta.env.DEV
const developmentCatalogScenario =
  ref<DevelopmentCatalogScenario>('content')
let loadRevision = 0

const displayCityName = computed(
  () => currentCity.value?.name ?? '选择城市',
)

const visibleServices = computed(() => content.value.services)
const hasActiveFilters = computed(
  () =>
    filters.value.method !== 'ALL' ||
    filters.value.availability !== 'ALL' ||
    filters.value.priceMode !== 'ALL' ||
    filters.value.includesReport,
)
const emptyReason = computed(() =>
  resolveCatalogEmptyReason({
    hasCity: Boolean(currentCity.value),
    keyword: query.value.keyword,
    category: query.value.category,
    hasFilters: hasActiveFilters.value,
  }),
)
const emptyCopy = computed(() => {
  if (emptyReason.value === 'CITY_REQUIRED') {
    return {
      title: '请先选择服务城市',
      description: '选择城市后查看当地可用的巡检服务',
    }
  }

  if (emptyReason.value === 'CITY_UNAVAILABLE') {
    return {
      title: '当前城市暂无巡检服务',
      description: '可切换其他城市或稍后再试',
    }
  }

  if (emptyReason.value === 'SEARCH') {
    return {
      title: '没有找到相关服务',
      description: '请更换关键词后重试',
    }
  }

  return {
    title: '没有符合筛选条件的服务',
    description: '请减少筛选条件后重试',
  }
})
const loadErrorCopy = computed(() =>
  loadError.value
    ? getCatalogLoadErrorCopy(loadError.value)
    : null,
)

const hostActionGateway: Pick<
  InspectionHostActionPort,
  'handleInspectionServiceIntent'
> = {
  handleInspectionServiceIntent(
    intent: ServiceIntent,
  ): Promise<ActionResult> {
    const actionLabel =
      intent.type === 'OPEN_DETAIL'
        ? '服务详情'
        : intent.type === 'CONSULT'
          ? '咨询'
          : '预约'

    return Promise.resolve({
      status: 'UNAVAILABLE',
      message: `${actionLabel}将在下一阶段接入`,
    })
  },
}

onLoad((routeQuery: CatalogRouteQuery | undefined) => {
  const entry = normalizeCatalogRouteEntry(routeQuery?.categoryCode)

  if (!entry.accepted) {
    uni.showToast({
      title: '该巡检分类暂未开放',
      icon: 'none',
      duration: 1000,
    })
    setTimeout(returnToPortal, 900)
    return
  }

  query.value = normalizeCatalogQuery({
    keyword: routeQuery?.keyword,
    category: entry.category,
    sort: routeQuery?.sort,
  })
  keywordInput.value = query.value.keyword
  filterSheetOpen.value = routeQuery?.openFilter === 'true'
  if (import.meta.env.DEV) {
    restoreDevelopmentScenario(routeQuery?.catalogFixtureState)
  }
  restoreDevelopmentCity(routeQuery?.cityCode)
  restoreRouteCity(routeQuery?.cityCode)
  void initializeCatalog()
})

async function initializeCatalog(): Promise<void> {
  await Promise.all([
    loadFilterOptions(),
    loadCatalogContent(),
  ])
}

async function loadFilterOptions(): Promise<void> {
  const cityCode = currentCity.value?.code
  if (!cityCode) {
    filterOptions.value = EMPTY_CATALOG_FILTER_OPTIONS
    return
  }

  try {
    const catalogQuery = await getInspectionCatalogQuery()
    const nextOptions = await catalogQuery.filters(cityCode)
    filterOptions.value = nextOptions
    if (nextOptions.city) {
      currentCityStore.setCurrentCity(nextOptions.city)
    }
  } catch {
    filterOptions.value = EMPTY_CATALOG_FILTER_OPTIONS
  }
}

async function loadCatalogContent(
  mode: 'replace' | 'append' = 'replace',
  requestedPage = query.value.page,
): Promise<void> {
  if (!currentCity.value) {
    content.value = EMPTY_CATALOG_CONTENT
    hasMore.value = false
    isLoading.value = false
    isRefreshing.value = false
    return
  }

  const requestCityCode = currentCity.value.code
  const revision = ++loadRevision
  const previousContent = content.value
  const requestQuery = {
    ...query.value,
    page: requestedPage,
  }

  if (mode === 'replace' && !isRefreshing.value) {
    isLoading.value = true
  }

  loadError.value = null
  refreshError.value = ''

  try {
    if (
      import.meta.env.DEV &&
      developmentCatalogScenario.value !== 'content'
    ) {
      const developmentPage = await loadDevelopmentCatalog(
        developmentCatalogScenario.value,
        {
          query: requestQuery,
          filters: { ...filters.value },
        },
      )

      if (revision === loadRevision) {
        if (mode === 'append') {
          const merged = mergeCatalogPage(
            previousContent.services,
            developmentPage.services,
            developmentPage.hasMore,
          )
          content.value = {
            services: merged.services,
          }
          hasMore.value = merged.hasMore
          query.value = {
            ...query.value,
            page: requestedPage,
          }
        } else {
          content.value = {
            services: developmentPage.services,
          }
          hasMore.value = developmentPage.hasMore
        }
      }
    } else {
      const catalogQuery = await getInspectionCatalogQuery()
      const page = await catalogQuery.services({
        cityCode: requestCityCode,
        keyword: requestQuery.keyword,
        categoryCode: requestQuery.category,
        serviceMethods:
          filters.value.method === 'ALL'
            ? []
            : [filters.value.method],
        availability:
          filters.value.availability === 'ALL'
            ? []
            : [filters.value.availability],
        priceModes:
          filters.value.priceMode === 'ALL'
            ? []
            : [filters.value.priceMode],
        includesReport: filters.value.includesReport || undefined,
        sort: requestQuery.sort,
        latitude: currentLocation.value?.latitude,
        longitude: currentLocation.value?.longitude,
        page: requestedPage,
        size: requestQuery.size,
      })

      if (revision === loadRevision) {
        if (mode === 'append') {
          const merged = mergeCatalogPage(
            previousContent.services,
            page.services,
            page.hasMore,
          )
          content.value = { services: merged.services }
          hasMore.value = merged.hasMore
          query.value = {
            ...query.value,
            page: requestedPage,
          }
        } else {
          content.value = { services: page.services }
          hasMore.value = page.hasMore
        }
      }
    }
  } catch (error) {
    if (revision === loadRevision) {
      const errorCode = resolveCatalogErrorCode(error)

      if (
        (isRefreshing.value || mode === 'append') &&
        previousContent.services.length > 0
      ) {
        content.value = previousContent
        refreshError.value =
          getCatalogLoadErrorCopy(errorCode).description
        uni.showToast({
          title:
            mode === 'append'
              ? '加载更多失败，请稍后重试'
              : '刷新失败，已保留当前列表',
          icon: 'none',
        })
      } else {
        content.value = EMPTY_CATALOG_CONTENT
        hasMore.value = false
        loadError.value = errorCode
      }
    }
  } finally {
    if (revision === loadRevision) {
      isLoading.value = false
      isRefreshing.value = false
    }
  }
}

async function refreshCatalog(): Promise<void> {
  if (
    isRefreshing.value ||
    isLoading.value ||
    isLoadingMore.value
  ) {
    return
  }

  isRefreshing.value = true
  query.value = {
    ...query.value,
    page: 1,
  }
  await loadCatalogContent()
}

async function loadMore(): Promise<void> {
  if (
    isLoading.value ||
    isRefreshing.value ||
    isLoadingMore.value ||
    !hasMore.value
  ) {
    return
  }

  isLoadingMore.value = true

  try {
    await loadCatalogContent('append', query.value.page + 1)
  } finally {
    isLoadingMore.value = false
  }
}

function searchCatalog(): void {
  query.value = applyCatalogSearch(query.value, keywordInput.value)
  keywordInput.value = query.value.keyword
  void loadCatalogContent()
}

function selectCategory(category: CatalogCategory): void {
  query.value = applyCatalogCategory(query.value, category)
  void loadCatalogContent()
}

async function selectSort(sort: CatalogSort): Promise<void> {
  if (sort !== 'DISTANCE_ASC' || hasValidLocation.value) {
    query.value = applyCatalogSort(
      query.value,
      sort,
      hasValidLocation.value,
    ).query
    void loadCatalogContent()
    return
  }

  await requestLocationForDistanceSort()
}

function requestLocationForDistanceSort(): Promise<void> {
  return new Promise((resolve) => {
    uni.getLocation({
      type: 'wgs84',
      success: (location) => {
        hasValidLocation.value =
          Number.isFinite(location.latitude) &&
          Number.isFinite(location.longitude)
        currentLocation.value = hasValidLocation.value
          ? {
              latitude: location.latitude,
              longitude: location.longitude,
            }
          : null
        query.value = applyCatalogSort(
          query.value,
          'DISTANCE_ASC',
          hasValidLocation.value,
        ).query
        void loadCatalogContent()
        resolve()
      },
      fail: () => {
        const result = applyCatalogSort(
          query.value,
          'DISTANCE_ASC',
          false,
        )
        query.value = result.query
        void loadCatalogContent()
        uni.showToast({
          title: result.fallbackReason ?? '距离排序暂不可用',
          icon: 'none',
        })
        resolve()
      },
    })
  })
}

function applyFilters(value: CatalogFilterValue): void {
  filters.value = value
  query.value = {
    ...query.value,
    page: 1,
  }
  filterSheetOpen.value = false
  void loadCatalogContent()
}

function resetFilters(): void {
  filters.value = {
    method: 'ALL',
    availability: 'ALL',
    priceMode: 'ALL',
    includesReport: false,
  }
  query.value = {
    ...query.value,
    page: 1,
  }
  void loadCatalogContent()
}

function clearCatalogConditions(): void {
  keywordInput.value = ''
  query.value = {
    ...DEFAULT_CATALOG_QUERY,
  }
  resetFilters()
}

function retryCatalog(): void {
  if (import.meta.env.DEV) {
    developmentCatalogScenario.value = 'content'
  }

  void loadCatalogContent()
}

async function handleServiceIntent(
  intent: ServiceIntent,
): Promise<void> {
  const result = await hostActionGateway.handleInspectionServiceIntent(
    intent,
  )

  if (result.status === 'UNAVAILABLE') {
    uni.showToast({
      title: result.message,
      icon: 'none',
    })
  }
}

function resolveCatalogErrorCode(
  error: unknown,
): CatalogLoadErrorCode {
  if (error && typeof error === 'object' && 'code' in error) {
    if (error.code === 'TIMEOUT') {
      return 'TIMEOUT'
    }

    if (error.code === 'NETWORK') {
      return 'NETWORK'
    }
  }

  return 'SERVER'
}

function restoreDevelopmentScenario(
  scenario: string | undefined,
): void {
  if (!import.meta.env.DEV) {
    return
  }

  if (
    scenario === 'loading' ||
    scenario === 'empty' ||
    scenario === 'network' ||
    scenario === 'timeout' ||
    scenario === 'server'
  ) {
    developmentCatalogScenario.value = scenario
  }
}

function selectCity(): void {
  if (!import.meta.env.DEV) {
    uni.showToast({
      title: '城市选择能力待平台接入',
      icon: 'none',
    })
    return
  }

  uni.showActionSheet({
    itemList: DEVELOPMENT_CITIES.map((city) => city.name),
    success: ({ tapIndex }) => {
      const city = DEVELOPMENT_CITIES[tapIndex]

      if (!city) {
        return
      }

      currentCityStore.setCurrentCity({ ...city })
      query.value = {
        ...query.value,
        page: 1,
      }
      void loadFilterOptions()
      void loadCatalogContent()
    },
  })
}

function restoreDevelopmentCity(cityCode: string | undefined): void {
  if (!import.meta.env.DEV || currentCity.value) {
    return
  }

  const city =
    DEVELOPMENT_CITIES.find((item) => item.code === cityCode) ??
    DEVELOPMENT_CITIES[0]

  if (city) {
    currentCityStore.setCurrentCity({ ...city })
  }
}

function restoreRouteCity(cityCode: string | undefined): void {
  if (currentCity.value || !cityCode) {
    return
  }

  currentCityStore.setCurrentCity({
    code: cityCode,
    name: '当前城市',
  })
}

function returnToPortal(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }

  uni.redirectTo({
    url: '/pages/service/inspection/index',
  })
}

function showCustomerService(): void {
  uni.showToast({
    title: '客服能力由平台统一接入',
    icon: 'none',
  })
}
</script>

<template>
  <view class="inspection-catalog" data-testid="inspection-catalog">
    <view class="inspection-catalog__surface">
      <CatalogHeader
        v-model:keyword="keywordInput"
        :show-customer-service="showCustomerServiceEntry"
        @back="returnToPortal"
        @customer-service="showCustomerService"
        @search="searchCatalog"
        @filter="filterSheetOpen = true"
      />
      <CatalogToolbar
        :category="query.category"
        :sort="query.sort"
        :city-name="displayCityName"
        :categories="filterOptions.categories"
        @category="selectCategory"
        @sort="selectSort"
        @city="selectCity"
      />

      <scroll-view
        class="inspection-catalog__scroll"
        data-testid="catalog-scroll"
        scroll-y
        :show-scrollbar="false"
        refresher-enabled
        :refresher-triggered="isRefreshing"
        @refresherrefresh="refreshCatalog"
        @scrolltolower="loadMore"
      >
        <main class="inspection-catalog__content">
          <view
            v-if="isLoading"
            class="catalog-skeleton"
            aria-label="正在加载巡检服务"
          >
            <view
              v-for="index in 4"
              :key="index"
              class="catalog-skeleton__card"
            >
              <view class="catalog-skeleton__image" />
              <view class="catalog-skeleton__copy">
                <view class="catalog-skeleton__line catalog-skeleton__line--title" />
                <view class="catalog-skeleton__line" />
                <view class="catalog-skeleton__line catalog-skeleton__line--short" />
              </view>
            </view>
          </view>

          <view
            v-else-if="loadErrorCopy"
            class="catalog-state"
          >
            <UniIcons
              type="info-filled"
              size="42"
              color="#b8bdc4"
            />
            <text class="catalog-state__title">
              {{ loadErrorCopy.title }}
            </text>
            <text class="catalog-state__description">
              {{ loadErrorCopy.description }}
            </text>
            <button
              class="catalog-state__action"
              data-testid="catalog-retry"
              @click="retryCatalog"
            >
              重新加载
            </button>
          </view>

          <view
            v-else-if="visibleServices.length === 0"
            class="catalog-state"
          >
            <UniIcons type="search" size="42" color="#b8bdc4" />
            <text class="catalog-state__title">
              {{ emptyCopy.title }}
            </text>
            <text class="catalog-state__description">
              {{ emptyCopy.description }}
            </text>
            <button
              class="catalog-state__action"
              data-testid="catalog-empty-action"
              @click="
                emptyReason === 'CITY_REQUIRED' ||
                emptyReason === 'CITY_UNAVAILABLE'
                  ? selectCity()
                  : clearCatalogConditions()
              "
            >
              {{
                emptyReason === 'CITY_REQUIRED' ||
                emptyReason === 'CITY_UNAVAILABLE'
                  ? '切换城市'
                  : '清空条件'
              }}
            </button>
          </view>

          <template v-else>
            <view
              v-if="refreshError"
              class="catalog-refresh-error"
            >
              <UniIcons
                type="info"
                size="15"
                color="#b06b2f"
              />
              <text>{{ refreshError }}</text>
            </view>
            <InspectionServiceCard
              v-for="service in visibleServices"
              :key="service.id"
              :service="service"
              :service-actions-enabled="showServiceActions"
              @intent="handleServiceIntent"
            />
            <text
              v-if="isLoadingMore"
              class="inspection-catalog__loading-more"
            >
              正在加载更多
            </text>
            <button
              v-else-if="hasMore"
              class="inspection-catalog__load-more"
              data-testid="catalog-load-more"
              @click="loadMore"
            >
              上拉或点击加载更多
            </button>
            <text
              v-else
              class="inspection-catalog__end"
            >
              没有更多服务了
            </text>
          </template>
        </main>
      </scroll-view>
    </view>

    <CatalogFilterSheet
      v-if="filterSheetOpen"
      :model-value="filters"
      :service-method-options="filterOptions.serviceMethods"
      :availability-options="filterOptions.availability"
      :price-mode-options="filterOptions.priceModes"
      :supports-report-filter="filterOptions.supportsReportFilter"
      @close="filterSheetOpen = false"
      @apply="applyFilters"
      @reset="resetFilters"
    />
    <RootAppTabBar active="SERVICE" />
  </view>
</template>

<style scoped>
.inspection-catalog {
  min-height: 100vh;
  color: #1e2126;
  background: #f7f8fa;
  box-sizing: border-box;
}

.inspection-catalog__surface {
  width: 100%;
  max-width: 600px;
  min-height: 100vh;
  margin: 0 auto;
  background: #ffffff;
}

.inspection-catalog__scroll {
  width: 100%;
  height: calc(
    100vh - env(safe-area-inset-top) - 133px -
      env(safe-area-inset-bottom)
  );
  background: #f7f8fa;
}

.inspection-catalog__content {
  display: flex;
  min-height: 100%;
  padding:
    6px
    clamp(8px, 2.4vw, 14px)
    calc(18px + 52px + env(safe-area-inset-bottom));
  flex-direction: column;
  gap: 4px;
  background: #f7f8fa;
  box-sizing: border-box;
}

.catalog-skeleton {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.catalog-skeleton__card {
  display: grid;
  overflow: hidden;
  min-height: 104px;
  grid-template-columns: clamp(112px, 34vw, 142px) minmax(0, 1fr);
  border-radius: 12px;
  background: #ffffff;
}

.catalog-skeleton__image,
.catalog-skeleton__line {
  background: linear-gradient(
    100deg,
    #eceff2 20%,
    #f8f9fa 40%,
    #eceff2 60%
  );
  background-size: 200% 100%;
  animation: catalog-shimmer 1.2s ease-in-out infinite;
}

.catalog-skeleton__copy {
  padding: 14px 12px;
}

.catalog-skeleton__line {
  height: 12px;
  margin-top: 10px;
  border-radius: 6px;
}

.catalog-skeleton__line--title {
  width: 78%;
  height: 18px;
  margin-top: 0;
}

.catalog-skeleton__line--short {
  width: 56%;
}

.catalog-state {
  display: flex;
  min-height: 360px;
  padding: 48px 24px;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  box-sizing: border-box;
  text-align: center;
}

.catalog-state__title {
  margin-top: 14px;
  color: #353940;
  font-size: 18px;
  font-weight: 700;
}

.catalog-state__description {
  margin-top: 7px;
  color: #878d95;
  font-size: 13px;
  line-height: 1.5;
}

.catalog-state__action {
  min-width: 112px;
  height: 44px;
  margin-top: 18px;
  border: 0;
  border-radius: 23px;
  color: #ffffff;
  background: #ff5a00;
  font-size: 14px;
  font-weight: 650;
}

.catalog-state__action::after {
  border: 0;
}

.catalog-refresh-error {
  display: flex;
  min-height: 36px;
  padding: 6px 10px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border-radius: 8px;
  color: #95602e;
  background: #fff4e7;
  font-size: 12px;
  line-height: 1.4;
  box-sizing: border-box;
}

.inspection-catalog__loading-more,
.inspection-catalog__load-more,
.inspection-catalog__end {
  display: block;
  padding: 9px 0 4px;
  color: #a1a6ad;
  font-size: 12px;
  text-align: center;
}

.inspection-catalog__load-more {
  width: 100%;
  min-height: 44px;
  margin: 0;
  border: 0;
  background: transparent;
  line-height: 1.4;
}

.inspection-catalog__load-more::after {
  border: 0;
}

.inspection-catalog__scroll :deep(.uni-scroll-view::-webkit-scrollbar) {
  display: none;
}

@keyframes catalog-shimmer {
  0% {
    background-position: 120% 0;
  }

  100% {
    background-position: -120% 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .catalog-skeleton__image,
  .catalog-skeleton__line {
    animation: none;
  }
}
</style>
