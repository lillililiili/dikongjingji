<script setup lang="ts">
import { computed, ref } from 'vue'

import {
  RESCHEDULE_REASON_MAX,
  beijingDateAfterDays,
  shiftIsoDate,
  validateRescheduleRequest,
} from '../../../application/service-flow/visit-change'
import { formatMonthDay } from '../../shared/service-flow-format'

// F18 (C3): 申请改期 for one visit — a new date and the reason. The server checks the 24-hour rule
// and the order of the visits; the provider confirms or declines.
const props = defineProps<{
  visitNo: number
  plannedDate: string
  /** 上一次、下一次巡检的计划日期；新日期只能选在两者之间。 */
  previousDate?: string
  nextDate?: string
  isSubmitting: boolean
}>()

const emit = defineEmits<{
  close: []
  submit: [requestedDate: string, reason: string]
}>()

const today = beijingDateAfterDays(0)
const tomorrow = beijingDateAfterDays(1)
const minDate = computed(() => {
  const afterPrevious = props.previousDate ? shiftIsoDate(props.previousDate, 1) : ''
  return afterPrevious > tomorrow ? afterPrevious : tomorrow
})
const maxDate = computed(() => props.nextDate ? shiftIsoDate(props.nextDate, -1) : undefined)
const requestedDate = ref('')
const reason = ref('')
const error = ref('')

const dateText = computed(() => requestedDate.value ? formatMonthDay(requestedDate.value) : '请选择新日期')

function pickDate(event: { detail: { value: string } }): void {
  requestedDate.value = event.detail.value
  error.value = ''
}

function submit(): void {
  if (props.isSubmitting) return
  const problem = validateRescheduleRequest({
    requestedDate: requestedDate.value,
    reason: reason.value,
    plannedDate: props.plannedDate,
    previousDate: props.previousDate,
    nextDate: props.nextDate,
  }, today)
  if (problem) {
    error.value = problem
    return
  }
  emit('submit', requestedDate.value, reason.value.trim())
}
</script>

<template>
  <view class="reschedule-sheet">
    <button class="reschedule-sheet__mask" aria-label="关闭" @click="emit('close')" />
    <view class="reschedule-sheet__panel" role="dialog" aria-modal="true" :aria-label="`申请第 ${visitNo} 次巡检改期`">
      <text class="reschedule-sheet__title">申请第 {{ visitNo }} 次巡检改期</text>
      <text class="reschedule-sheet__hint">原定 {{ formatMonthDay(plannedDate) }} · 开始前 24 小时以前可申请，服务商确认后生效</text>
      <picker mode="date" :value="requestedDate || minDate" :start="minDate" :end="maxDate" @change="pickDate">
        <view class="reschedule-sheet__field" data-testid="reschedule-date">
          <text class="reschedule-sheet__label">新日期</text>
          <text :class="['reschedule-sheet__value', { 'reschedule-sheet__value--empty': !requestedDate }]">{{ dateText }}</text>
        </view>
      </picker>
      <textarea
        v-model="reason"
        class="reschedule-sheet__reason"
        data-testid="reschedule-reason"
        placeholder="请填写改期原因，如现场施工、天气等"
        :maxlength="RESCHEDULE_REASON_MAX"
        @input="error = ''"
      />
      <text v-if="error" class="reschedule-sheet__error">{{ error }}</text>
      <view class="reschedule-sheet__actions">
        <button class="reschedule-sheet__cancel" @click="emit('close')">取消</button>
        <button class="reschedule-sheet__confirm" :disabled="isSubmitting" data-testid="reschedule-submit" @click="submit">
          {{ isSubmitting ? '提交中…' : '提交申请' }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.reschedule-sheet {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 20;
}

.reschedule-sheet__mask {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: rgba(0, 0, 0, 0.45);
}

.reschedule-sheet__mask::after,
.reschedule-sheet__cancel::after,
.reschedule-sheet__confirm::after {
  border: 0;
}

.reschedule-sheet__panel {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  padding: 20px 16px max(24px, env(safe-area-inset-bottom));
  flex-direction: column;
  gap: 12px;
  border-radius: 20px 20px 0 0;
  background: #fff;
}

.reschedule-sheet__title {
  font-size: 18px;
  font-weight: 700;
  line-height: 25px;
}

.reschedule-sheet__hint {
  color: #666b73;
  font-size: 12px;
  line-height: 17px;
}

.reschedule-sheet__field {
  display: flex;
  height: 48px;
  padding: 0 12px;
  align-items: center;
  gap: 12px;
  border-radius: 10px;
  background: #f7f8fa;
  font-size: 14px;
}

.reschedule-sheet__label {
  color: #666b73;
  white-space: nowrap;
}

.reschedule-sheet__value {
  min-width: 0;
  flex: 1;
  text-align: right;
}

.reschedule-sheet__value--empty {
  color: #a0a5ad;
}

.reschedule-sheet__reason {
  width: 100%;
  height: 96px;
  padding: 10px 12px;
  box-sizing: border-box;
  border-radius: 10px;
  background: #f7f8fa;
  font-size: 14px;
  line-height: 20px;
}

.reschedule-sheet__error {
  color: #d94f00;
  font-size: 12px;
  line-height: 17px;
}

.reschedule-sheet__actions {
  display: flex;
  gap: 10px;
}

.reschedule-sheet__cancel,
.reschedule-sheet__confirm {
  height: 44px;
  flex: 1;
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  border-radius: 999px;
  font-size: 15px;
  line-height: 42px;
}

.reschedule-sheet__cancel {
  border: 1px solid #c4c8ce;
  color: #191919;
  background: #fff;
}

.reschedule-sheet__confirm {
  border: 0;
  color: #fff;
  background: #ff6a00;
  font-weight: 500;
  line-height: 44px;
}

.reschedule-sheet__confirm[disabled] {
  color: #fff;
  background: #c4c8ce;
  opacity: 1;
}
</style>
