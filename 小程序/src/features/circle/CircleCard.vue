<script setup lang="ts">
import LineIcon from '@/shared/ui/LineIcon.vue'
import { circle, toggle, openCircle, type Post } from './preview'
defineProps<{ post: Post; detail?: boolean }>()
</script>

<template>
  <view class="fc-card">
    <view class="fc-person">
      <view class="fc-avatar" @tap="openCircle('profile', post.author.id)">{{ post.author.name.slice(0, 1) }}</view>
      <view class="fc-grow" @tap="openCircle('profile', post.author.id)">
        <view class="fc-name">{{ post.author.name }} <text v-if="post.author.pilot" class="fc-on">· 认证飞手</text></view>
        <view class="fc-note">{{ post.city }} · {{ post.author.id === 'me' ? '本地草稿' : '示例帖子' }}</view>
      </view>
      <text class="fc-kind">{{ post.kind }}</text>
    </view>
    <view @tap="!detail && openCircle('post', post.id)">
      <view class="fc-title">{{ post.title }}</view>
      <view class="fc-body">{{ post.body }}</view>
      <view v-if="post.budget || post.workTime" class="fc-actions">
        <text v-if="post.budget" class="fc-kind">{{ post.budget }}</text>
        <text v-if="post.workTime" class="fc-kind">{{ post.workTime }}</text>
      </view>
      <image v-if="post.image" class="fc-cover" :src="post.image" mode="aspectFill" lazy-load />
    </view>
    <view class="fc-row card-actions">
      <button class="fc-btn" @tap="toggle(circle.likes, post.id)">
        <LineIcon name="heart" :size="17" :color="circle.likes.includes(post.id) ? '#e75a00' : '#65747e'" />
        {{ circle.likes.includes(post.id) ? '已赞' : '点赞' }}
      </button>
      <button class="fc-btn" @tap="toggle(circle.saved, post.id)">{{ circle.saved.includes(post.id) ? '已收藏' : '收藏' }}</button>
      <button v-if="!detail" class="fc-btn" @tap="openCircle('post', post.id)">评论</button>
      <button v-if="post.author.pilot" class="fc-btn fc-outline" @tap="openCircle('request', post.author.id)">邀请作业</button>
    </view>
  </view>
</template>
<style scoped>
@import './circle.css';
.card-actions { margin-top: 12px; gap: 0; flex-wrap: wrap; }
.card-actions .fc-btn { padding: 0 7px; font-size: 13px; }
</style>
