<script setup lang="ts">
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { resolveMpPageShare, resolveMpTimelineShare } from '@/shared/platform/share'
import { ref } from 'vue'

import { openContentOrAuthorPage } from '@/app-shell/navigation/content-stack-navigation'
import { openHomeChannel } from '@/app-shell/navigation/home-entry'
import { CONTENT_ARTICLE_PATH, CONTENT_VIDEO_PATH } from '@/features/content/navigation/content-routes'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { parseMallMerchantTarget } from '@/features/mall/navigation/mall-routes'
import MallMerchantPage from '@/features/mall/presentation/merchant/MallMerchantPage.vue'

// 商家主页（S5-2，画板 Merchant）。只收商家 ID 和城市；公开构建不出现（商城还没公开）。
const merchantId = ref('')
const cityCode = ref('')
const reachBottomKey = ref(0)
const loaded = ref(false)

function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  openHomeChannel('MALL')
}

function open(url: string): void {
  openContentOrAuthorPage(url, { returnTargets: [CONTENT_ARTICLE_PATH, CONTENT_VIDEO_PATH] })
}

onLoad((query) => {
  const target = parseMallMerchantTarget(query)
  merchantId.value = target?.merchantId ?? ''
  cityCode.value = target?.cityCode ?? ''
  loaded.value = true
})

onReachBottom(() => {
  reachBottomKey.value += 1
})

// #ifdef MP-WEIXIN
onShareAppMessage(() => {
  const qs = [
    merchantId.value ? `merchantId=${encodeURIComponent(merchantId.value)}` : '',
    cityCode.value ? `cityCode=${encodeURIComponent(cityCode.value)}` : '',
  ].filter(Boolean).join('&')
  return resolveMpPageShare('/pages/mall/merchant', {
    title: '汇智地空 · 商家主页',
    path: qs ? `/pages/mall/merchant?${qs}` : '/pages/home/index',
  })
})
onShareTimeline(() => {
  const qs = [
    merchantId.value ? `merchantId=${encodeURIComponent(merchantId.value)}` : '',
    cityCode.value ? `cityCode=${encodeURIComponent(cityCode.value)}` : '',
  ].filter(Boolean).join('&')
  return resolveMpTimelineShare('/pages/mall/merchant', {
    title: '汇智地空 · 商家主页',
    query: qs || undefined,
  })
})
// #endif
</script>

<template>
  <MallMerchantPage
    v-if="MALL_PREVIEW_ENABLED && loaded"
    :merchant-id="merchantId"
    :city-code="cityCode"
    :reach-bottom-key="reachBottomKey"
    @back="goBack"
    @open="open"
  />
  <view v-else-if="!MALL_PREVIEW_ENABLED" class="merchant-unavailable" data-testid="mall-merchant-unavailable">
    <text>商家主页尚未开通</text>
  </view>
</template>

<style scoped>
.merchant-unavailable {
  display: flex;
  min-height: 100vh;
  align-items: center;
  justify-content: center;
  color: #8a929b;
  background: #f7f8fa;
  font-size: 14px;
}
</style>
