<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'

import {
  agreeMpPrivacyAuthorization,
  disagreeMpPrivacyAuthorization,
  isActiveMpPrivacyHost,
  mpPrivacyPromptState,
  openMpPrivacyContract,
  registerMpPrivacyHost,
  unregisterMpPrivacyHost,
} from '@/shared/platform/privacy'

const hostId = `mp-privacy-${Math.random().toString(36).slice(2, 10)}`

onMounted(() => {
  // #ifdef MP-WEIXIN
  registerMpPrivacyHost(hostId)
  // #endif
})

onBeforeUnmount(() => {
  // #ifdef MP-WEIXIN
  unregisterMpPrivacyHost(hostId)
  // #endif
})

const shouldRender = computed(() => mpPrivacyPromptState.visible && isActiveMpPrivacyHost(hostId))

function handleOpenContract(): void {
  void openMpPrivacyContract()
}

function handleDisagree(): void {
  disagreeMpPrivacyAuthorization()
}

function handleAgree(): void {
  agreeMpPrivacyAuthorization('mp-privacy-agree-btn')
}
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <view v-if="shouldRender" class="mp-privacy-modal" catchtouchmove="true">
    <view class="mp-privacy-modal__mask" />
    <view class="mp-privacy-modal__dialog" role="dialog" aria-label="用户隐私保护提示">
      <text class="mp-privacy-modal__title">用户隐私保护提示</text>
      <view class="mp-privacy-modal__body">
        <text class="mp-privacy-modal__text">在使用当前功能前，请仔细阅读并同意</text>
        <text class="mp-privacy-modal__link" @tap="handleOpenContract">《{{ mpPrivacyPromptState.contractName }}》</text>
        <text class="mp-privacy-modal__text">。点击同意后，我们将仅在当前业务场景下按指引处理相关信息。</text>
      </view>
      <view class="mp-privacy-modal__actions">
        <button class="mp-privacy-modal__btn mp-privacy-modal__reject" @tap="handleDisagree">拒绝</button>
        <button
          id="mp-privacy-agree-btn"
          class="mp-privacy-modal__btn mp-privacy-modal__agree"
          open-type="agreePrivacyAuthorization"
          @agreeprivacyauthorization="handleAgree"
        >
          同意并继续
        </button>
      </view>
    </view>
  </view>
  <!-- #endif -->
</template>

<style scoped>
.mp-privacy-modal {
  position: fixed;
  z-index: 9999;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  box-sizing: border-box;
}

.mp-privacy-modal__mask {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: rgba(15, 23, 42, 0.48);
}

.mp-privacy-modal__dialog {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 320px;
  padding: 22px 20px 18px;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
  box-sizing: border-box;
}

.mp-privacy-modal__title {
  display: block;
  margin-bottom: 12px;
  color: #202c42;
  font-size: 17px;
  font-weight: 700;
  line-height: 24px;
  text-align: center;
}

.mp-privacy-modal__body {
  margin-bottom: 20px;
  line-height: 22px;
}

.mp-privacy-modal__text {
  color: #536178;
  font-size: 14px;
}

.mp-privacy-modal__link {
  color: #d04700;
  font-size: 14px;
  font-weight: 500;
}

.mp-privacy-modal__actions {
  display: flex;
  gap: 10px;
}

.mp-privacy-modal__btn {
  flex: 1;
  min-width: 0;
  height: 42px;
  margin: 0;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 600;
  line-height: 42px;
  text-align: center;
}

.mp-privacy-modal__btn::after {
  border: 0;
}

.mp-privacy-modal__reject {
  color: #536178;
  background: #f2f4f8;
}

.mp-privacy-modal__agree {
  color: #ffffff;
  background: linear-gradient(135deg, #ff7a18, #ff5f00);
}
</style>
