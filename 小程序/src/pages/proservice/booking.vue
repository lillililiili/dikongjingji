<script setup lang="ts">
import { onLoad } from '@dcloudio/uni-app'
import { computed, ref } from 'vue'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { createBookingUuid } from '@/features/inspection/application/service-flow/booking-crypto'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { PROSERVICE_PREVIEW_ENABLED } from '@/features/proservice/application/proservice-preview'
import { proServiceApi } from '@/features/proservice/data/proservice-api-client'
import type { ProServiceDetail } from '@/features/proservice/domain/proservice'
import { buildProServiceBookingUrl, parseProServiceDetailTarget } from '@/features/proservice/navigation/proservice-routes'
import { serviceOrderApi } from '@/features/serviceorder/data/service-order-api-client'
import { buildServiceOrderDetailUrl } from '@/features/serviceorder/navigation/service-order-routes'
import { ApiRequestError } from '@/shared/http/public-api-request'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'

const target = ref<{ serviceId: string; cityCode: string } | null>(null)
const detail = ref<ProServiceDetail | null>(null)
const address = ref('')
const scope = ref('')
const date = ref('')
const time = ref('')
const error = ref('')
const saving = ref(false)
const loading = ref(false)
const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10)
const tomorrow = new Date(Date.now() + 32 * 3_600_000).toISOString().slice(0, 10)
const ready = computed(() => detail.value?.primaryAction === 'RESERVE')
let previousPayload = ''
let key = ''

function back(): void { uni.navigateBack() }

function login(): void {
  if (!target.value) return
  uni.redirectTo({ url: buildInspectionLoginUrl(buildProServiceBookingUrl(target.value.serviceId, target.value.cityCode)) })
}

async function load(): Promise<void> {
  error.value = ''
  if (!target.value?.serviceId || !target.value.cityCode || !PROSERVICE_PREVIEW_ENABLED) { error.value = '这项服务暂不可预约'; return }
  if (!getBookingAuthContext().getAccessToken()) { login(); return }
  loading.value = true
  try {
    detail.value = await proServiceApi.loadService(target.value.serviceId, target.value.cityCode)
    if (!ready.value) error.value = '服务商已调整办理方式，请返回服务详情'
  } catch (err) {
    error.value = err instanceof Error ? err.message : '服务加载失败'
  } finally { loading.value = false }
}

async function submit(): Promise<void> {
  if (saving.value || !ready.value || !target.value) return
  const token = getBookingAuthContext().getAccessToken()
  if (!token) { login(); return }
  const requestedVisitAt = date.value + 'T' + time.value + ':00+08:00'
  if (!address.value.trim() || !scope.value.trim()) { error.value = '请填写服务地点和服务要求'; return }
  if (!Number.isFinite(Date.parse(requestedVisitAt)) || Date.parse(requestedVisitAt) <= Date.now()) {
    error.value = '请选择未来的服务日期和时间'; return
  }
  const request = { ...target.value, address: address.value.trim(), scope: scope.value.trim(), requestedVisitAt }
  const payload = JSON.stringify(request)
  if (payload !== previousPayload) { key = createBookingUuid(); previousPayload = payload }
  saving.value = true
  error.value = ''
  try {
    const order = await serviceOrderApi.book(token, key, request)
    uni.redirectTo({ url: buildServiceOrderDetailUrl(order.orderId) })
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) { login(); return }
    error.value = err instanceof Error ? err.message : '提交失败，请重试'
  } finally { saving.value = false }
}

onLoad((query) => {
  target.value = parseProServiceDetailTarget(query as Record<string, unknown> | undefined)
  void load()
})
</script>

<template>
  <view class="booking">
    <AppPageHeader title="预约服务" test-id="service-booking" @back="back" />
    <view v-if="loading" class="card">正在加载服务…</view>
    <view v-if="ready && detail" class="card">
      <text class="title">{{ detail.title }}</text>
      <text>{{ detail.provider?.name }}</text>
      <text class="hint">提交后由这家服务商回复时间和费用，你确认后再付款。</text>
    </view>
    <view v-if="ready" class="card">
      <label>服务地点<input data-testid="service-booking-address" v-model="address" maxlength="80" placeholder="填写详细地址" /></label>
      <label>服务要求<textarea data-testid="service-booking-scope" v-model="scope" maxlength="60" placeholder="说明本次需要的服务" /></label>
      <picker mode="date" :start="today" :value="date || tomorrow" @change="date = String($event.detail.value)">
        <view class="choice">期望日期 <text>{{ date || '选择日期' }}</text></view>
      </picker>
      <picker mode="time" :value="time || '09:00'" @change="time = String($event.detail.value)">
        <view class="choice">期望时间（北京时间） <text>{{ time || '选择时间' }}</text></view>
      </picker>
    </view>
    <view v-if="error" class="error">{{ error }}</view>
    <button v-if="ready" class="submit" :disabled="saving" @tap="submit">{{ saving ? '正在提交…' : '提交预约' }}</button>
    <button v-else-if="error && target && !detail" @tap="load">重新加载</button>
  </view>
</template>

<style scoped>
.booking { min-height: 100vh; background: #f5f7fb; color: #182b47; padding-bottom: 32px; }
.card { margin: 12px 16px; padding: 16px; border-radius: 14px; background: white; display: flex; flex-direction: column; gap: 14px; font-size: 14px; }
.title { font-weight: 700; font-size: 19px; }
.hint { color: #5a6880; line-height: 1.5; }
input, textarea { box-sizing: border-box; margin-top: 8px; background: #f4f6fa; padding: 10px; width: 100%; border-radius: 8px; }
input { height: 42px; } textarea { height: 74px; }
.choice { display: flex; justify-content: space-between; padding: 10px 0; }
.error { margin: 12px 16px; color: #a73d17; }
.submit { background: #ea6100; color: white; border-radius: 24px; margin: 18px 16px; }
</style>
