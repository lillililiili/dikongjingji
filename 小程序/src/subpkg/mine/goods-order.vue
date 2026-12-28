<script setup lang="ts">
import { onLoad, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { destinationUrl } from '@/app-shell/navigation/trade-destination'
import type { TradeOrderDestination } from '@/features/trade/application/order-source'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { TRADE_PREVIEW_ENABLED } from '@/features/trade/application/trade-preview'
import { goBackOr } from '@/features/trade/navigation/trade-navigation'
import { buildAftersaleApplyUrl, buildAftersaleDetailUrl } from '@/features/trade/navigation/aftersale-routes'
import { buildCashierUrl, buildGoodsLogisticsUrl, buildGoodsOrderUrl, buildGoodsOrdersUrl } from '@/features/trade/navigation/trade-routes'
import TradeOrderDetailPage from '@/features/trade/presentation/order/TradeOrderDetailPage.vue'
import TradeUnavailable from '@/features/trade/presentation/shared/TradeUnavailable.vue'

const orderId = ref('')
const accessToken = ref<string | null>(null)
const refreshKey = ref(0)
const shown = ref(false)

function decode(value: unknown): string {
  if (typeof value !== 'string') return ''
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function goBack(): void {
  goBackOr(() => uni.redirectTo({ url: buildGoodsOrdersUrl() }))
}

function openLogin(): void {
  uni.redirectTo({ url: buildInspectionLoginUrl(buildGoodsOrderUrl(orderId.value)) })
}

// A paid sign-up has no goods page; its ticket takes this page's place.
function openElsewhere(destination: TradeOrderDestination): void {
  uni.redirectTo({ url: destinationUrl(destination) })
}

function pay(): void {
  uni.navigateTo({ url: buildCashierUrl(orderId.value) })
}

function openLogistics(): void {
  uni.navigateTo({ url: buildGoodsLogisticsUrl(orderId.value) })
}

function applyAftersale(): void {
  uni.navigateTo({ url: buildAftersaleApplyUrl(orderId.value) })
}

function openAftersale(aftersaleId: string): void {
  uni.navigateTo({ url: buildAftersaleDetailUrl(aftersaleId) })
}

onLoad((query) => {
  orderId.value = decode(query?.orderId)
})

onShow(() => {
  accessToken.value = getBookingAuthContext().getAccessToken()
  refreshKey.value += 1
  shown.value = true
})
</script>

<template>
  <TradeOrderDetailPage
    v-if="TRADE_PREVIEW_ENABLED && shown"
    :order-id="orderId"
    :access-token="accessToken"
    :refresh-key="refreshKey"
    @back="goBack"
    @login="openLogin"
    @pay="pay"
    @logistics="openLogistics"
    @elsewhere="openElsewhere"
    @apply-aftersale="applyAftersale"
    @open-aftersale="openAftersale"
  />
  <TradeUnavailable v-else-if="!TRADE_PREVIEW_ENABLED" />
</template>
