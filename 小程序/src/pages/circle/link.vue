<script setup lang="ts">
import { ref } from 'vue'
import { preview, circle, hint } from '@/features/circle/preview'
import { useCirclePage } from '@/features/circle/use-circle-page'
useCirclePage()
const code = ref('')
function confirm() {
  if (!circle.linked && code.value !== '123456') return hint('请使用页面上的演示码')
  circle.linked = !circle.linked
  code.value = ''
}
</script>
<template>
  <view v-if="preview" class="fc">
    <view class="fc-preview">仅模拟关联流程，请勿输入真实验证码</view>
    <view class="fc-panel">
      <view class="fc-title">{{ circle.linked ? '已模拟关联个人身份' : '输入飞手端的关联码' }}</view>
      <view class="fc-body">关联后可在两端使用个人主页、帖子和私信。工作身份的历史记录独立保留。</view>
      <template v-if="!circle.linked">
        <view class="code">123456</view>
        <view class="fc-note">本页演示码 · 仅用于体验操作</view>
        <input v-model="code" class="fc-input" type="number" :maxlength="6" placeholder="输入上方 6 位演示码" />
      </template>
      <button class="fc-btn fc-primary fc-wide" @tap="confirm">{{ circle.linked ? '解除模拟关联' : '模拟授权飞手端' }}</button>
    </view>
  </view>
</template>
<style scoped>
@import '@/features/circle/circle.css';
.code { text-align: center; font-size: 30px; letter-spacing: 8px; color: #08655c; margin: 22px 0; background: #ecf8f7; padding: 10px; border-radius: 10px; }
</style>
