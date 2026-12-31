<script setup lang="ts">
import { computed, ref } from 'vue'
import CircleCard from './CircleCard.vue'
import { circle, filterPosts, kinds, openCircle } from './preview'
const props = defineProps<{ city: string; searching: boolean }>()
const query = ref('')
const local = ref(false)
const kind = ref('全部')
const sort = ref('最新')
const categories = ['全部', ...kinds]
const sorts = ['最新', '热门', '关注']
const posts = computed(() => filterPosts(circle.posts, local.value ? props.city : '', kind.value, props.searching ? query.value : '', sort.value))
</script>
<template>
  <view class="fc circle-feed">
    <view class="fc-row fc-titlebar">
      <text class="feed-title">飞行圈</text>
      <button class="fc-btn feed-btn" @tap="openCircle('inbox')">圈内消息</button>
      <button class="fc-btn feed-btn" @tap="openCircle('profile', 'me')">主页</button>
      <button class="fc-btn feed-post" data-testid="circle-edit" @tap="openCircle('edit')">＋ 发帖</button>
    </view>
    <view class="fc-card feed-tools">
      <input v-if="searching" v-model="query" class="fc-input" placeholder="搜标题、内容或设备" confirm-type="search" />
      <view class="fc-row">
        <view class="fc-person feed-range">
          <button class="fc-btn" :class="{ 'range-on': !local }" @tap="local = false">全国</button>
          <button class="fc-btn" :class="{ 'range-on': local }" @tap="local = true">同城</button>
        </view>
        <text class="fc-note">界面预览 · 仅本次可见</text>
      </view>
      <scroll-view scroll-x :show-scrollbar="false" class="feed-scroll">
        <button v-for="item in categories" :key="item" class="fc-btn feed-item" :class="{ 'fc-on': item === kind }" @tap="kind = item">{{ item }}</button>
      </scroll-view>
      <view class="fc-person">
        <button v-for="item in sorts" :key="item" class="fc-btn feed-item" :class="{ 'fc-on': item === sort }" @tap="sort = item">{{ item }}</button>
      </view>
    </view>
    <CircleCard v-for="post in posts" :key="post.id" :post="post" />
    <view v-if="!posts.length" class="fc-empty">{{ sort === '关注' ? '暂无关注的飞友动态' : '暂无匹配帖子，试试其他条件' }}</view>
  </view>
</template>
<style scoped>
@import './circle.css';
.circle-feed { padding-bottom: calc(110px + env(safe-area-inset-bottom)); }
.fc-titlebar { background: #083a3b; padding: 8px 14px; color: white; gap: 6px; }
.feed-title { font-weight: 700; flex: 1; font-size: 20px; }
.feed-btn { color: white; padding: 0 4px; font-size: 13px; }
.feed-post { color: #083a3b; background: white; font-weight: 650; min-height: 32px; }
.feed-tools { padding: 10px 14px 2px; }
.feed-range { background: #eff3f4; padding: 3px; border-radius: 18px; gap: 0; }
.feed-range .fc-btn { font-size: 13px; min-height: 27px; }
.range-on { background: #fff; color: #09635b; font-weight: 650; }
.feed-scroll { white-space: nowrap; margin-top: 6px; border-bottom: 1px solid #f1f3f5; }
.feed-item { display: inline-flex; margin-right: 15px; padding: 0; }
</style>
