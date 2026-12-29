<script setup lang="ts">
import { onShow, onHide, onReachBottom } from '@dcloudio/uni-app'
import { computed, ref } from 'vue'
import RootAppTabBar from '@/app-shell/components/RootAppTabBar.vue'
import { platformCityApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { PLACE_PREVIEW_ENABLED } from '@/features/place/application/place-preview'
import { resolveCityOpening } from '@/features/platform/application/city-opening'
import HomeProductShelves from '@/features/recommend/presentation/HomeProductShelves.vue'
import { SCAN_PATH } from '@/features/scan/navigation/scan-routes'
import { buildSearchPreUrl } from '@/features/search/navigation/search-routes'
import { currentOrDefaultCity } from '@/shared/city/application/current-or-default-city'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { useCitySheet } from '@/shared/city/presentation/use-city-sheet'
import CitySelectionSheet from '@/shared/city/presentation/CitySelectionSheet.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'

const store = useCurrentCityStore()
const city = computed(() => currentOrDefaultCity(store.currentCity))
const sheet = useCitySheet(platformCityApi, scrollToTop)
const { isOpen, directory, isLoading, error, recentCities, isRelocating } = sheet
const local = computed(() => !PLACE_PREVIEW_ENABLED || resolveCityOpening(directory.value, city.value?.code ?? '') === 'OPEN')
const active = ref(false)
const shelves = ref<InstanceType<typeof HomeProductShelves> | null>(null)
function scrollToTop() { uni.pageScrollTo({ scrollTop: 0, duration: 0 }) }
function scan() { uni.navigateTo({ url: SCAN_PATH }) }
function search() { uni.navigateTo({ url: buildSearchPreUrl({ scope: 'PRODUCT' }) }) }

onShow(() => {
  active.value = true
  if (!store.currentCity && city.value) store.setCurrentCity(city.value)
  void sheet.loadDirectory()
})
onHide(() => { active.value = false })
onReachBottom(() => { void shelves.value?.loadMore() })
</script>

<template>
  <view class="shop" data-testid="shop-page">
    <view class="header">
      <view class="finder">
        <button v-if="PLACE_PREVIEW_ENABLED" aria-label="扫一扫" class="scan" @click="scan"><LineIcon name="scan" :size="19" color="#263548" /></button>
        <button class="search" data-testid="shop-search" @click="search">
          <text>搜索品牌、型号、设备</text><text class="action">搜索</text>
        </button>
      </view>
      <button class="city" data-testid="shop-city" @click="sheet.open">{{ city?.name.replace(/市$/, '') || '选择城市' }} ▾</button>
    </view>
    <view v-if="!MALL_PREVIEW_ENABLED" class="state">商城尚未开通</view>
    <view v-else-if="!city" class="state"><button @click="sheet.open">选择城市查看商品</button></view>
    <HomeProductShelves v-else-if="directory || !PLACE_PREVIEW_ENABLED || error" :key="city.code + local" ref="shelves"
      shop :city-code="city.code" :city-name="city.name" :active="active" :show-local="local" />
    <view v-else class="state">正在加载商城…</view>
    <button v-if="error && !isOpen" class="state" @click="sheet.loadDirectory">城市信息未更新，点击重试</button>
    <CitySelectionSheet v-if="isOpen" :directory="directory" :current-city="store.currentCity"
      :located-city-name="store.locatedCityName" :recent-cities="recentCities" :loading="isLoading"
      :error="error" :relocating="isRelocating" @close="sheet.close" @retry="sheet.loadDirectory"
      @relocate="sheet.relocate" @select="sheet.select" />
    <RootAppTabBar active="SHOP" @reselect="scrollToTop" />
  </view>
</template>

<style scoped>
.shop { min-height: 100vh; padding: 0 16px var(--app-root-tabbar-content-offset); background: white; box-sizing: border-box; }
.header { position: sticky; top: 0; z-index: 10; display: flex; align-items: center; gap: 12px; padding: calc(8px + var(--status-bar-height, 0px)) 0 10px; background: white; }
.header button { padding: 0; min-width: 0; min-height: 44px; background: transparent; line-height: 1.4; margin: 0; font-size: 13px; }
.header button::after { border: 0; }
.finder { background: #f3f5f8; border-radius: 12px; display: flex; min-width: 0; flex: 1; align-items: center; height: 39px; }
.scan { width: 44px; display: grid; place-items: center; }
.search { display: flex; flex: 1; align-items: center; color: #79818e; }
.search text:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-left: 1px solid #d6dae0; padding-left: 8px; }
.action { color: #c74c00; flex: none; margin-left: auto; padding: 0 11px; font-weight: 650; }
.header .city { display: flex; align-items: center; max-width: 26%; font-weight: 700; color: #121e2b; white-space: nowrap; text-overflow: ellipsis; }
.state { padding: 32px 0; color: #6a7682; text-align: center; font-size: 14px; background: white; }
</style>
