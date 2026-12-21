<script setup lang="ts">
import { onLoad, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { TRADE_PREVIEW_ENABLED } from '@/features/trade/application/trade-preview'
import { goBackOr } from '@/features/trade/navigation/trade-navigation'
import { buildGoodsLogisticsUrl, buildGoodsOrderUrl, buildGoodsOrdersUrl } from '@/features/trade/navigation/trade-routes'
import OrderLogisticsPage from '@/features/trade/presentation/order/OrderLogisticsPage.vue'
import TradeUnavailable from '@/features/trade/presentation/shared/TradeUnavailable.vue'

const orderId = ref('')
const accessToken = ref<string | null>(null)
const refreshKey = ref(0)

onLoad(query => {
  orderId.value = typeof query?.orderId === 'string' ? query.orderId : ''
})

onShow(() => {
  accessToken.value = getBookingAuthContext().getAccessToken()
  refreshKey.value += 1
})

function login() {
  uni.redirectTo({ url: buildInspectionLoginUrl(buildGoodsLogisticsUrl(orderId.value)) })
}

function back() {
  goBackOr(() => uni.redirectTo({ url: orderId.value ? buildGoodsOrderUrl(orderId.value) : buildGoodsOrdersUrl() }))
}
</script>

<template>
  <OrderLogisticsPage
    v-if="TRADE_PREVIEW_ENABLED && refreshKey"
    :order-id="orderId" :access-token="accessToken" :refresh-key="refreshKey"
    @back="back" @login="login"
  />
  <TradeUnavailable v-else-if="!TRADE_PREVIEW_ENABLED" />
</template>
