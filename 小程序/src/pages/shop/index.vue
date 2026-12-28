<script setup lang="ts">
import { computed, ref } from 'vue'
import { onHide, onPageScroll, onReachBottom, onShow } from '@dcloudio/uni-app'
import { useMessageScroll } from '@/app-shell/state/message-position'
import RootAppTabBar from '@/app-shell/components/RootAppTabBar.vue'
import { createRecentSearches, GLOBAL_RECENT_SEARCH_KEY, uniSearchWordStorage } from '@/shared/search/recent-searches'
import { openHomeMall } from '@/app-shell/navigation/home-entry'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { COURSE_PREVIEW_ENABLED } from '@/features/course/application/course-preview'
import { RENTAL_PREVIEW_ENABLED } from '@/features/rental/application/rental-preview'
import { PLACE_PREVIEW_ENABLED } from '@/features/place/application/place-preview'
import { SCAN_PATH } from '@/features/scan/navigation/scan-routes'
import { platformCityApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import { resolveCityOpening } from '@/features/platform/application/city-opening'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { currentOrDefaultCity } from '@/shared/city/application/current-or-default-city'
import { useCitySheet } from '@/shared/city/presentation/use-city-sheet'
import CitySelectionSheet from '@/shared/city/presentation/CitySelectionSheet.vue'
import { mpHomeHeaderStyle, mpHomeChannelRowStyle } from '@/shared/ui/mp-nav-metrics'
import LineIcon from '@/shared/ui/LineIcon.vue'
import HomeProductShelves from '@/features/recommend/presentation/HomeProductShelves.vue'
import { mallEntries, shortcutIcons } from '@/features/recommend/application/home-entries'
import type { MallCategory } from '@/features/mall/domain/mall'

const headStyle = mpHomeHeaderStyle()
const rowStyle = mpHomeChannelRowStyle()
const cityStore = useCurrentCityStore()
const city = computed(() => currentOrDefaultCity(cityStore.currentCity))
const recent = createRecentSearches(uniSearchWordStorage, GLOBAL_RECENT_SEARCH_KEY)
const keyword = ref('')
const sheet = useCitySheet(platformCityApi, () => { keyword.value = '' })
const { isOpen, directory, recentCities, isLoading, error, isRelocating, locationDenied } = sheet
const categories = computed(() => mallEntries(COURSE_PREVIEW_ENABLED, RENTAL_PREVIEW_ENABLED && local.value))
const active = ref(false)
const shelves = ref<InstanceType<typeof HomeProductShelves> | null>(null)
const local = computed(() => !PLACE_PREVIEW_ENABLED || resolveCityOpening(directory.value, city.value?.code ?? '') === 'OPEN')
const ready = computed(() => !PLACE_PREVIEW_ENABLED || !!directory.value)

function open(category?: MallCategory): void {
  if (!city.value) { void sheet.open(); return }
  if (!ready.value) { void sheet.loadDirectory(); return }
  const word = category ? '' : keyword.value.trim()
  if (word) recent.add(word)
  openHomeMall({ category, keyword: word, cityCode: city.value.code, shelf: local.value ? 'CITY' : 'NATIONWIDE' })
}

function chooseCategory(): void {
  const items = categories.value
  uni.showActionSheet({
    itemList: items.map(item => item.label),
    success: ({ tapIndex }) => open(items[tapIndex]?.code),
  })
}
function scan(): void { uni.navigateTo({ url: SCAN_PATH }) }
onShow(() => {
  active.value = true
  if (MALL_PREVIEW_ENABLED && !ready.value && !isLoading.value) void sheet.loadDirectory()
})
onHide(() => { active.value = false })
onReachBottom(() => { void shelves.value?.loadMore() })
function reselectTab(): void {
  if (!active.value) return
  uni.pageScrollTo({ scrollTop: 0, duration: 200 })
  void shelves.value?.refresh()
}
const { scrolling, noteScroll } = useMessageScroll()
onPageScroll(noteScroll)
const searchFocused = ref(false)
</script>

<template>
  <view class="shop message-host">
    <template v-if="MALL_PREVIEW_ENABLED">
      <view class="shop__top" :style="{ ...headStyle, ...rowStyle }">
        <view class="shop__search">
          <button v-if="PLACE_PREVIEW_ENABLED" class="shop__scan" aria-label="扫一扫" @tap="scan"><LineIcon name="scan" :size="20" /><view class="shop__divider" /></button>
          <input v-model="keyword" @focus="searchFocused = true" @blur="searchFocused = false" class="shop__input" placeholder-style="color:#79818e;font-size:13px" placeholder="搜索品牌、型号、设备" confirm-type="search" maxlength="50" @confirm="open()" />
          <button class="shop__submit" @tap="open()">搜索</button>
        </view>
        <button class="shop__city" aria-label="切换城市" @tap="sheet.open">
          <text class="shop__city-name">{{ city?.name.replace(/市$/, '') || '选城市' }}</text>
          <LineIcon name="chevronDown" :size="14" />
        </button>
      </view>
      <view v-if="!ready || !city" class="shop__status">
        <button v-if="!city" class="shop__link" @tap="sheet.open">选择城市查看商品</button>
        <button v-else-if="error" class="shop__link" @tap="sheet.loadDirectory">城市信息加载失败，点此重试</button>
        <text v-else>正在加载商城…</text>
      </view>
      <template v-else>
        <HomeProductShelves :key="city.code + '-' + local" ref="shelves" :city-code="city.code" :city-name="city.name"
          :active="active" :show-local="local" shop @categories="chooseCategory" :paused="isOpen">
          <view class="shop__categories">
            <button v-for="item in categories" :key="item.code" class="shop__category message-obstacle" @tap="open(item.code)">
              <image class="shop__glyph" :src="shortcutIcons[item.icon]" mode="aspectFit" aria-hidden="true" />
              <text>{{ item.label }}</text>
            </button>
          </view>
        </HomeProductShelves>
      </template>
      <CitySelectionSheet v-if="isOpen" :directory="directory" :current-city="cityStore.currentCity"
        :located-city-name="cityStore.locatedCityName" :recent-cities="recentCities" :loading="isLoading"
        :error="error" :relocating="isRelocating" :location-denied="locationDenied" @close="sheet.close"
        @retry="sheet.loadDirectory" @relocate="sheet.relocate" @open-setting="sheet.openLocationSetting" @select="sheet.select" />
    </template>
    <view v-else class="shop__status">商城尚未开通</view>
    <RootAppTabBar :message-hidden="isOpen || searchFocused" :scrolling="scrolling" active="SHOP" @reselect="reselectTab" />
  </view>
</template>

<style scoped>
.shop { background: #fff; min-height: 100vh; box-sizing: border-box; padding: 0 var(--app-page-horizontal-gutter) var(--app-root-tabbar-content-offset); color: var(--app-ink); }
.shop__top, .shop__search, .shop__city, .shop__categories { display: flex; align-items: center; }
.shop__top {
  position: sticky;
  top: 0;
  z-index: 6;
  background: #fff;
  gap: 8px;
  margin: 0 -16px 0;
  padding: 0 16px 10px;
}
.shop__search { min-width: 0; flex: 1; height: 39px; box-sizing: border-box; background: #f3f5f8; border: 1px solid #edf0f3; border-radius: 12px; padding-left: 10px; }
.shop__input { min-width: 0; flex: 1; font-size: 14px; }
.shop__scan, .shop__city, .shop__submit, .shop__category, .shop__link {
  margin: 0; padding: 0; min-height: 44px; background: transparent; color: inherit; font-size: 14px; line-height: 1.35;
}
.shop__scan::after, .shop__city::after, .shop__submit::after, .shop__category::after, .shop__link::after { border: 0; }
.shop__scan { display: flex; align-items: center; width: 36px; gap: 7px; flex: none; }
.shop__divider { height: 16px; width: 1px; background: #d6dae0; }
.shop__submit, .shop__link { display: flex; align-items: center; justify-content: center; flex: none; color: #da5000; padding: 0 10px 0 6px; font-weight: 600; }
.shop__city { flex: none; gap: 3px; font-weight: 600; }
.shop__city-name { max-width: 64px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.shop__categories { padding: 20px 8px 0; }
@media (max-width: 374px) {
  .shop__categories { padding-inline: 0; }
  .shop__city-name { max-width: 42px; }
  .shop__submit { padding: 0 6px; }
  .shop__search { padding-left: 6px; }
  .shop__scan { width: 30px; gap: 4px; }
}
.shop__glyph { width: 24px; height: 24px; }
.shop__category { flex: 1; min-width: 0; font-weight: 500; display: flex; align-items: center; flex-direction: column; gap: 8px; font-size: 12px; white-space: nowrap; }
.shop__status { padding: 48px 0; text-align: center; color: var(--app-secondary-text); }
</style>
