<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { maskPhone } from '@/features/account/application/address-form'
import { ApiRequestError } from '@/shared/http/public-api-request'
import { beijingToday, formatRentalInstant, formatRentalPlace } from '../../application/rental-format'
import { rentalApi } from '../../data/rental-api-client'
import type { RentalOrder, RentalReturnPlan } from '../../domain/rental'

const props = defineProps<{ order: RentalOrder; plan: RentalReturnPlan; token: string }>()
const emit = defineEmits<{ changed: [RentalOrder]; reload: []; login: []; contact: [] }>()
const booking = computed(() => props.plan.appointment)
const missed = computed(() => !!booking.value && Date.parse(booking.value.pickupAt) <= Date.now())
const place = computed(() => props.order.contract.place)
const editing = ref(false)
const saving = ref(false)
const date = ref('')
const time = ref('')
const earliest = ref('')
const problem = ref('')
const overdue = computed(() => props.plan.phase === 'OVERDUE')
const latest = computed(() => overdue.value ? undefined : props.order.contract.endDate)

watch(() => [booking.value?.appointmentId, booking.value?.confirmedAt, props.plan.bookable] as const, (next, old) => {
  if (next.some((part, i) => part !== old[i])) editing.value = false
})

function start(): void {
  earliest.value = beijingToday(new Date())
  date.value = latest.value || earliest.value
  time.value = ''
  problem.value = ''
  editing.value = true
}

function pickDay(event: { detail: { value: string } }): void {
  date.value = event.detail.value
  problem.value = ''
}

function pickTime(event: { detail: { value: string } }): void {
  time.value = event.detail.value
  problem.value = ''
}

async function submit(): Promise<void> {
  if (saving.value || !props.plan.bookable) return
  if (!date.value || !time.value) { problem.value = '请选择上门日期和时间'; return }
  const instant = date.value + 'T' + time.value + ':00+08:00'
  if (!(Date.parse(instant) > Date.now())) { problem.value = '请选择晚于当前时间的取回时间'; return }
  if (latest.value && date.value > latest.value) { problem.value = '请选择约定归还日或更早的日期'; return }
  saving.value = true
  problem.value = ''
  try {
    const next = await rentalApi.bookPickup(props.token, props.order.rentalOrderId, instant, booking.value?.appointmentId)
    editing.value = false
    emit('changed', next)
    uni.showToast({ title: '已提交，等待商家确认', icon: 'none' })
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) return emit('login')
    if (error instanceof ApiRequestError && (error.status === 409 || error.status === 412)) {
      editing.value = false
      uni.showToast({ title: '归还安排有变化，请重新核对', icon: 'none' })
      emit('reload')
    } else {
      problem.value = error instanceof ApiRequestError && error.status === 400
        ? '请重新核对预约时间与归还日' : '预约未成功，请稍后重试'
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <view class="returns" data-testid="rental-return-plan">
    <view class="row">
      <text class="title">{{ order.contract.returnMode === 'COLLECT' ? '商家上门取回' : '送回门店' }}</text>
      <text class="due">应还 {{ order.contract.endDate }}</text>
    </view>
    <template v-if="order.contract.returnMode === 'COLLECT'">
      <view v-if="booking" class="schedule" data-testid="rental-pickup-status">
        <text class="strong">{{ missed ? '已过预约时间' : booking.confirmedAt ? '已确认上门' : '待商家确认' }} · {{ formatRentalInstant(booking.pickupAt) }}</text>
        <text v-if="overdue && booking.requestedOnTime">你已按时预约，首次提交于 {{ formatRentalInstant(booking.firstRequestedAt) }}，请与商家核实取回进度。</text>
        <text v-else-if="missed">请联系商家核实取回进度，尚未取回可重新预约。</text>
        <text v-else-if="booking.confirmedAt">如需改约，请先联系商家。</text>
        <text v-else>商家确认后，你会收到消息。</text>
      </view>
      <text class="address">取回地址 · {{ formatRentalPlace(place) }}</text>
      <template v-if="editing">
        <text>{{ place.recipientName }}　{{ maskPhone(place.phone) }}</text>
        <text class="hint">请核对取回地址，地址有变请先联系商家。以下均为北京时间。</text>
        <view class="times">
          <picker mode="date" :value="date" :start="earliest" :end="latest" @change="pickDay">
            <view class="picker" data-testid="pickup-date">{{ date }} ﹀</view>
          </picker>
          <picker mode="time" :value="time || '15:00'" @change="pickTime">
            <view class="picker" data-testid="pickup-time">{{ time || '选择时间' }} ﹀</view>
          </picker>
        </view>
        <text v-if="problem" class="error" role="alert">{{ problem }}</text>
        <view class="actions">
          <button class="cancel" :disabled="saving" @click="editing = false">取消</button>
          <button class="primary" data-testid="pickup-submit" :loading="saving" :disabled="saving" @click="submit">确认地址并提交预约</button>
        </view>
      </template>
      <button v-else-if="plan.bookable" class="primary" data-testid="pickup-open" @click="start">
        {{ missed ? '重新预约归还' : booking ? '修改预约时间' : '预约归还' }}
      </button>
    </template>
    <template v-else>
      <text class="address">{{ plan.pickupPoint || '门店地址待确认，请先联系商家' }}</text>
      <text class="hint">送回前请与商家确认营业时间，带齐设备和配件。</text>
      <button class="primary" data-testid="rental-store-chat" @click="emit('contact')">联系门店</button>
    </template>
  </view>
</template>

<style scoped>
.returns { display: flex; flex-direction: column; gap: 18rpx; padding: 28rpx; border-radius: 28rpx; background: #fff; box-shadow: var(--app-card-shadow); color: #30415b; font-size: 27rpx; line-height: 1.55; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 8rpx; flex-wrap: wrap; }
.title { color: #1f2c45; font-size: 31rpx; font-weight: 700; }
.due { color: #af430a; font-size: 25rpx; }
.address { overflow-wrap: anywhere; }
.schedule { display: flex; flex-direction: column; gap: 6rpx; background: #fff5e9; padding: 18rpx; border-radius: 16rpx; color: #80441e; }
.strong { font-weight: 600; }
.times { display: grid; grid-template-columns: 1.25fr 1fr; gap: 18rpx; }
.picker { padding: 0 10rpx; line-height: 90rpx; background: #f3f6fb; text-align: center; border-radius: 16rpx; }
.hint { color: #53637e; font-size: 25rpx; }
.error { color: #b42318; }
.actions { display: flex; align-items: center; gap: 18rpx; }
.primary, .cancel { margin: 0; line-height: 92rpx; border-radius: 46rpx; font-size: 28rpx; }
.primary { background: #ff6a00; color: #fff; font-weight: 600; }
.actions .primary { flex: 1; }
.cancel { padding: 0 34rpx; color: #41516a; background: #f2f5fa; }
.primary::after, .cancel::after { border: 0; }
</style>
