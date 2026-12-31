<script setup lang="ts">
import { preview, circle, openCircle } from '@/features/circle/preview'
import { useCirclePage } from '@/features/circle/use-circle-page'
useCirclePage()
</script>
<template>
  <view v-if="preview" class="fc">
    <view class="fc-preview">仅展示本次预览中的会话</view>
    <view class="fc-card fc-row" @tap="openCircle('work')">
      <text class="fc-name">作业邀请</text><text class="fc-on">查看记录 ›</text>
    </view>
    <view v-for="chat in circle.chats" :key="chat.peer.id" class="fc-card fc-person" @tap="openCircle('chat', chat.peer.id)">
      <view class="fc-avatar">{{ chat.peer.name.slice(0, 1) }}</view>
      <view class="fc-grow">
        <view class="fc-name">{{ chat.peer.name }}</view>
        <view class="fc-note last">{{ chat.messages[chat.messages.length - 1] }}</view>
      </view>
    </view>
    <view v-if="!circle.chats.length" class="fc-empty">暂无私信，可从飞友主页发起会话</view>
  </view>
</template>
<style scoped>
@import '@/features/circle/circle.css';
.last { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
</style>
