<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'

import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { createPagedListLoader, emptyPagedList } from '@/shared/list/paged-list-loader'

import { inspectionCatalogApi } from '../../../data/service-flow/uni-booking-http-client'
import {
  buildPortalCategoryUrl,
  buildPortalServiceUrl,
  buildPortalViewAllUrl,
} from '../../../application/portal/build-portal-navigation'
import {
  EMPTY_PORTAL_CONTENT,
  createInspectionPortalContentLoader,
} from '../../../application/portal/resolve-portal-content'
import type {
  InspectionPortalCategory,
  InspectionPortalContent,
} from '../../../domain/inspection-portal-content'
import InspectionServiceCard from '../../catalog/components/InspectionServiceCard.vue'
import {
  CATALOG_PAGE_SIZE,
  DEFAULT_CATALOG_FILTERS,
  DEFAULT_CATALOG_QUERY,
  type InspectionCatalogService,
} from '../../catalog/model/inspection-catalog'
import InspectionCategoryGrid from '../components/InspectionCategoryGrid.vue'
import InspectionGuaranteeStrip from '../components/InspectionGuaranteeStrip.vue'

// The host resolves demand availability and handles navigation.
const props = withDefaults(defineProps<{
  showRequestAction?: boolean
}>(), { showRequestAction: false })

const emit = defineEmits<{
  publishDemand: []
}>()

const currentCityStore = useCurrentCityStore()
const { currentCity } = storeToRefs(currentCityStore)
const content = ref<InspectionPortalContent>(EMPTY_PORTAL_CONTENT)
const isLoading = ref(true)
const loadError = ref('')
const portalContentLoader = createInspectionPortalContentLoader(
  (cityCode) => inspectionCatalogApi.loadPortal(cityCode),
)
const serviceList = ref(emptyPagedList<InspectionCatalogService>())
const servicePager = createPagedListLoader<string, InspectionCatalogService>({
  pageSize: CATALOG_PAGE_SIZE,
  keyOf: (service) => service.id,
  getState: () => serviceList.value,
  setState: (state) => { serviceList.value = state },
  async loadPage(cityCode, page, size) {
    const { services, hasMore } = await inspectionCatalogApi.searchServices({
      cityCode, page, size, query: DEFAULT_CATALOG_QUERY, filters: DEFAULT_CATALOG_FILTERS, position: null,
    })
    return { items: services, hasMore }
  },
})

function reloadServices(): void {
  const cityCode = currentCity.value?.code
  if (cityCode) void servicePager.reload(cityCode)
}

defineExpose({ loadMore: servicePager.loadMore })

onMounted(() => {
  if (!currentCity.value) {
    const defaultCityCode = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_CODE?.trim()
    const defaultCityName = import.meta.env.VITE_INSPECTION_DEFAULT_CITY_NAME?.trim()
    if (defaultCityCode && defaultCityName) {
      currentCityStore.setCurrentCity({
        code: defaultCityCode,
        name: defaultCityName,
      })
    }
  }
})

watch(
  () => currentCity.value?.code,
  () => {
    void loadPortalContent()
    reloadServices()
  },
  // Let the home page remove local channels first if the new city is closed.
  { immediate: true },
)

async function loadPortalContent(): Promise<void> {
  isLoading.value = true
  loadError.value = ''

  const cityCode = currentCity.value?.code
  if (!cityCode) {
    portalContentLoader.invalidate()
    content.value = EMPTY_PORTAL_CONTENT
    loadError.value = '暂时无法获取当前城市'
    isLoading.value = false
    return
  }

  const result = await portalContentLoader.load(cityCode)
  if (result.kind === 'stale') return
  content.value = result.kind === 'loaded' ? result.content : EMPTY_PORTAL_CONTENT
  loadError.value = result.kind === 'error'
    ? '巡检分类加载失败，请稍后重试'
    : ''
  isLoading.value = false
}

function navigateToCatalog(url: string): void {
  uni.navigateTo({ url })
}

function selectCategory(category: InspectionPortalCategory): void {
  navigateToCatalog(
    buildPortalCategoryUrl(currentCity.value?.code, category.code),
  )
}

function openService(serviceId: string): void {
  const cityCode = currentCity.value?.code
  if (cityCode) uni.navigateTo({ url: buildPortalServiceUrl(cityCode, serviceId) })
}

function viewAllServices(): void {
  navigateToCatalog(buildPortalViewAllUrl(currentCity.value?.code))
}

</script>

