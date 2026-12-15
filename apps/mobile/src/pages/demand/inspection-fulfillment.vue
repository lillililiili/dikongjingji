<script setup lang="ts">
import { methodLabel } from '../../../../../packages/service-methods/options'
import { ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import { formatDemandAmount } from '@/features/demand/application/demand-view'
import { buildDemandQuotesUrl } from '@/features/demand/navigation/demand-routes'
import { DEMAND_PREVIEW_ENABLED } from '@/features/demand/application/demand-preview'
import { buildMapPickUrl } from '@/features/place/navigation/place-routes'
import { createMapPickRequestId, useMapPickResultStore } from '@/features/place/state/map-pick-result'
import type { MapPoint } from '@/features/place/domain/map-place'
import { buildDemandInspectionBookingUrl, buildInspectionBookingSubmittedUrl, buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { getBookingAuthContext, sameBookingRequestOwner } from '@/features/inspection/application/service-flow/booking-auth-context'
import { createBookingUuid } from '@/features/inspection/application/service-flow/booking-crypto'
import { ApiRequestError, inspectionBookingApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import type { InspectionDemandBooking } from '@/features/inspection/data/service-flow/inspection-booking-api'
import AccountAgreementConfirmation from '@/features/settings/presentation/AccountAgreementConfirmation.vue'
import { openSupportChat } from '@/features/support/application/support-entry'
import { SUPPORT_PREVIEW_ENABLED } from '@/features/support/application/support-preview'

const demandId = ref('')
const context = ref<InspectionDemandBooking | null>(null)
const address = ref('')
const point = ref<MapPoint | null>(null)
const contactName = ref('')
const mobile = ref('')
const error = ref('')
const loading = ref(false)
const sending = ref(false)
const consentToken = ref('')
const picks = useMapPickResultStore()
let requestId = ''
let key = ''

function login() {
  uni.redirectTo({ url: buildInspectionLoginUrl(buildDemandInspectionBookingUrl(demandId.value)) })
}

async function load() {
  if (!DEMAND_PREVIEW_ENABLED || !demandId.value) { error.value = '请从已选定的巡检需求进入'; return }
  loading.value = true
  error.value = ''
  try {
    const value = await inspectionBookingApi.loadDemandFulfillment(demandId.value)
    if (value.reservationId) { uni.redirectTo({ url: buildInspectionBookingSubmittedUrl(value.reservationId) }); return }
    context.value = value
    address.value = value.address ?? ''
    point.value = value.longitude != null && value.latitude != null ? { longitude: value.longitude, latitude: value.latitude } : null
  } catch (failure) {
    if (failure instanceof ApiRequestError && failure.status === 401) login()
    else error.value = failure instanceof Error ? failure.message : '履约单加载失败，请重试'
  } finally { loading.value = false }
}
onLoad(query => { demandId.value = String(query?.demandId ?? ''); void load() })

function pickLocation() {
  if (!context.value) return
  requestId = createMapPickRequestId()
  uni.navigateTo({ url: buildMapPickUrl({ purpose: 'INSPECTION', requestId, cityCode: context.value.cityCode, cityName: context.value.cityName }) })
}
onShow(() => {
  if (!requestId) return
  const result = picks.take(requestId)
  if (!result?.point) return
  requestId = ''
  point.value = result.point
  address.value = result.address || result.name
  error.value = ''
})
function back() {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else if (demandId.value) uni.redirectTo({ url: buildDemandQuotesUrl(demandId.value) })
  else uni.navigateBack()
}
function contactProvider() {
  const value = context.value
  if (value) openSupportChat({ kind: 'PROVIDER', organizationId: value.providerId }, {
    type: 'DEMAND', refId: value.demandId, title: value.title, subtitle: value.summary,
  })
}

async function submit() {
  if (!context.value || sending.value) return
  if (!point.value || !address.value.trim()) { error.value = '请在地图上确认实际作业位置'; return }
  if (!contactName.value.trim()) { error.value = '请填写现场联系人'; return }
  if (!/^1[3-9][0-9]{9}$/.test(mobile.value.trim())) { error.value = '请填写正确的手机号码'; return }
  error.value = ''
  sending.value = true
  try {
    key ||= createBookingUuid()
    const result = await inspectionBookingApi.submitDemandSite(demandId.value, {
      location: { address: address.value.trim(), ...point.value },
      contact: { name: contactName.value.trim(), mobile: mobile.value.trim() },
    }, key)
    uni.redirectTo({ url: buildInspectionBookingSubmittedUrl(result.id) })
  } catch (failure) {
    if (failure instanceof ApiRequestError && failure.status === 401) login()
    else if (failure instanceof ApiRequestError && failure.code === 'ACCOUNT_AGREEMENTS_REQUIRED') {
      consentToken.value = getBookingAuthContext().getAccessToken() ?? ''
      if (!consentToken.value) login()
    } else if (failure instanceof ApiRequestError && failure.code === 'DEMAND_BOOKING_CONFLICT') await load()
    else error.value = failure instanceof Error ? failure.message : '现场信息提交失败，请重试'
  } finally { sending.value = false }
}
function afterConsent() {
  const owner = consentToken.value
  consentToken.value = ''
  if (sameBookingRequestOwner(owner, getBookingAuthContext().getAccessToken())) void submit()
  else login()
}
</script>

<template>
  <view class="fulfillment">
    <AppPageHeader title="需求履约" test-id="demand-fulfillment" @back="back">
      <template #actions><button v-if="context && SUPPORT_PREVIEW_ENABLED" class="link" @click="contactProvider">联系服务商</button></template>
    </AppPageHeader>
    <AccountAgreementConfirmation v-if="consentToken" :token="consentToken" @accepted="afterConsent" @cancel="consentToken = ''" @expired="login" />
    <view v-else-if="loading" class="section">正在读取中选方案…</view>
    <view v-else-if="!context" class="section"><text>{{ error }}</text><button class="link" @click="load">重新加载</button></view>
    <template v-else>
      <view class="section" data-testid="fulfillment-chosen-quote">
        <text class="heading">中选方案 · v{{ context.quoteVersion }}</text>
        <text>{{ context.providerName }}</text>
        <view class="row"><text>中选总价</text><text class="amount">{{ formatDemandAmount(context.amountMinor) }}</text></view>
        <view class="row"><text>服务方式</text><text>{{ methodLabel(context.serviceMethod) }}</text></view>
        <view v-if="context.summary" class="row"><text>方案说明</text><text>{{ context.summary }}</text></view>
        <view class="row"><text>进场承诺</text><text>{{ context.scheduleText }}</text></view>
        <view v-if="context.firstVisitDate" class="row"><text>报价首次进场日</text><text>{{ context.firstVisitDate }}</text></view>
        <view class="row"><text>工期</text><text>{{ context.durationDays }} 天</text></view>
        <view class="row"><text>交付物</text><text>{{ context.deliverablesText }}</text></view>
      </view>
      <view class="section">
        <text class="heading">我的巡检需求</text>
        <view class="row"><text>需求地址</text><text>{{ context.address }}</text></view>
        <view class="row"><text>作业范围</text><text>{{ context.scope }}</text></view>
        <view v-if="context.dueDate" class="row"><text>期望完成</text><text>{{ context.dueDate }}</text></view>
        <view v-if="context.note" class="row"><text>补充说明</text><text>{{ context.note }}</text></view>
      </view>
      <view class="section">
        <text class="heading">现场信息</text>
        <button class="location" data-testid="fulfillment-location" @click="pickLocation">{{ point ? address : '在地图上确认作业点' }} ›</button>
        <label class="row"><text>现场联系人</text><input v-model="contactName" maxlength="40" placeholder="填写姓名" data-testid="fulfillment-contact" /></label>
        <label class="row"><text>手机号</text><input v-model="mobile" type="number" maxlength="11" placeholder="填写手机号" data-testid="fulfillment-mobile" /></label>
      </view>
      <view class="actions">
        <text v-if="error" class="error" role="alert">{{ error }}</text>
        <text class="hint">提交后，服务商会发来进场安排供你确认。</text>
        <button class="submit" :disabled="sending" :loading="sending" data-testid="fulfillment-submit" @click="submit">提交现场信息</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.fulfillment{min-height:100vh;background:#f5f7fc;color:#202c42;padding-bottom:calc(24px + env(safe-area-inset-bottom))}
.section,.actions{margin:12px 16px;padding:15px;background:#fff;border-radius:14px;box-shadow:var(--app-card-shadow)}
.section{display:flex;flex-direction:column;gap:10px;font-size:14px}
.heading{font-size:16px;font-weight:700}
.row{display:flex;align-items:baseline;justify-content:space-between;gap:12px;line-height:1.6}
.row>text:first-child,.hint{color:#626f82}
.row>text:first-child{flex-shrink:0}
.row>text:last-child,.row input{text-align:right;overflow-wrap:anywhere}
.row input{flex:1;min-width:0;font-size:14px}
.amount{color:#db5200;font-size:19px;font-weight:700}
.link,.location{margin:0;background:transparent;color:#27578a;font-size:14px}
.location{text-align:left;background:#f4f7fa;line-height:1.6;padding:12px}
.actions{display:flex;flex-direction:column;gap:9px}
.hint,.error{font-size:13px}
.error{color:#b52e20}
.submit{width:100%;background:#ff6a00;color:#fff;border-radius:24px;font-size:16px}
button::after{border:0}
</style>
