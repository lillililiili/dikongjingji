<script setup lang="ts">
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { ACTIVITY_PREVIEW_ENABLED } from '@/features/activity/application/activity-preview'
import ActivityUnavailable from '@/features/activity/presentation/shared/ActivityUnavailable.vue'
import ActivityDetailPage from '@/features/activity/presentation/detail/ActivityDetailPage.vue'
import { resolveMpPageShare, resolveMpTimelineShare } from '@/shared/platform/share'

let activityId = ''
onLoad((query) => {
  activityId = typeof query?.activityId === 'string' ? query.activityId : ''
})

// #ifdef MP-WEIXIN
onShareAppMessage(() => resolveMpPageShare('/pages/activity/detail', {
  title: '汇智地空 · 赛事研学活动',
  path: activityId ? `/pages/activity/detail?activityId=${encodeURIComponent(activityId)}` : '/pages/home/index',
}))
onShareTimeline(() => resolveMpTimelineShare('/pages/activity/detail', {
  title: '汇智地空 · 赛事研学活动',
  query: activityId ? `activityId=${encodeURIComponent(activityId)}` : undefined,
}))
// #endif
</script>

<template>
  <ActivityDetailPage v-if="ACTIVITY_PREVIEW_ENABLED" />
  <ActivityUnavailable v-else />
</template>
