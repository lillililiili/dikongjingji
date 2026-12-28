<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { openSupportChat } from '@/features/support/application/support-entry'
import { SUPPORT_PREVIEW_ENABLED } from '@/features/support/application/support-preview'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { mpHeaderBarStyle } from '@/shared/ui/mp-nav-metrics'

const mpHeadStyle = mpHeaderBarStyle()
import { describeLogistics } from '../../application/logistics-view'
import { formatTradeTime } from '../../application/order-view'
import { isUnauthorizedFailure, readTradeFailure } from '../../application/start-payment'
import { tradeApi } from '../../data/trade-api-client'
import type { OrderLogistics } from '../../domain/logistics'
import LogisticsTimeline from './LogisticsTimeline.vue'

const props = defineProps<{ orderId: string; accessToken: string | null; refreshKey: number }>()
const emit = defineEmits<{ back: []; login: [] }>()
const detail = ref<OrderLogistics | null>(null)
const loading = ref(false)
const error = ref('')
const missing = ref(false)
const copied = ref(false)
const view = computed(() => describeLogistics(detail.value?.summary))
let version = 0

async function refresh() {
  if (loading.value) return
  const token = props.accessToken
  if (!token) return emit('login')
  if (!props.orderId) {
    missing.value = true
    return
  }
  const request = ++version
  loading.value = true
  error.value = ''
  try {
    const response = await tradeApi.logistics(token, props.orderId)
    if (request !== version) return
    if (response.orderId !== props.orderId) throw new Error('Unexpected order')
    detail.value = response
  } catch (cause) {
    if (request !== version) return
    const failure = readTradeFailure(cause)
    if (isUnauthorizedFailure(failure)) {
      detail.value = null
      return emit('login')
    }
    if ([400, 403, 404].includes(failure?.status ?? 0)) {
      detail.value = null
      missing.value = true
    } else {
      error.value = detail.value ? '刷新失败，已保留上次记录' : '物流加载失败，请检查网络'
    }
  } finally {
    if (request === version) loading.value = false
  }
}

function copy() {
  if (!detail.value) return
  uni.setClipboardData({
    data: detail.value.trackingNo,
    showToast: false,
    success: () => { copied.value = true },
    fail: () => uni.showToast({ title: '复制失败，请长按运单号复制', icon: 'none' }),
  } as UniApp.SetClipboardDataOptions)
}

function contact() {
  const order = detail.value
  if (!order) return
  openSupportChat(
    { kind: 'MERCHANT', organizationId: order.merchantId },
    { type: 'MALL_ORDER', refId: order.orderId, title: '商品订单', subtitle: '订单 ' + order.orderNo },
  )
}

watch(() => [props.orderId, props.accessToken, props.refreshKey] as const, (current, previous) => {
  if (current[0] !== previous?.[0] || current[1] !== previous?.[1]) {
    version += 1
    detail.value = null
    loading.value = false
    missing.value = false
    copied.value = false
  }
  void refresh()
}, { immediate: true })
onBeforeUnmount(() => { version += 1 })
</script>

<template>
  <view class="logistics" data-testid="goods-logistics">
    <view class="head" :style="mpHeadStyle">
      <view class="nav">
        <button aria-label="返回" data-testid="logistics-back" @click="emit('back')">
          <LineIcon name="back" :size="22" color="#ffffff" :stroke-width="2" />
        </button>
        <text>物流详情</text>
      </view>
      <template v-if="detail">
        <text class="status">{{ view.title }}</text>
        <view class="waybill">
          <text selectable class="number">{{ detail.carrierName }}　{{ detail.trackingNo }}</text>
          <button data-testid="goods-order-copy-waybill" aria-label="复制运单号" @click="copy">{{ copied ? '已复制' : '复制' }}</button>
        </view>
      </template>
    </view>
    <view v-if="detail" class="card">
      <view class="section">
        <text>物流轨迹</text>
        <button data-testid="logistics-refresh" :disabled="loading" @click="refresh">
          <LineIcon d="M20 7a9 9 0 1 0 1 8M20 2v6h-6" :size="16" color="#536178" />
          {{ loading ? '刷新中' : error || detail.summary.sync === 'FAILED' ? '重试' : '刷新' }}
        </button>
      </view>
      <text v-if="error || view.notice || !detail.events.length" class="notice" :class="{ warn: error || view.alert }" role="status">
        {{ error || view.notice || view.text }}
      </text>
      <LogisticsTimeline :detail="detail" />
      <text v-if="detail.summary.syncedAt" class="sync">最近同步 {{ formatTradeTime(detail.summary.syncedAt) }}</text>
    </view>
    <view v-else class="card empty" role="status">
      <text>{{ missing ? '未找到这笔订单的运单信息' : error || '正在加载物流…' }}</text>
      <button v-if="missing" @click="emit('back')">返回</button>
      <button v-else-if="error" @click="refresh">重试</button>
    </view>
    <button v-if="detail && SUPPORT_PREVIEW_ENABLED" class="contact" data-testid="logistics-contact" @click="contact">
      <LineIcon name="chat" :size="20" color="#202c42" />
      {{ detail.summary.latest?.stage === 'SIGNED' ? '没收到？联系商家' : '联系商家' }}
    </button>
  </view>
</template>

<style scoped>
.logistics {
  color: #202c42; background: #f5f7fc; min-height: 100vh; box-sizing: border-box;
  padding-bottom: calc(24px + env(safe-area-inset-bottom));
}
button {
  display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 44px;
  margin: 0; padding: 0; border: 0; font-size: 14px; line-height: 20px; font-weight: 500;
  background: transparent; color: inherit; white-space: nowrap;
}
button::after { border: 0; }
.head {
  background: linear-gradient(180deg, #ff6a00, #ff8a3d); color: #fff;
  padding: calc(var(--status-bar-height) + 8px) 16px 42px;
}
.nav { position: relative; text-align: center; font-size: 18px; font-weight: 700; line-height: 44px; }
.nav button { position: absolute; left: -8px; width: 44px; }
.status { display: block; margin-top: 10px; font-size: 24px; font-weight: 700; line-height: 32px; }
.waybill { display: flex; align-items: center; gap: 12px; }
.number { font-size: 15px; min-width: 0; overflow-wrap: anywhere; word-break: break-all; }
.waybill button { flex: none; min-width: 44px; font-weight: 700; }
.card { background: #fff; border-radius: 14px; margin: -36px 10px 0; padding: 6px 16px 14px; }
.section { display: flex; align-items: center; justify-content: space-between; font-size: 17px; font-weight: 700; }
.section button { color: #536178; }
.notice { display: block; color: #536178; font-size: 14px; line-height: 21px; margin: 5px 0 12px; }
.warn { color: #ac4310; }
.sync { display: block; padding-top: 12px; text-align: center; color: #627188; font-size: 13px; border-top: 1px solid #edf0f5; }
.contact { width: fit-content; margin: 16px auto 0; padding: 0 16px; background: #fff; border: 1px solid #cad4e0; border-radius: 24px; }
.empty { padding: 32px 12px; font-size: 15px; text-align: center; }
.empty button { color: #ba470b; margin: 10px auto 0; }
</style>
