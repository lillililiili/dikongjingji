<script setup lang="ts">
import { ref, watch } from 'vue'

import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { inspectionAccountApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import { tradeApi } from '../../data/trade-api-client'

const props = withDefaults(defineProps<{ label?: string; accessToken?: string | null; refreshKey?: number; orderId?: string | null }>(), {
  label: '本单归属',
  accessToken: () => getBookingAuthContext().getAccessToken() || '',
})
const owner = ref('')
const failed = ref(false)
let version = 0

async function load(): Promise<void> {
  const request = ++version
  const token = props.accessToken
  owner.value = ''
  failed.value = false
  if (!token) return
  try {
    let name: string | null | undefined
    if (props.orderId) {
      const { payer } = await tradeApi.read(token, props.orderId)
      name = payer?.type === 'ENTERPRISE' ? payer.name : '个人'
    } else {
      const { identity } = await inspectionAccountApi.loadCurrent(token)
      name = identity?.type === 'ENTERPRISE' ? identity.enterpriseName : identity?.type === 'PERSONAL' ? '个人' : null
    }
    if (request !== version) return
    owner.value = name || ''
    failed.value = !name
  } catch {
    if (request === version) failed.value = true
  }
}

watch(() => [props.accessToken, props.orderId, props.refreshKey], load, { immediate: true })
</script>

<template>
  <view v-if="accessToken" class="order-owner" data-testid="order-owner">
    <text>{{ label }}</text>
    <button v-if="failed" class="order-owner__retry" @click="load">读取失败，重试</button>
    <text v-else class="order-owner__name">{{ owner || '正在读取…' }}</text>
  </view>
</template>

<style scoped>
.order-owner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; color: #536178; font-size: 14px; }
.order-owner__name { min-width: 0; flex: 1; text-align: right; overflow-wrap: anywhere; color: #202c42; font-weight: 500; }
.order-owner__retry { margin: 0; padding: 0; border: 0; background: transparent; color: #1d63ae; font-size: inherit; line-height: inherit; }
.order-owner__retry::after { border: 0; }
</style>
