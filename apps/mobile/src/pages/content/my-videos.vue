<script setup lang="ts">
import { onLoad, onReachBottom } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { videoSubmissionApi } from '@/features/content/data/video-submission-api-client'
import { buildContentVideoUrl } from '@/features/content/navigation/content-routes'
import ContentUnavailable from '@/features/content/presentation/shared/ContentUnavailable.vue'
import MyVideoSubmissionsPage from '@/features/content/presentation/publish/MyVideoSubmissionsPage.vue'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'

// 我的发布（1.6.0）：自己投的视频和审核结果。要登录。
const MINE_PATH = '/pages/content/my-videos'

const accessToken = ref<string | null>(null)
const list = ref<{ loadMore(): void } | null>(null)

function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  uni.switchTab({ url: '/pages/discover/index' })
}

function publish(): void {
  uni.navigateTo({ url: '/pages/content/publish' })
}

function openVideo(videoId: string, cityCode: string): void {
  uni.navigateTo({ url: buildContentVideoUrl(videoId, cityCode) })
}

onLoad(() => {
  accessToken.value = getBookingAuthContext().getAccessToken()
  if (!accessToken.value) uni.redirectTo({ url: buildInspectionLoginUrl(MINE_PATH) })
})

onReachBottom(() => list.value?.loadMore())
</script>

<template>
  <MyVideoSubmissionsPage
    v-if="CONTENT_PREVIEW_ENABLED && accessToken"
    ref="list"
    :api="videoSubmissionApi"
    :access-token="accessToken"
    @back="goBack"
    @publish="publish"
    @open-video="openVideo"
  />
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
