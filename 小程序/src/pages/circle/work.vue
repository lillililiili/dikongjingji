<script setup lang="ts">
import CrewPanel from '@/features/circle/CrewPanel.vue'
import { preview, circle, openCircle, hint } from '@/features/circle/preview'
import { useCirclePage } from '@/features/circle/use-circle-page'
useCirclePage()
</script>
<template>
  <view v-if="preview" class="fc">
    <view class="fc-preview">主飞手确认档期后由服务商排期 · 仅供预览</view>
    <CrewPanel />
      <view v-if="!circle.invitations.length" class="fc-empty">暂无作业邀请，可从飞行圈的飞手名片发起</view>
    <view v-for="(item, index) in circle.invitations" :key="index" class="fc-panel">
      <view class="fc-row">
        <text class="fc-name">主飞手 · {{ item.pilot.name }}</text>
        <text class="fc-kind">{{ item.withdrawn ? '已撤回' : '待确认 · 模拟' }}</text>
      </view>
      <view class="fc-title">{{ item.place }}</view>
      <view class="fc-note">{{ item.time }}</view>
      <view class="fc-body">{{ item.task }}</view>
      <view class="fc-actions">
        <button class="fc-btn fc-outline" @tap="openCircle('profile', item.pilot.id)">查看名片</button>
        <button v-if="!item.withdrawn" class="fc-btn" @tap="hint('撤回邀请暂无接口')">撤回邀请</button>
      </view>
    </view>
  </view>
</template>
<style scoped>
@import '@/features/circle/circle.css';
</style>
