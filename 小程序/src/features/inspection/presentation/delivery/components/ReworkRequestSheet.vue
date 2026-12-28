<script setup lang="ts">
import { ref } from 'vue'

import { REWORK_REASON_MAX, validateReworkReason } from '../../../application/service-flow/visit-change'

// F19 (B2): 退回整改 — what has to change in this delivery. The page asks once more before sending;
// the provider delivers again and the customer accepts then. Nothing is refunded.
const props = defineProps<{
  visitNo: number
  isSubmitting: boolean
}>()

const emit = defineEmits<{
  close: []
  submit: [reason: string]
}>()

const reason = ref('')
const error = ref('')

function submit(): void {
  if (props.isSubmitting) return
  const problem = validateReworkReason(reason.value)
  if (problem) {
    error.value = problem
    return
  }
  emit('submit', reason.value.trim())
}
</script>

<template>
  <view class="rework-sheet">
    <button class="rework-sheet__mask" aria-label="关闭" @click="emit('close')" />
    <view class="rework-sheet__panel" role="dialog" aria-modal="true" :aria-label="`退回第 ${visitNo} 次交付整改`">
      <text class="rework-sheet__title">退回第 {{ visitNo }} 次交付整改</text>
      <text class="rework-sheet__hint">写明报告或文件里需要整改的地方；服务商重新交付后再验收，退回不自动退款</text>
      <textarea
        v-model="reason"
        class="rework-sheet__reason"
        data-testid="rework-reason"
        placeholder="如：缺陷清单缺少 12 号塔的照片；KML 点位与现场不符"
        :maxlength="REWORK_REASON_MAX"
        @input="error = ''"
      />
      <text v-if="error" class="rework-sheet__error">{{ error }}</text>
      <view class="rework-sheet__actions">
        <button class="rework-sheet__cancel" @click="emit('close')">取消</button>
        <button class="rework-sheet__confirm" :disabled="isSubmitting" data-testid="rework-submit" @click="submit">
          {{ isSubmitting ? '提交中…' : '退回整改' }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.rework-sheet {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 20;
}

.rework-sheet__mask {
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

.rework-sheet__mask::after,
.rework-sheet__cancel::after,
.rework-sheet__confirm::after {
  border: 0;
}

.rework-sheet__panel {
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

.rework-sheet__title {
  font-size: 18px;
  font-weight: 700;
  line-height: 25px;
}

.rework-sheet__hint {
  color: #666b73;
  font-size: 12px;
  line-height: 17px;
}

.rework-sheet__reason {
  width: 100%;
  height: 120px;
  padding: 10px 12px;
  box-sizing: border-box;
  border-radius: 10px;
  background: #f7f8fa;
  font-size: 14px;
  line-height: 20px;
}

.rework-sheet__error {
  color: #d94f00;
  font-size: 12px;
  line-height: 17px;
}

.rework-sheet__actions {
  display: flex;
  gap: 10px;
}

.rework-sheet__cancel,
.rework-sheet__confirm {
  height: 44px;
  flex: 1;
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  border-radius: 999px;
  font-size: 15px;
  line-height: 42px;
}

.rework-sheet__cancel {
  border: 1px solid #c4c8ce;
  color: #191919;
  background: #fff;
}

.rework-sheet__confirm {
  border: 1px solid #ff6a00;
  color: #d94f00;
  background: #fff;
  font-weight: 500;
}

.rework-sheet__confirm[disabled] {
  border-color: #c4c8ce;
  color: #a0a5ad;
  opacity: 1;
}
</style>
