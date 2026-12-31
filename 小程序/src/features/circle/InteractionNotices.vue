<script setup lang="ts">
import { computed, ref } from 'vue'
import { circle, openCircle } from './preview'
import LineIcon from '@/shared/ui/LineIcon.vue'
const expanded = ref(false)
const examples = computed(() => circle.posts.filter(p => p.id.startsWith('sample-')).slice(0, 3)
  .map((post, index) => ({ post, label: ['点赞', '评论', '关注'][index] })))
function open(id: string, author: string, label: string) {
  if (!circle.read.includes(id)) circle.read.push(id)
  if (label === '关注') openCircle('profile', author)
  else openCircle('post', id)
}
</script>
<template>
  <view class="inter">
    <view class="inter-head" role="button" :aria-expanded="expanded" data-testid="interaction-notices" @tap="expanded = !expanded">
      <LineIcon name="heart" color="#e75a00" :size="18" />
      <text class="inter-title">互动通知</text><text class="inter-note">点赞、评论和关注 · 预览</text>
      <LineIcon :name="expanded ? 'chevronUp' : 'chevronRight'" color="#738096" :size="14" />
    </view>
    <scroll-view v-if="expanded" scroll-y class="inter-list">
      <view v-for="row in examples" :key="row.post.id" class="inter-row" @tap="open(row.post.id, row.post.author.id, row.label)">
        <text class="inter-tag">{{ row.label }}示例</text>
        <text class="inter-grow">{{ row.label === '关注' ? row.post.author.name : row.post.title }}</text>
        <text class="inter-note">{{ circle.read.includes(row.post.id) ? '已查看' : '查看 ›' }}</text>
      </view>
      <view v-if="!examples.length" class="inter-row">暂无互动通知</view>
    </scroll-view>
  </view>
</template>
<style scoped>
.inter { margin: 12px 15px; padding: 0 14px; border-radius: 13px; background: white; }
.inter-head,.inter-row { display: flex; align-items: center; gap: 8px; min-height: 52px; }
.inter-title { font-size: 14px; font-weight: 600; flex: 1; }
.inter-note { font-size: 12px; color: #738096; }
.inter-list { max-height: 42vh; }
.inter-row { border-top: 1px solid #f1f3f5; font-size: 13px; color: #596677; }
.inter-tag { color: #b54c00; }
.inter-grow { flex: 1; min-width: 0; }
</style>
