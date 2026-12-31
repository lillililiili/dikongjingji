<script setup lang="ts">
import { computed, ref } from 'vue'
import CircleCard from '@/features/circle/CircleCard.vue'
import { preview, circle, hint } from '@/features/circle/preview'
import { useCirclePage } from '@/features/circle/use-circle-page'
const id = useCirclePage()
const post = computed(() => circle.posts.find(p => p.id === id.value))
const text = ref('')
const comments = computed(() => circle.comments[id.value] ?? [])
function comment() {
  if (!post.value || !text.value.trim()) return hint('请输入评论')
  circle.comments[id.value] = [...comments.value, text.value.trim()]
  text.value = ''
}
</script>
<template>
  <view v-if="preview" class="fc fc-spaced">
    <view class="fc-preview">互动预览 · 评论仅本次可见</view>
    <template v-if="post">
      <CircleCard :post="post" detail />
      <view class="fc-card">
        <view class="fc-name">评论 {{ comments.length }}</view>
        <view v-for="(item, i) in comments" :key="i" class="fc-body">我 · {{ item }}</view>
        <view v-if="!comments.length" class="fc-empty">还没有评论</view>
      </view>
      <view class="fc-bottom fc-row">
        <input v-model="text" class="fc-input fc-grow" placeholder="说说你的看法" :maxlength="200" @confirm="comment" />
        <button class="fc-btn fc-primary" @tap="comment">评论</button>
      </view>
    </template>
    <view v-else class="fc-empty">帖子已失效，请返回飞行圈</view>
  </view>
</template>
<style scoped>
@import '@/features/circle/circle.css';
</style>
