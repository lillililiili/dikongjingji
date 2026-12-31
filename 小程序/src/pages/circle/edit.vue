<script setup lang="ts">
import { ref } from 'vue'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { preview, kinds, draftPost, hint } from '@/features/circle/preview'
import { useCirclePage } from '@/features/circle/use-circle-page'
useCirclePage()
const city = useCurrentCityStore().currentCity?.name.replace(/市$/, '') || '全国'
const kind = ref(kinds[0])
const title = ref('')
const body = ref('')
const image = ref('')
const workTime = ref('')
const budget = ref('')
const saved = ref('')
function choose() {
  uni.chooseImage({ count: 1, sizeType: ['compressed'], success: res => { image.value = res.tempFilePaths[0] } })
}
function save() {
  if (saved.value) return
  const project = ['找飞手', '找项目'].includes(kind.value)
  const id = draftPost({ title: title.value.trim(), body: body.value.trim(), kind: kind.value, city, image: image.value,
    workTime: project ? workTime.value : '', budget: project ? budget.value : '' })
  if (!id) return hint('请填写标题和正文')
  saved.value = id
  uni.redirectTo({ url: '/pages/circle/post?id=' + id, fail: () => { saved.value = '' } })
}
</script>
<template>
  <view v-if="preview" class="fc">
    <view class="fc-preview">仅在本次预览中保存，不会公开发布</view>
    <view class="fc-panel">
      <view class="fc-row"><text class="fc-name">选择分类</text><text class="fc-note">{{ city }}</text></view>
      <view class="category-grid">
        <button v-for="item in kinds" :key="item" class="fc-btn category" :class="kind === item ? 'fc-primary' : 'fc-outline'" @tap="kind = item">{{ item }}</button>
      </view>
      <input v-model="title" class="fc-input" placeholder="给帖子起个标题" :maxlength="40" />
      <textarea v-model="body" class="fc-area" placeholder="分享飞行经历、作品或具体需求" :maxlength="800" />
      <template v-if="kind === '找飞手' || kind === '找项目'">
        <input v-model="workTime" class="fc-input" placeholder="作业时间或可约档期" :maxlength="36" />
        <input v-model="budget" class="fc-input" placeholder="预算或报价方式" :maxlength="30" />
      </template>
      <image v-if="image" class="fc-cover" :src="image" mode="aspectFill" />
      <button class="fc-btn fc-outline" @tap="image ? image = '' : choose()">{{ image ? '移除图片' : '＋ 添加图片' }}</button>
      <button class="fc-btn fc-primary fc-wide" @tap="save">保存并预览</button>
    </view>
  </view>
</template>
<style scoped>
@import '@/features/circle/circle.css';
.category-grid { display: grid; grid-template-columns: repeat(4,1fr); gap: 6px; margin: 16px 0; }
.category { font-size: 13px; padding: 0; }
</style>
