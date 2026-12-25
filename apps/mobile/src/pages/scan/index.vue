<script setup lang="ts">
import { onReady } from '@dcloudio/uni-app'
import { computed, nextTick, ref } from 'vue'

import { HOME_ROOT_PATH } from '@/app-shell/navigation/root-tabs'
import { readPermissionStates } from '@/features/account/application/app-permissions'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { buildMallProductUrl } from '@/features/mall/navigation/mall-routes'
import { PLACE_PREVIEW_ENABLED } from '@/features/place/application/place-preview'
import { platformOrigins } from '@/features/scan/application/scan-target'
import PhotoSearchPage from '@/features/scan/presentation/PhotoSearchPage.vue'
import ScanPage from '@/features/scan/presentation/ScanPage.vue'
import { SEARCH_PRE_PATH } from '@/features/search/navigation/search-routes'
import { currentOrDefaultCity } from '@/shared/city/application/current-or-default-city'
import { useCurrentCityStore } from '@/shared/city/state/current-city'

// The system scanner is the App's (uni.scanCode); a browser types the code instead.
function hasSystemScanner(): boolean {
  try {
    return (uni.getAppBaseInfo() as { uniPlatform?: unknown } | undefined)?.uniPlatform === 'app'
  } catch {
    return false
  }
}

const canScan = hasSystemScanner()
const origins = platformOrigins()
const cityStore = useCurrentCityStore()
const city = computed(() => currentOrDefaultCity(cityStore.currentCity))
const photos = ref(MALL_PREVIEW_ENABLED)
const camera = ref<{ takePhoto(): void } | null>(null)
const scanner = ref<{ scan(): void } | null>(null)

function goHome(): void {
  uni.switchTab({ url: HOME_ROOT_PATH })
}

function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  goHome()
}

// A platform page replaces the scan page, so 返回 there goes back where the scan started.
function open(url: string): void {
  uni.redirectTo({ url })
}

function openSearch(): void {
  uni.redirectTo({ url: SEARCH_PRE_PATH })
}

// 商品详情返回时仍能继续比较，照片路径不放进路由或本地存储。
function openProduct(productId: string): void {
  if (city.value) uni.navigateTo({ url: buildMallProductUrl(productId, city.value.code) })
}

function startCamera(): void {
  if (!canScan || readPermissionStates().camera !== 'on') return
  if (photos.value) {
    if (city.value) camera.value?.takePhoto()
  } else scanner.value?.scan()
}

function showScanner(): void {
  photos.value = false
  void nextTick(startCamera)
}

// 只在首次进入时自动调起。相机取消、从相册或商品详情返回均不再次弹出。
onReady(() => {
  if (PLACE_PREVIEW_ENABLED) startCamera()
})
</script>

<template>
  <PhotoSearchPage
    v-if="PLACE_PREVIEW_ENABLED && photos"
    ref="camera"
    :city="city"
    @back="goBack"
    @scan="showScanner"
    @product="openProduct"
  />
  <ScanPage
    v-else-if="PLACE_PREVIEW_ENABLED"
    ref="scanner"
    :can-scan="canScan"
    :origins="origins"
    @back="goBack"
    @photos="photos = true"
    @open="open"
    @search="openSearch"
  />
  <view v-else class="scan-unavailable" data-testid="scan-unavailable">
    <text>扫一扫尚未开通</text>
  </view>
</template>

<style scoped>
.scan-unavailable {
  display: flex;
  min-height: 100vh;
  align-items: center;
  justify-content: center;
  color: #738096;
  background: #f5f7fc;
  font-size: 14px;
}
</style>
