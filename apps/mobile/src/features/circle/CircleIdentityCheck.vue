<script setup lang="ts">
import { confirm, identityError, recheckIdentity, switchIdentity } from './circle'
async function work() {
  if (await confirm('切回工作身份？','切换后将清除本次尚未提交的内容。','切换')) switchIdentity()
}
</script>
<template>
  <view class="fc fc-pilot fc-empty fc-check" data-testid="circle-identity-check" role="status">
    <template v-if="identityError">
      <text>暂时无法核验个人身份，请检查网络后重试。</text>
      <button class="fc-main" @click="recheckIdentity()">重新核验</button>
      <button class="fc-link" @click="work">切回工作身份</button>
    </template>
    <text v-else>正在核验个人身份…</text>
  </view>
</template>
<style scoped>
.fc.fc-check{position:fixed;inset:0;z-index:999;max-width:none;min-height:100vh;padding:20px;text-align:center}
</style>
