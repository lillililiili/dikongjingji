<script setup lang="ts">
import { onMounted, ref } from 'vue'

import { platformCityApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { newsLabel } from '../../application/content-view'
import type { KnowledgeSubmission } from '../../data/knowledge-submission-api'
import CreatorHeader from './CreatorHeader.vue'

const props = defineProps<{ draft: NonNullable<KnowledgeSubmission['preview']> }>()
const emit = defineEmits<{ back: [] }>()
const city = useCurrentCityStore().currentCity
const code = props.draft.cityCode
const region = ref(code === 'ALL' ? '全国' : city?.code === code ? city.name : '')

onMounted(async () => {
  if (region.value) return
  try {
    const directory = await platformCityApi.load()
    const cities = directory.openCities ?? directory.provinces.flatMap(p => p.cities)
    region.value = cities.find(c => c.code === code)?.name ?? ''
  } catch { /* 城市目录暂不可用时，仍能查看自己的投稿。 */ }
})
</script>

<template>
  <view class="pending" role="dialog" aria-modal="true" aria-label="查看投稿" data-testid="knowledge-pending">
    <CreatorHeader title="查看投稿" test-id="knowledge-pending" @back="emit('back')" />
    <scroll-view scroll-y class="pending__scroll">
      <view class="pending__paper">
        <text class="pending__title">{{ draft.title }}</text>
        <view class="pending__meta">
          <text class="pending__status">审核中</text>
          <text>{{ newsLabel(draft.category) }} · {{ region || '指定城市' }}</text>
          <text v-if="draft.source">{{ draft.source === 'LICENSED' ? '授权转载' : '用户原创' }}</text>
          <text v-if="draft.aiGenerated">含 AI 生成内容</text>
        </view>
        <text v-if="draft.originalAuthor" class="pending__author">原作者 {{ draft.originalAuthor }}</text>
        <text v-else-if="draft.authorName" class="pending__author">{{ draft.authorName }}</text>
        <text class="pending__body" data-testid="knowledge-pending-body">{{ draft.body }}</text>
      </view>
    </scroll-view>
  </view>
</template>

<style scoped>
.pending {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  background: #fff;
  color: #21242c;
}
.pending__scroll { flex: 1; height: 0; min-height: 0; overscroll-behavior: contain; }
.pending__paper { padding: 12px 4.5vw calc(32px + env(safe-area-inset-bottom)); overflow-wrap: anywhere; }
.pending__title { display: block; font-size: 20px; font-weight: 650; line-height: 1.42; }
.pending__meta, .pending__author { font-size: 13px; line-height: 1.6; color: #626875; }
.pending__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin-top: 12px; }
.pending__status { padding: 2px 7px; border-radius: 5px; color: #aa4900; background: #fff1e5; font-size: 12px; }
.pending__author { display: block; margin-top: 8px; }
.pending__body { display: block; margin-top: 18px; white-space: pre-wrap; line-height: 1.8; font-size: 16px; }
</style>
