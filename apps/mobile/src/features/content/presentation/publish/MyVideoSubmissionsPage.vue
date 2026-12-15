<script setup lang="ts">
import { onMounted, ref } from 'vue'

import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'

import { SUBMISSION_STATUS_LABEL, SUBMISSION_STATUS_TONE, submissionNote } from '../../application/video-publish'
import type { VideoSubmission, VideoSubmissionApi } from '../../data/video-submission-api'

// 我的发布（1.6.0）：自己投的视频和审核结果；已发布的点开看；可以删掉（已发布的会从发现页撤下）。
const PAGE_SIZE = 20

const props = defineProps<{
  api: VideoSubmissionApi
  accessToken: string
}>()

const emit = defineEmits<{
  back: []
  publish: []
  openVideo: [videoId: string, cityCode: string]
}>()

const items = ref<VideoSubmission[]>([])
const page = ref(0)
const hasMore = ref(true)
const loading = ref(false)
const failed = ref(false)

async function load(reset = false): Promise<void> {
  if (loading.value || (!reset && !hasMore.value)) return
  loading.value = true
  failed.value = false
  try {
    const next = reset ? 1 : page.value + 1
    const result = await props.api.mine(next, PAGE_SIZE, props.accessToken)
    items.value = reset ? result.items : [...items.value, ...result.items]
    page.value = next
    hasMore.value = result.hasMore
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

function open(item: VideoSubmission): void {
  if (item.status === 'APPROVED' && item.videoId) emit('openVideo', item.videoId, item.cityCode)
}

function remove(item: VideoSubmission): void {
  uni.showModal({
    title: '删除这条视频？',
    content: item.status === 'APPROVED' ? '删除后发现页里也看不到了。' : '删除后就找不回来了。',
    confirmText: '删除',
    success: async ({ confirm }) => {
      if (!confirm) return
      try {
        await props.api.withdraw(item.submissionId, props.accessToken)
        items.value = items.value.filter((entry) => entry.submissionId !== item.submissionId)
        uni.showToast({ title: '已删除', icon: 'none' })
      } catch {
        uni.showToast({ title: '没删掉，请稍后再试', icon: 'none' })
      }
    },
  })
}

function minutes(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function day(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : `${date.getMonth() + 1}月${date.getDate()}日`
}

defineExpose({ refresh: () => load(true), loadMore: () => load() })

onMounted(() => load(true))
</script>

<template>
  <view class="mine" data-testid="my-videos">
    <AppPageHeader title="我的发布" test-id="my-videos" @back="emit('back')" />

    <view class="mine__list">
      <view
        v-for="item in items"
        :key="item.submissionId"
        class="mine__item"
        :data-testid="`my-videos-item-${item.submissionId}`"
        @click="open(item)"
      >
        <view class="mine__thumb">
          <image v-if="item.coverImage" class="mine__cover" :src="item.coverImage.url" mode="aspectFill" />
          <LineIcon v-else name="play" :size="24" color="#ffffff" />
          <text class="mine__duration">{{ minutes(item.durationSeconds) }}</text>
        </view>
        <view class="mine__text">
          <text class="mine__title">{{ item.title }}</text>
          <view class="mine__meta">
            <text :class="['mine__status', `mine__status--${SUBMISSION_STATUS_TONE[item.status]}`]">
              {{ SUBMISSION_STATUS_LABEL[item.status] }}
            </text>
            <text class="mine__date">{{ day(item.submittedAt) }}</text>
          </view>
          <text :class="['mine__note', { 'mine__note--bad': item.status === 'REJECTED' }]">
            {{ submissionNote(item.status, item.rejectReason) }}
          </text>
        </view>
        <button
          class="mine__delete"
          :data-testid="`my-videos-delete-${item.submissionId}`"
          aria-label="删除"
          @click.stop="remove(item)"
        >
          删除
        </button>
      </view>

      <view v-if="!loading && !failed && items.length === 0" class="mine__empty" data-testid="my-videos-empty">
        <text>还没发过视频</text>
        <button class="mine__go" @click="emit('publish')">去发布</button>
      </view>
      <view v-if="failed" class="mine__empty">
        <text>没加载出来</text>
        <button class="mine__go" @click="load(items.length === 0)">再试一次</button>
      </view>
      <text v-if="loading" class="mine__more">加载中…</text>
    </view>
  </view>
</template>

<style scoped>
.mine {
  min-height: 100vh;
  background: #f5f7fb;
}

.mine__list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 16px 24px;
}

.mine__item {
  display: flex;
  gap: 12px;
  padding: 10px;
  align-items: center;
  border-radius: 12px;
  background: #ffffff;
}

.mine__thumb {
  position: relative;
  display: flex;
  flex: none;
  width: 72px;
  height: 96px;
  overflow: hidden;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: #2b3240;
}

.mine__cover {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.mine__duration {
  position: absolute;
  right: 4px;
  bottom: 4px;
  color: #ffffff;
  font-size: 11px;
  text-shadow: 0 0 2px rgba(0, 0, 0, 0.6);
}

.mine__text {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 6px;
}

.mine__title {
  overflow: hidden;
  color: #202c42;
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.mine__meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mine__status {
  padding: 1px 8px;
  font-size: 12px;
  border-radius: 10px;
}

.mine__status--waiting { color: #b26a00; background: #fff4e0; }
.mine__status--ok { color: #1a7f4b; background: #e6f6ee; }
.mine__status--bad { color: #c62828; background: #fdecec; }
.mine__status--muted { color: #5b6475; background: #eef0f4; }

.mine__date {
  color: #8a929b;
  font-size: 12px;
}

.mine__note {
  color: #8a929b;
  font-size: 12px;
  line-height: 17px;
}

.mine__note--bad {
  color: #c62828;
}

.mine__delete::after,
.mine__go::after {
  border: none;
}

.mine__delete {
  flex: none;
  padding: 0 10px;
  color: #5b6475;
  font-size: 13px;
  line-height: 32px;
  background: transparent;
}

.mine__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 60px 0;
  color: #8a929b;
  font-size: 14px;
}

.mine__go {
  padding: 0 20px;
  color: #ffffff;
  font-size: 14px;
  line-height: 36px;
  border-radius: 18px;
  background: #3b6cf6;
}

.mine__more {
  color: #8a929b;
  font-size: 12px;
  text-align: center;
}
</style>
