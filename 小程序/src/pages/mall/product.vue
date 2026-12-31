<script setup lang="ts">
import { onLoad, onPageScroll, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { buildMpShareAppMessage, buildMpShareTimeline, resolveMpPageShare, resolveMpTimelineShare } from '@/shared/platform/share'
import { ref } from 'vue'

import { useRootTabBadgeStore } from '@/app-shell/state/root-tab-badges'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { cartApi } from '@/features/mall/data/cart-api-client'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import MallUnavailable from '@/features/mall/presentation/shared/MallUnavailable.vue'
import {
  buildBuyNowCheckoutUrl,
  buildMallInquiryUrl,
  buildMallProductUrl,
} from '@/features/mall/navigation/mall-routes'
import type { DeliveryMode } from '@/features/mall/domain/cart'
import type { MallBuyDelivery } from '@/features/mall/presentation/product/buy-delivery'
import MallProductPage from '@/features/mall/presentation/product/MallProductPage.vue'
import { buildRentalInquiryUrl } from '@/features/rental/navigation/rental-routes'
import { ApiRequestError } from '@/shared/http/public-api-request'

const badgeStore = useRootTabBadgeStore()
const busy = ref(false)
const stockRefresh = ref(0)
// The product page's top bar fades to white as the page scrolls.
const scrollTop = ref(0)
onPageScroll(({ scrollTop: top }) => { scrollTop.value = top })
const routeProductId = ref('')
const routeCityCode = ref('')

// Signing in comes back to this product; the sheet has to be opened again.
function openLogin(): void {
  uni.navigateTo({ url: buildInspectionLoginUrl(buildMallProductUrl(routeProductId.value, routeCityCode.value)) })
}

async function addToCart(offerId: string, quantity: number): Promise<void> {
  const token = getBookingAuthContext().getAccessToken()
  if (!token) {
    openLogin()
    return
  }
  if (busy.value) return
  busy.value = true
  try {
    const added = await cartApi.add(token, { offerId, quantity, cityCode: routeCityCode.value })
    badgeStore.setCartCount(added.cartCount)
    uni.showToast({ title: '已加入购物车', icon: 'success' })
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 401 || error.code === 'COMMON_UNAUTHORIZED')) {
      openLogin()
      return
    }
    // cart 1.2.0: the merchant has none of this spec left, or fewer than asked for.
    const outOfStock = error instanceof ApiRequestError && error.code === 'MALL_CART_OUT_OF_STOCK'
    if (outOfStock) stockRefresh.value++
    uni.showToast({
      title: outOfStock
        ? '这个规格暂时缺货或现货不足，请减少数量或换个规格'
        : error instanceof ApiRequestError ? error.message : '没有加入成功，请重试',
      icon: 'none',
    })
  } finally {
    busy.value = false
  }
}

function buyNow(offerId: string, quantity: number, delivery: DeliveryMode | null): void {
  if (!getBookingAuthContext().getAccessToken()) {
    openLogin()
    return
  }
  uni.navigateTo({
    url: buildBuyNowCheckoutUrl(offerId, quantity, routeCityCode.value, delivery, routeProductId.value),
  })
}

// 规格与数量 shows the delivery options and fee of the confirm page's preview of this offer; a guest
// gets null, and the confirm page will ask for login and load a fresh preview.
async function loadDelivery(offerId: string, quantity: number, mode: DeliveryMode | null): Promise<MallBuyDelivery | null> {
  const token = getBookingAuthContext().getAccessToken()
  if (!token) return null
  const preview = await cartApi.preview(token, {
    cityCode: routeCityCode.value,
    source: { kind: 'OFFER', offerId, quantity },
    deliveryMode: mode,
    addressId: null,
  })
  return { options: preview.deliveryOptions, mode: preview.deliveryMode, ...preview.amounts }
}

// The form asks for a login itself and comes back to itself.
function rent(rentProductId: string, offerId: string): void {
  uni.navigateTo({ url: buildRentalInquiryUrl({ offerId, productId: rentProductId, cityCode: routeCityCode.value }) })
}

// The inquiry form of an inquiry product (F4) also asks for a login itself.
function inquire(inquiryProductId: string): void {
  uni.navigateTo({ url: buildMallInquiryUrl({ productId: inquiryProductId, cityCode: routeCityCode.value }) })
}

onLoad((query) => {
  routeProductId.value = typeof query?.productId === 'string' ? query.productId : ''
  routeCityCode.value = typeof query?.cityCode === 'string' ? query.cityCode : ''
})

// #ifdef MP-WEIXIN
onShareAppMessage(() => resolveMpPageShare('/pages/mall/product', {
  title: '汇智地空 · 精选商品详情',
  path: routeProductId.value ? buildMallProductUrl(routeProductId.value, routeCityCode.value) : '/pages/home/index',
}))
onShareTimeline(() => resolveMpTimelineShare('/pages/mall/product', {
  title: '汇智地空 · 精选商品详情',
  query: routeProductId.value
    ? `productId=${encodeURIComponent(routeProductId.value)}${routeCityCode.value ? `&cityCode=${encodeURIComponent(routeCityCode.value)}` : ''}`
    : undefined,
}))
// #endif
</script>

<template>
  <MallProductPage
    v-if="MALL_PREVIEW_ENABLED"
    :product-id="routeProductId"
    :city-code="routeCityCode"
    :busy="busy"
    :stock-refresh="stockRefresh"
    :scroll-top="scrollTop"
    :load-delivery="loadDelivery"
    @add-to-cart="addToCart"
    @buy-now="buyNow"
    @rent="rent"
    @inquire="inquire"
  />
  <MallUnavailable v-else test-id="mall-product-unavailable" message="商品详情尚未开通" />
</template>
