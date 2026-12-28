<script setup lang="ts">
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { EXPERIENCE_PREVIEW_ENABLED } from '@/features/experience/application/experience-preview'
import VenueBookingUnavailable from '@/features/experience/presentation/shared/VenueBookingUnavailable.vue'
import VenueDetailPage from '@/features/experience/presentation/venue/VenueDetailPage.vue'
import { resolveMpPageShare, resolveMpTimelineShare } from '@/shared/platform/share'

let venueId = ''
onLoad((query) => {
  venueId = typeof query?.venueId === 'string' ? query.venueId : ''
})

// #ifdef MP-WEIXIN
onShareAppMessage(() => resolveMpPageShare('/pages/venue/detail', {
  title: '百工智汇 · 线下场馆体验',
  path: venueId ? `/pages/venue/detail?venueId=${encodeURIComponent(venueId)}` : '/pages/home/index',
}))
onShareTimeline(() => resolveMpTimelineShare('/pages/venue/detail', {
  title: '百工智汇 · 线下场馆体验',
  query: venueId ? `venueId=${encodeURIComponent(venueId)}` : undefined,
}))
// #endif
</script>

<template>
  <VenueDetailPage v-if="EXPERIENCE_PREVIEW_ENABLED" />
  <VenueBookingUnavailable v-else />
</template>
