<script setup lang="ts">
import { computed, ref } from 'vue'
import CircleCard from '@/features/circle/CircleCard.vue'
import { preview, circle, authorFor, toggle, openCircle } from '@/features/circle/preview'
import { useCirclePage } from '@/features/circle/use-circle-page'
const id = useCirclePage()
const person = computed(() => authorFor(id.value || 'me'))
const saved = ref(false)
const posts = computed(() => circle.posts.filter(p => saved.value ? circle.saved.includes(p.id) : p.author.id === person.value?.id))
</script>
<template>
  <view v-if="preview" class="fc">
    <view class="fc-preview">飞行圈预览 · 资料与操作仅供体验</view>
    <template v-if="person">
      <view class="fc-card profile">
        <view class="fc-person">
          <view class="fc-avatar portrait">{{ person.name.slice(0, 1) }}</view>
          <view class="fc-grow"><view class="fc-name">{{ person.name }} <text v-if="person.pilot" class="fc-kind">认证飞手</text></view>
            <view class="fc-note">{{ person.city }} {{ person.skills.join(' · ') }}</view></view>
        </view>
        <view class="fc-body intro">{{ person.bio }}</view>
        <view v-if="person.gear" class="fc-note">常用设备 · {{ person.gear }}</view>
        <view v-if="person.id === 'me'" class="fc-actions">
          <button class="fc-btn fc-outline" @tap="openCircle('link')">{{ circle.linked ? '管理身份关联' : '关联个人身份' }}</button>
          <button class="fc-btn fc-primary" @tap="openCircle('work')">作业邀请</button>
        </view>
        <view v-else class="fc-actions">
          <button class="fc-btn fc-outline" @tap="toggle(circle.following, person.id)">{{ circle.following.includes(person.id) ? '已关注' : '＋ 关注' }}</button>
          <button class="fc-btn fc-outline" @tap="openCircle('chat', person.id)">私信</button>
          <button v-if="person.pilot" class="fc-btn fc-primary" @tap="openCircle('request', person.id)">邀请他来作业</button>
        </view>
      </view>
      <view class="fc-card fc-person">
        <button class="fc-btn" :class="{ 'fc-on': !saved }" @tap="saved = false">{{ person.id === 'me' ? '我的帖子' : '公开帖子' }}</button>
        <button v-if="person.id === 'me'" class="fc-btn" :class="{ 'fc-on': saved }" @tap="saved = true">我的收藏</button>
      </view>
      <CircleCard v-for="item in posts" :key="item.id" :post="item" />
      <view v-if="!posts.length" class="fc-empty">{{ saved ? '暂无收藏' : '暂无帖子' }}</view>
    </template>
    <view v-else class="fc-empty">该名片不可用</view>
  </view>
</template>
<style scoped>
@import '@/features/circle/circle.css';
.profile { padding-top: 23px; background: linear-gradient(165deg,#d5eee9,white 57%); }
.portrait { width: 58px; line-height: 58px; font-size: 23px; }
.intro { margin: 12px 0; }
</style>
