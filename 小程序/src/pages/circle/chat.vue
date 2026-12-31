<script setup lang="ts">
import { computed, ref } from 'vue'
import { preview, authorFor, circle, hint, openCircle } from '@/features/circle/preview'
import { useCirclePage } from '@/features/circle/use-circle-page'
const id = useCirclePage()
const peer = computed(() => authorFor(id.value))
const messages = computed(() => circle.chats.find(c => c.peer.id === id.value)?.messages ?? [])
const message = ref('')
function send() { hint('私信发送暂无接口') }
</script>
<template>
  <view v-if="preview" class="fc fc-spaced">
    <view class="fc-preview">私信预览 · 消息不会发送给对方</view>
    <template v-if="peer && peer.id !== 'me'">
      <view class="fc-card fc-person" @tap="openCircle('profile', peer.id)">
        <view class="fc-avatar">{{ peer.name.slice(0, 1) }}</view>
        <view class="fc-grow fc-name">{{ peer.name }}</view><text class="fc-note">飞友名片 ›</text>
      </view>
      <view v-if="!messages.length" class="fc-empty">从一句问候开始吧</view>
      <view v-for="(item, i) in messages" :key="i" class="chat-row"><view class="bubble">{{ item }}</view></view>
      <view class="chat-end" />
      <view class="fc-row fc-bottom">
        <button class="fc-btn fc-outline" aria-label="添加图片附件" @tap="hint('图片附件暂无接口')">＋图片</button>
        <input v-model="message" class="fc-grow fc-input" :maxlength="300" placeholder="输入消息" confirm-type="send" @confirm="send" />
        <button class="fc-btn fc-primary" @tap="send">发送</button>
      </view>
    </template>
    <view v-else class="fc-empty">会话不可用</view>
  </view>
</template>
<style scoped>
@import '@/features/circle/circle.css';
.chat-row { display: flex; justify-content: flex-end; margin: 14px; }
.bubble { background: #ffe5ce; border-radius: 12px 4px 12px 12px; max-width: 75%; padding: 10px 14px; }
</style>
