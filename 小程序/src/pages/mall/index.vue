<script setup lang="ts">
import { onHide, onLoad, onPageScroll, onReachBottom, onShow } from '@dcloudio/uni-app'
import BackToTopButton from '@/shared/ui/BackToTopButton.vue'
import { computed, ref, watch } from 'vue'
import { mpHeaderBarStyle } from '@/shared/ui/mp-nav-metrics'

const mpHeadStyle = mpHeaderBarStyle()

import { openHomeChannel } from '@/app-shell/navigation/home-entry'
import { cityHomePath } from '@packages/home-carousel/destination'
import { regionDirectoryApi } from '@/features/account/data/region-api-client'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { MALL_KEYWORD_MAX, type MallCategory, type MallShelf } from '@/features/mall/domain/mall'
import { type MallCatalogAction, MALL_CATALOG_PATH, buildMallCatalogUrl, parseMallCatalogTarget } from '@/features/mall/navigation/mall-routes'
import MallChannel from '@/features/mall/presentation/channel/MallChannel.vue'
import { PRODUCT_SEARCH_PLACEHOLDER } from '@/features/search/domain/search'
import { currentOrDefaultCity } from '@/shared/city/application/current-or-default-city'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { createRecentSearches, GLOBAL_RECENT_SEARCH_KEY, uniSearchWordStorage } from '@/shared/search/recent-searches'
import { pageSearchKeyword } from '@/shared/search/page-search-keyword'
import LineIcon from '@/shared/ui/LineIcon.vue'

const cityStore = useCurrentCityStore()
const city = computed(() => currentOrDefaultCity(cityStore.currentCity))
const shelf = ref<MallShelf>()
const routeCityCode = ref<string>()
const localCityName = ref('')
const catalogCityCode = computed(() => routeCityCode.value ?? city.value?.code)
const localTitle = computed(() => `${localCityName.value.replace(/市$/, '')}本地好物`)
const channel = ref<InstanceType<typeof MallChannel> | null>(null)
const initialAction = ref<MallCatalogAction>()
const category = ref<MallCategory | null>(null)
const appliedKeyword = ref('')
const input = ref('')
const placeholder = ref(PRODUCT_SEARCH_PLACEHOLDER)
const ready = ref(false)
const active = ref(false)
const recent = createRecentSearches(uniSearchWordStorage, GLOBAL_RECENT_SEARCH_KEY)

onLoad((query) => {
  if (!MALL_PREVIEW_ENABLED) {
    openHomeChannel('RECOMMEND')
    return
  }
  const target = parseMallCatalogTarget({ ...query, keyword: pageSearchKeyword(query, MALL_CATALOG_PATH) })
  shelf.value = target.shelf
  if (target.shelf) routeCityCode.value = target.cityCode ?? city.value?.code
  if (target.shelf === 'LOCAL') {
    if (city.value?.code === routeCityCode.value) localCityName.value = city.value?.name ?? ''
    else if (routeCityCode.value) {
      // Shared links may target a different city from the one selected on this device.
      void regionDirectoryApi.load().then(directory => {
        const match = directory.provinces.flatMap(province => province.cities).find(item => item.code === routeCityCode.value)
        localCityName.value = match?.name ?? ''
      }).catch(() => { localCityName.value = '' })
    }
  }
  initialAction.value = target.action
  category.value = target.category
  setKeyword(target.keyword)
  ready.value = true
})

onShow(() => { active.value = true })
onHide(() => { active.value = false })
onReachBottom(() => { void channel.value?.loadMore() })
const scrollTop = ref(0)
onPageScroll((event) => { scrollTop.value = event.scrollTop })

// #ifdef H5
// Keep a refreshed or shared URL on the selected category and last submitted search.
watch([ready, active, appliedKeyword, category], ([loaded, visible, word, selected]) => {
  if (!loaded || !visible) return
  const url = new URL(window.location.href)
  const path = url.hash.slice(1).split('?')[0]
  const next = buildMallCatalogUrl({ category: selected, keyword: word, shelf: shelf.value, cityCode: routeCityCode.value })
  if (path !== MALL_CATALOG_PATH || url.hash.slice(1) === next) return
  url.hash = next
  window.history.replaceState(window.history.state, '', url)
}, { flush: 'post' })
// #endif

