<script setup lang="ts">
import { ref } from 'vue'
import { ApiRequestError } from '@/shared/http/public-api-request'
import { formatRentalInstant } from '../../application/rental-format'
import { rentalApi } from '../../data/rental-api-client'
import type { RentalOrder, RentalRecord } from '../../domain/rental'

const props = defineProps<{ id: string; token: string; record: RentalRecord; confirmable: boolean }>()
const emit = defineEmits<{
  changed: [order: RentalOrder]
  editing: [active: boolean]
  reload: []
  login: []
}>()
const proof = ref('')
const fetching = ref(false)
const editing = ref(false)
const reason = ref('')
const sending = ref(false)

function edit(active: boolean): void {
  editing.value = active
  emit('editing', active)
}

function failure(error: unknown): void {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return emit('login')
    if (error.status === 409 || error.code === 'RENTAL_VERSION_CONFLICT') {
      uni.showToast({ title: '记录有变化，请重新核对', icon: 'none' })
      emit('reload')
      return
    }
  }
  uni.showToast({ title: '操作未成功，请稍后重试', icon: 'none' })
}

async function toggleProof(): Promise<void> {
  if (proof.value) { proof.value = ''; return }
  if (fetching.value || !props.record.revision) return
  fetching.value = true
  try {
    proof.value = await rentalApi.proof(props.token, props.id, props.record.revision)
  } catch (error) {
    failure(error)
  } finally {
    fetching.value = false
  }
}

async function submit(): Promise<void> {
  if (!props.confirmable || !props.record.revision || sending.value || !reason.value.trim()) return
  sending.value = true
  try {
    const next = await rentalApi.objectToRecord(props.token, props.id, props.record.revision, reason.value)
    edit(false)
    emit('changed', next)
    uni.showToast({ title: '异议已提交，已暂停确认', icon: 'none' })
  } catch (error) {
    failure(error)
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <view class="record-tools">
    <text v-if="record.objection" class="feedback">我的异议 · {{ record.objection }}</text>
    <text v-if="record.reviewNote" class="feedback">平台意见 · {{ record.reviewNote }}</text>
    <view v-if="confirmable" class="notice" data-testid="rental-auto-rule">
      <text v-if="record.hasProof && record.autoConfirmAt">
        {{ record.reviewState === 'VERIFIED' ? '签收单已核验。' : '签收单待平台核验，通过后才可自动确认。' }}
        无异议将于 {{ formatRentalInstant(record.autoConfirmAt) }} 后自动确认（提交满 24 小时）。
      </text>
      <text v-else>商家未提供签收单，需你手动确认。</text>
    </view>
    <view class="actions">
      <button v-if="record.hasProof" class="link" data-testid="rental-view-proof" :loading="fetching" @click="toggleProof">
        {{ proof ? '收起签收单' : '查看签收单' }}
      </button>
      <button v-if="confirmable && !editing" class="link" data-testid="rental-dispute" @click="edit(true)">提出异议</button>
    </view>
    <image v-if="proof" :src="proof" mode="widthFix" class="proof" data-testid="rental-proof-image" @error="proof = ''; failure(null)" lazy-load />
    <view v-if="editing && confirmable" class="editor">
      <text>提交后将暂停确认，平台会核实。商家也能看到异议内容。</text>
      <textarea v-model="reason" class="reason" data-testid="rental-dispute-reason" maxlength="300"
                placeholder="请说明时间、设备数量或配件等不一致之处" />
      <view class="actions">
        <button class="link" :disabled="sending" @click="edit(false)">取消</button>
        <button class="send" data-testid="rental-dispute-submit" :disabled="!reason.trim() || sending"
                :loading="sending" @click="submit">提交异议</button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.record-tools { min-width: 0; font-size: 26rpx; line-height: 1.55; color: #53657c; word-break: break-word; }
.feedback, .notice, .editor { display: block; margin-top: 14rpx; }
.notice { padding: 16rpx 20rpx; background: #fff5ea; color: #963b06; border-radius: 14rpx; }
.actions { display: flex; align-items: center; justify-content: flex-end; gap: 28rpx; flex-wrap: wrap; }
.link, .send { margin: 8rpx 0 0; padding: 0; min-height: 72rpx; font-size: 28rpx; line-height: 72rpx; background: transparent; color: #315f92; }
.link::after, .send::after { border: 0; }
.send { padding: 0 26rpx; border-radius: 40rpx; color: white; background: #d64d00; }
.send[disabled] { opacity: .55; }
.proof { display: block; width: 100%; border-radius: 12rpx; }
.reason { box-sizing: border-box; width: 100%; height: 164rpx; padding: 16rpx; margin: 14rpx 0; font-size: 28rpx; color: #24344c; background: #f4f6fa; border-radius: 14rpx; }
</style>
