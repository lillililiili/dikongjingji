<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'

import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import LineIcon from '@/shared/ui/LineIcon.vue'

import { createKnowledgeEngagement } from '../../application/knowledge-engagement'
import { formatVideoCount } from '../../application/video-view'
import { createKnowledgeEngagementApi } from '../../data/knowledge-engagement-api'
import { buildContentArticleUrl } from '../../navigation/content-routes'

const props = defineProps<{ articleId: string; cityCode: string; visible: boolean }>()
const emit = defineEmits<{ missing: [] }>()
const { stats, saving, errorText, setVisible, refresh, toggleLike } = createKnowledgeEngagement({
  api: createKnowledgeEngagementApi(props.articleId, props.cityCode),
  getAccessToken: () => getBookingAuthContext().getAccessToken(),
  login: () => {
    const returnUrl = buildContentArticleUrl(props.articleId, props.cityCode)
    uni.redirectTo({ url: buildInspectionLoginUrl(returnUrl) })
  },
  notify: (title) => uni.showToast({ title, icon: 'none' }),
  onMissing: () => emit('missing'),
})

function syncVisibility(): void {
  setVisible(props.visible && (typeof document === 'undefined' || !document.hidden))
}

watch(() => props.visible, syncVisibility)
onMounted(() => {
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', syncVisibility)
  syncVisibility()
})
onBeforeUnmount(() => {
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', syncVisibility)
  setVisible(false)
})
</script>

<template>
  <view class="engagement">
    <text v-if="stats" data-testid="knowledge-readers">近7天 {{ formatVideoCount(stats.readerCount) }} 人读过</text>
    <button
      v-if="stats"
      role="button"
      class="engagement__like"
      :class="{ 'engagement__like--active': stats.liked }"
      :aria-label="stats.liked ? '取消点赞' : '点赞'"
      :aria-pressed="stats.liked"
      :disabled="saving"
      data-testid="knowledge-like"
      @click="toggleLike"
    >
      <LineIcon name="heart" :size="17" :color="stats.liked ? '#e83e55' : '#536178'" :fill="stats.liked ? '#e83e55' : undefined" />
      <text>{{ stats.liked ? '已赞' : '点赞' }} {{ formatVideoCount(stats.likeCount) }}</text>
    </button>
    <button
      v-if="errorText"
      role="button"
      class="engagement__retry"
      :disabled="saving"
      data-testid="knowledge-engagement-retry"
      @click="refresh()"
    >{{ errorText }}，点击重试</button>
  </view>
</template>

<style scoped>
.engagement {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  min-height: 44px;
  margin: -6px 0;
  font-size: 12px;
  color: #69788e;
}
.engagement__like,
.engagement__retry {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  margin: 0;
  padding: 0;
  gap: 5px;
  line-height: 1.5;
  background: transparent;
  font-size: 13px;
  color: #536178;
}
.engagement__like::after,
.engagement__retry::after { border: none; }
.engagement__like--active { color: #d52846; }
.engagement__retry { flex-basis: 100%; color: #a94c00; }
</style>
