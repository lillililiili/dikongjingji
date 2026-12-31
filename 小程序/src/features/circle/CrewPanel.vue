<script setup lang="ts">
import { ref } from 'vue'
import { preview, hint } from './preview'

const expanded = ref(false)
function unavailable() { hint('暂无接口') }
</script>
<template>
  <view v-if="preview" class="crew" data-testid="crew-panel">
    <button class="crew-btn crew-title" :aria-expanded="expanded" @tap="expanded = !expanded">
      <text>主飞手安排</text><text class="crew-link">{{ expanded ? '收起' : '档期与更换 ›' }}</text>
    </button>
    <view v-if="expanded" class="crew-body">
      <text class="crew-note">排期与更换功能预览，实际安排以服务商确认为准。</text>
      <view class="crew-row">主飞手与协作人员<button class="crew-btn crew-link" @tap="unavailable">安排记录</button></view>
      <view class="crew-row">档期有冲突？<button class="crew-btn crew-link" @tap="unavailable">请服务商协调档期</button></view>
      <view class="crew-row">更换主飞手<button class="crew-btn crew-link" @tap="unavailable">查看候选飞手名片</button></view>
      <text class="crew-note">更换原因与候选人资料暂不可用。确认前保留原安排。</text>
      <view class="crew-actions">
        <button class="crew-btn crew-decline" @tap="unavailable">拒绝这次更换</button>
        <button class="crew-btn crew-confirm" @tap="unavailable">同意更换主飞手</button>
      </view>
    </view>
  </view>
</template>
<style scoped>
.crew { margin:12px 0; border-radius:16px; background:#fff; color:#252a32; padding:0 14px; text-align:left; font-size:14px; font-weight:400; white-space:normal }
.crew-btn { background:transparent; margin:0; padding:0; font-size:14px; color:inherit; line-height:1.45; min-height:42px; display:flex; align-items:center; justify-content:center }
.crew-btn::after { border:0 }
.crew-title,.crew-row,.crew-actions { display:flex; align-items:center; justify-content:space-between; gap:8px }
.crew-title { width:100%; font-weight:600; font-size:16px; min-height:52px }
.crew-body { padding-bottom:14px }
.crew-link { color:#ac4900; font-weight:500; font-size:13px }
.crew-note { display:block; color:#737986; font-size:13px; line-height:1.6; margin:4px 0 10px }
.crew-decline,.crew-confirm { border-radius:22px; flex:1; background:#f4f5f7 }
.crew-confirm { background:#24272e; color:#fff }
</style>
