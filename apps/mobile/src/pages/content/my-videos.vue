<script setup lang="ts">
import { onLoad, onReachBottom } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { videoSubmissionApi } from '@/features/content/data/video-submission-api-client'
import { knowledgeSubmissionApi } from '@/features/content/data/knowledge-submission-api'
import { buildContentArticleUrl, buildContentVideoUrl } from '@/features/content/navigation/content-routes'
import ContentUnavailable from '@/features/content/presentation/shared/ContentUnavailable.vue'
import MyVideoSubmissionsPage from '@/features/content/presentation/publish/MyVideoSubmissionsPage.vue'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'

const initialKnowledge = ref(false)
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

function openArticle(id: string, cityCode: string): void {
  uni.navigateTo({ url: buildContentArticleUrl(id, cityCode) })
}

function publish(knowledge: boolean): void {
  uni.navigateTo({ url: knowledge ? '/pages/content/write' : '/pages/content/publish' })
}

function openVideo(videoId: string, cityCode: string): void {
  uni.navigateTo({ url: buildContentVideoUrl(videoId, cityCode) })
}

onLoad((query) => {
  initialKnowledge.value = query?.type === 'knowledge'
  accessToken.value = getBookingAuthContext().getAccessToken()
  if (!accessToken.value) uni.redirectTo({ url: buildInspectionLoginUrl(initialKnowledge.value ? MINE_PATH + '?type=knowledge' : MINE_PATH) })
})

onReachBottom(() => list.value?.loadMore())
</script>

<template>
  <MyVideoSubmissionsPage
    v-if="CONTENT_PREVIEW_ENABLED && accessToken"
    ref="list"
    :api="videoSubmissionApi"
    :knowledge-api="knowledgeSubmissionApi"
    :initial-knowledge="initialKnowledge"
    @open-article="openArticle"
    :access-token="accessToken"
    @back="goBack"
    @publish="publish"
    @open-video="openVideo"
  />
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
