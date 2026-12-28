<script setup lang="ts">
import { computed } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'
import { describeLogistics } from '../../application/logistics-view'
import { formatTradeTime } from '../../application/order-view'
import type { TradeDelivery } from '../../domain/trade-order'

const props = defineProps<{ delivery: TradeDelivery }>()
const emit = defineEmits<{ open: [] }>()
const view = computed(() => describeLogistics(props.delivery.logistics))
const meta = computed(() => {
  const { logistics, shippedAt, carrierName, trackingNo } = props.delivery
  const time = logistics?.latest?.occurredAt ?? shippedAt
  return [
    time ? formatTradeTime(time) : '',
    carrierName,
    trackingNo && trackingNo.length > 4 ? '尾号 ' + trackingNo.slice(-4) : '',
  ].filter(Boolean).join(' · ')
})
</script>

<template>
  <button class="shipment" data-testid="goods-order-shipment" @click="emit('open')">
    <image class="truck" src="/static/images/trade/truck-green-thin.svg" mode="aspectFit" lazy-load />
    <view class="summary">
      <view class="row">
        <text :class="['status', { alert: view.alert }]">{{ view.title }}</text>
        <view class="link">
          <text>{{ view.action }}</text>
          <LineIcon name="chevronRight" :size="16" color="#ba470b" />
        </view>
      </view>
      <text class="event">{{ view.text }}</text>
      <text v-if="delivery.logistics?.latest && view.notice" class="alert">{{ view.notice }}</text>
      <text class="meta">{{ meta }}</text>
    </view>
  </button>
</template>

<style scoped>
.shipment {
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  text-align: left;
  white-space: normal;
  background: transparent;
  margin: 0;
  padding: 0;
  font-size: 13px;
  line-height: 20px;
  border: 0;
}
.shipment::after { border: 0; }
.shipment:active { opacity: .72; }
.truck { width: 24px; height: 24px; flex: none; }
.summary { display: flex; flex-direction: column; flex: 1; min-width: 0; gap: 4px; word-break: break-all; }
.row, .link { display: flex; align-items: center; }
.row { justify-content: space-between; gap: 6px; }
.status { color: #007a58; font-weight: 700; font-size: 16px; line-height: 23px; }
.link { flex: none; color: #ba470b; font-size: 14px; }
.event { color: #202c42; font-size: 15px; line-height: 22px; }
.meta { color: #5e6f88; }
.alert { color: #b34811; }
</style>
