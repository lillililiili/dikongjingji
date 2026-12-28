<script setup lang="ts">
import { onHide, onLoad, onReachBottom, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { openContentOrAuthorPage } from '@/app-shell/navigation/content-stack-navigation'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { contentApi } from '@/features/content/data/content-api-client'
import { buildContentVideoUrl, parseContentVideoTarget } from '@/features/content/navigation/content-routes'
import ContentUnavailable from '@/features/content/presentation/shared/ContentUnavailable.vue'
import VideoAuthorPage from '@/features/content/presentation/video/VideoAuthorPage.vue'

const target = ref<ReturnType<typeof parseContentVideoTarget> | null>(null)
const author = ref<{ load(reset?: boolean): Promise<void> } | null>(null)
let refreshOnReturn = false

function back(): void {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else uni.switchTab({ url: '/pages/discover/index' })
}

function open(videoId: string): void {
  if (target.value) openContentOrAuthorPage(buildContentVideoUrl(videoId, target.value.cityCode))
}

onLoad((query) => { target.value = parseContentVideoTarget(query) })
onReachBottom(() => { void author.value?.load() })
onHide(() => { refreshOnReturn = true })
onShow(() => {
  if (refreshOnReturn) void author.value?.load(true)
  refreshOnReturn = false
})
</script>

<template>
  <VideoAuthorPage
    v-if="CONTENT_PREVIEW_ENABLED && target"
    ref="author"
    :api="contentApi"
    :video-id="target.videoId"
    :city-code="target.cityCode"
    @back="back"
    @open="open"
  />
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
