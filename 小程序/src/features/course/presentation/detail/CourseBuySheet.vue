<script setup lang="ts">
import OrderOwnerRow from '@/features/trade/presentation/shared/OrderOwnerRow.vue'
import { computed, ref } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'

import { COURSE_REFUND_NOTE, formatCourseAmount, formatValidity } from '../../application/course-format'
import type { CourseDetail } from '../../domain/course'

const props = defineProps<{
  detail: CourseDetail
  coverUrl: string | null
  accessToken: string | null
  submitting: boolean
  // A refusal the server gave, already in words.
  message: string | null
}>()

const emit = defineEmits<{
  close: []
  submit: []
}>()

const coverFailed = ref(false)
const amount = computed(() => props.detail.price?.amountMinor ?? 0)
const amountText = computed(() => formatCourseAmount(amount.value))
</script>

<template>
  <view class="buy-sheet" data-testid="course-buy-sheet">
    <view class="buy-sheet__mask" aria-label="关闭" @click="emit('close')" />
    <view class="buy-sheet__panel" role="dialog" aria-modal="true" aria-label="确认购课">
      <view class="buy-sheet__head">
        <text>确认购课</text>
        <button class="buy-sheet__close" aria-label="关闭" @click="emit('close')">
          <LineIcon name="close" :size="19" :stroke-width="2" color="#536178" />
        </button>
      </view>
      <view class="buy-sheet__body">
        <view class="buy-sheet__course">
          <image
            v-if="coverUrl && !coverFailed"
            class="buy-sheet__thumb"
            :src="coverUrl"
            mode="aspectFill"
            :alt="detail.title"
            @error="coverFailed = true" lazy-load
          />
          <view v-else class="buy-sheet__thumb buy-sheet__thumb--empty">
            <LineIcon name="book" :size="26" color="#ad501e" />
          </view>
          <view class="buy-sheet__summary">
            <text class="buy-sheet__title">{{ detail.title }}</text>
            <text>{{ detail.organization.name }}</text>
            <text>录播课 · 共 {{ detail.lessonCount }} 课时</text>
          </view>
        </view>
        <view class="buy-sheet__facts">
          <view class="buy-sheet__row"><text>学习有效期</text><text>{{ formatValidity(detail.validityDays) }}</text></view>
          <view class="buy-sheet__row"><text>开通时间</text><text>支付后立即开通</text></view>
          <OrderOwnerRow v-if="amount > 0" label="购买身份" :access-token="accessToken" />
        </view>
        <view class="buy-sheet__refund">
          <LineIcon name="shield" :size="16" color="#228560" />
          <text>{{ COURSE_REFUND_NOTE }}</text>
        </view>
        <text v-if="!accessToken" class="buy-sheet__guest" data-testid="course-buy-guest">登录后继续购买，课程将开通至登录账号。</text>
        <text v-if="message" class="buy-sheet__error" data-testid="course-buy-error">{{ message }}</text>
      </view>
      <view class="buy-sheet__foot">
        <view class="buy-sheet__total">
          <text>实付</text>
          <text class="buy-sheet__amount" data-testid="course-buy-price">{{ amountText }}</text>
        </view>
        <button class="buy-sheet__submit" data-testid="course-buy-submit" :disabled="submitting" @click="emit('submit')">
          {{ submitting ? '提交中…' : accessToken ? '去支付' : '登录后购买' }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.buy-sheet,
.buy-sheet__mask {
  position: fixed;
  inset: 0;
}

.buy-sheet {
  z-index: 900;
  color: #202c42;
  font-size: 14px;
  line-height: 1.45;
}

.buy-sheet__mask {
  background: rgba(12, 20, 32, 0.48);
}

.buy-sheet__panel {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  max-height: 86vh;
  flex-direction: column;
  overflow: hidden;
  border-radius: 22px 22px 0 0;
  background: #fff;
}

button {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0;
  line-height: 1.35;
  background: transparent;
}

button::after {
  border: 0;
}

.buy-sheet__head {
  position: relative;
  flex: none;
  text-align: center;
  font-size: 17px;
  font-weight: 700;
  line-height: 54px;
}

.buy-sheet__close {
  position: absolute;
  top: 5px;
  right: 6px;
  width: 44px;
  height: 44px;
}

.buy-sheet__body {
  min-height: 0;
  padding: 4px 18px 18px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.buy-sheet__course {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding-bottom: 17px;
  border-bottom: 1px solid #edf0f4;
}

.buy-sheet__thumb {
  width: 29%;
  max-width: 118px;
  height: 70px;
  flex: none;
  border-radius: 10px;
  background: #f4f6f9;
}

.buy-sheet__thumb--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #fff3e8;
}

.buy-sheet__summary {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
  overflow-wrap: anywhere;
  font-size: 13px;
  color: #627187;
}

.buy-sheet__title {
  color: #19263c;
  font-size: 16px;
  font-weight: 700;
}

.buy-sheet__facts {
  padding: 9px 0 8px;
}

.buy-sheet__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 40px;
  color: #536178;
}

.buy-sheet__row > text:last-child {
  color: #202c42;
  font-weight: 500;
}

.buy-sheet__refund {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 11px 12px;
  border-radius: 10px;
  background: #f5f7fa;
  color: #536178;
  font-size: 13px;
  line-height: 1.5;
}

.buy-sheet__refund > text {
  flex: 1;
}

.buy-sheet__guest,
.buy-sheet__error {
  display: block;
  margin-top: 12px;
  font-size: 13px;
  color: #9e480f;
}

.buy-sheet__error {
  color: #bb3026;
}

.buy-sheet__foot {
  display: flex;
  flex: none;
  align-items: center;
  gap: 14px;
  padding: 10px 18px calc(10px + env(safe-area-inset-bottom));
  border-top: 1px solid #edf0f4;
}

.buy-sheet__total {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0 6px;
  min-width: 0;
}

.buy-sheet__amount {
  color: #e85400;
  font-size: 23px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.buy-sheet__submit {
  flex: 1;
  min-width: 112px;
  max-width: 60%;
  min-height: 46px;
  margin-left: auto;
  border-radius: 24px;
  background: #ff6900;
  color: #fff;
  font-size: 16px;
  font-weight: 600;
}

.buy-sheet__submit[disabled] {
  opacity: 0.65;
}
</style>