<template>
  <view class="inspection-portal" data-testid="inspection-portal">
    <view class="inspection-portal__surface">
      <main class="inspection-portal__content">
        <view v-if="isLoading" class="portal-skeleton__grid" aria-label="正在加载巡检入口" />

        <view v-else-if="loadError" class="portal-state">
          <text class="portal-state__title">{{ loadError }}</text>
          <button
            class="portal-state__action"
            data-testid="portal-retry"
            @click="loadPortalContent"
          >
            重新加载
          </button>
        </view>

        <template v-else>
          <InspectionGuaranteeStrip :guarantees="content.guarantees" />
          <InspectionCategoryGrid
            v-if="content.categories.length"
            :categories="content.categories"
            @select="selectCategory"
            @more="navigateToCatalog(buildPortalCategoryUrl(currentCity?.code, 'MORE'))"
          />
        </template>
        <template v-if="currentCity">
          <view v-if="props.showRequestAction" class="portal-request" data-testid="portal-request">
            <view class="portal-request__copy">
              <text class="portal-request__title">需要定制巡检？</text>
              <text class="portal-request__note">填写地点和巡检要求</text>
            </view>
            <button
              class="portal-request__action"
              data-testid="portal-request-action"
              @click="emit('publishDemand')"
            >
              发布巡检需求
            </button>
          </view>
          <view class="portal-services" data-testid="portal-service-list">
            <view class="portal-services__heading">
              <text class="portal-services__title" role="heading" aria-level="2">巡检服务</text>
              <button class="portal-services__link" data-testid="portal-view-all" @click="viewAllServices">筛选排序</button>
            </view>
            <view v-if="serviceList.status === 'error'" class="portal-state" role="status">
              <text>巡检服务加载失败，请稍后重试</text>
              <button class="portal-state__action" @click="reloadServices">重新加载</button>
            </view>
            <text v-else-if="serviceList.status !== 'ready'" class="portal-services__status" role="status">正在加载巡检服务…</text>
            <view v-else-if="!serviceList.items.length" class="portal-state" data-testid="portal-empty">
              <text class="portal-state__title">{{ currentCity.name }}暂未上架巡检服务</text>
            </view>
            <template v-else>
              <InspectionServiceCard
                v-for="service in serviceList.items"
                :key="service.id"
                :service="service"
                show-provider
                @detail="openService"
              />
              <text v-if="serviceList.loadingMore" class="portal-services__status" role="status">正在加载更多…</text>
              <button v-else-if="serviceList.loadMoreFailed" class="portal-services__link"
                data-testid="portal-more-retry" @click="servicePager.loadMore">加载失败，点此重试</button>
              <button v-else-if="serviceList.hasMore" class="portal-services__link"
                data-testid="portal-load-more" @click="servicePager.loadMore">加载更多</button>
              <text v-else class="portal-services__status">没有更多服务了</text>
            </template>
          </view>
        </template>
      </main>
    </view>
  </view>
</template>

<style scoped>
/* Sizes and colours follow the 2026-11-14 prototype board HomeSvc (390 wide). */
.inspection-portal {
  background: #f5f7fc;
  box-sizing: border-box;
}

.inspection-portal__surface {
  width: 100%;
  max-width: 600px;
  margin: 0 auto;
  background: #f5f7fc;
}

.inspection-portal__content {
  display: flex;
  padding: 2px 0 16px;
  flex-direction: column;
  gap: 10px;
  background: #f5f7fc;
  box-sizing: border-box;
}

.portal-request {
  display: flex;
  padding: 12px 12px 12px 14px;
  align-items: center;
  gap: 10px;
  border-radius: 14px;
  background: linear-gradient(90deg, #fff0e3 0%, #fffaf5 100%);
}

.portal-request__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.portal-request__title {
  color: #202c42;
  font-size: 15px;
  font-weight: 700;
  line-height: 21px;
}

.portal-request__note {
  color: #627187;
  font-size: 12px;
  line-height: 17px;
}

.portal-request__action {
  display: flex;
  height: 44px;
  margin: 0;
  padding: 0 16px;
  flex: 0 0 auto;
  align-items: center;
  border: 0;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  box-shadow: 0 4px 10px rgba(243, 108, 23, 0.16);
  font-size: 15px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
}

.portal-request__action::after {
  border: 0;
}

.portal-services {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.portal-services__heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.portal-services__title {
  color: #202c42;
  font-size: 16px;
  font-weight: 700;
}

.portal-services__link,
.portal-services__status {
  margin: 0;
  padding: 10px 4px;
  background: transparent;
  color: #536178;
  font-size: 13px;
  line-height: 24px;
  text-align: center;
}

.portal-services__link::after {
  border: 0;
}

.portal-skeleton__grid {
  height: clamp(152px, 40.5vw, 243px);
  overflow: hidden;
  border-radius: 12px;
  background: linear-gradient(
    100deg,
    #eef0f3 20%,
    #f8f9fa 40%,
    #eef0f3 60%
  );
  background-size: 200% 100%;
  animation: portal-shimmer 1.2s ease-in-out infinite;
}

.portal-state {
  display: flex;
  padding: 24px 16px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 1px solid #ebedf0;
  border-radius: 14px;
  background: #ffffff;
  box-sizing: border-box;
  text-align: center;
}

.portal-state__title {
  color: #25282d;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.5;
}

.portal-state__action {
  display: inline-flex;
  min-width: 112px;
  min-height: 44px;
  margin-top: 18px;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 14px;
  font-weight: 650;
}

.portal-state__action::after {
  border: 0;
}

@keyframes portal-shimmer {
  0% {
    background-position: 120% 0;
  }

  100% {
    background-position: -120% 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .portal-skeleton__grid {
    animation: none;
  }
}
</style>