function selectCategory(selected: MallCategory | null, hint: string): void {
  category.value = selected
  placeholder.value = hint
}

function setKeyword(word: string): void {
  appliedKeyword.value = word
  input.value = word
}

function search(word: string): void {
  setKeyword(word.trim().slice(0, MALL_KEYWORD_MAX))
  if (appliedKeyword.value) recent.add(appliedKeyword.value)
  uni.hideKeyboard()
}

function goBack(): void {
  // A browser refresh can clear the in-memory city and page stack. Home restores the route city.
  if (routeCityCode.value && cityStore.currentCity?.code !== routeCityCode.value) {
    uni.reLaunch({ url: cityHomePath(routeCityCode.value) })
    return
  }
  if (getCurrentPages().length > 1) uni.navigateBack()
  else openHomeChannel('RECOMMEND')
}
</script>

<template>
  <view v-if="MALL_PREVIEW_ENABLED && ready" class="mall-catalog" data-testid="mall-catalog">
    <view class="mall-catalog__header" :style="mpHeadStyle">
      <button class="mall-catalog__back" aria-label="返回" data-testid="mall-catalog-back" @click="goBack">
        <LineIcon name="back" :size="22" />
      </button>
      <view class="mall-catalog__box">
        <LineIcon name="search" :size="17" color="#64748b" />
        <input
          v-model="input"
          class="mall-catalog__input"
          data-testid="mall-catalog-search"
          aria-label="搜索商品"
          confirm-type="search"
          :maxlength="MALL_KEYWORD_MAX"
          :placeholder="shelf === 'LOCAL' ? '搜索本地商品' : placeholder"
          @confirm="search($event.detail.value)"
        />
        <button class="mall-catalog__submit" data-testid="mall-catalog-submit" @click="search(input)">搜索</button>
      </view>
    </view>
    <view v-if="shelf === 'LOCAL'" class="mall-catalog__local-title" data-testid="mall-local-title">{{ localTitle }}</view>
    <MallChannel
      v-if="catalogCityCode"
      ref="channel"
      :active="active"
      :city-code="catalogCityCode"
      :shelf="shelf"
      :initial-category="category"
        :initial-action="initialAction"
      :search-keyword="appliedKeyword"
      @category-change="selectCategory"
      @keyword-change="setKeyword"
    />
    <view v-else class="mall-catalog__city">
      <text>请先选择城市，再查看该城市的在售商品</text>
      <button class="mall-catalog__submit" @click="openHomeChannel('RECOMMEND')">去首页选择城市</button>
    </view>
    <BackToTopButton :visible="scrollTop > 700" bottom-offset="calc(28px + env(safe-area-inset-bottom))" />
  </view>
</template>

<style scoped>
.mall-catalog {
  min-height: 100vh;
  padding-bottom: calc(16px + env(safe-area-inset-bottom));
  box-sizing: border-box;
  background: #fff;
}
.mall-catalog__header {
  box-sizing: border-box;
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  padding: calc(6px + var(--status-bar-height, 0px)) var(--app-page-horizontal-gutter, 14px) 7px 4px;
  background: #fff;
}
.mall-catalog__local-title {
  padding: 10px var(--app-page-horizontal-gutter, 14px) 4px;
  background: #fff;
  color: #17191d;
  font-size: 21px;
  font-weight: 700;
}
.mall-catalog__back, .mall-catalog__submit {
  margin: 0;
  border: 0;
  background: transparent;
}
.mall-catalog__back::after, .mall-catalog__submit::after { border: 0; }
.mall-catalog__back {
  width: 44px;
  height: 44px;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 0;
}
.mall-catalog__box {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 3px 3px 12px;
  background: #f5f6f8;
  border-radius: 22px;
}
.mall-catalog__input {
  flex: 1;
  min-width: 0;
  height: 30px;
  font-size: 14px;
}
.mall-catalog__submit {
  padding: 0 16px;
  color: white;
  background: #24272e;
  border-radius: 18px;
  line-height: 30px;
  font-size: 14px;
}
.mall-catalog__city {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 16px;
  padding: 52px 16px;
  color: #5b6b80;
}
</style>
