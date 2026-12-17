<script setup lang="ts">
import { onLoad } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { knowledgeSubmissionApi } from '@/features/content/data/knowledge-submission-api'
import { videoSubmissionApi } from '@/features/content/data/video-submission-api-client'
import {
  CREATOR_KNOWLEDGE_WRITE_PATH,
  finishCreatorSubmission,
  openCreatorMineFromEditor,
} from '@/features/content/navigation/creator-stack-navigation'
import ContentUnavailable from '@/features/content/presentation/shared/ContentUnavailable.vue'
import KnowledgePublishPage from '@/features/content/presentation/publish/KnowledgePublishPage.vue'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { createSupportKey } from '@/features/support/application/chat-view'
import { useCurrentCityStore } from '@/shared/city/state/current-city'

// 发布本城知识。要登录；城市用发现页当前选的城市。
const PUBLISH_PATH = CREATOR_KNOWLEDGE_WRITE_PATH

const city = useCurrentCityStore()
const accessToken = ref<string | null>(null)
// 一次打开页面一把幂等键：网络抖动重试不会投两条。
const idempotencyKey = createSupportKey()

function cityCode(): string {
  return city.currentCity?.code ?? import.meta.env.VITE_INSPECTION_DEFAULT_CITY_CODE?.trim() ?? ''
}

function cityName(): string {
  return city.currentCity?.name ?? import.meta.env.VITE_INSPECTION_DEFAULT_CITY_NAME?.trim() ?? ''
}

function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  uni.switchTab({ url: '/pages/discover/index' })
}

function submitted(): void {
  finishCreatorSubmission({
    knowledge: true,
    toast: '知识已提交',
    fallbackToast: '知识已提交，请到“我的发布”查看',
  })
}

function mine(): void {
  openCreatorMineFromEditor(true)
}

onLoad(() => {
  accessToken.value = getBookingAuthContext().getAccessToken()
  if (!accessToken.value) uni.redirectTo({ url: buildInspectionLoginUrl(PUBLISH_PATH) })
})
</script>

<template>
  <KnowledgePublishPage
    v-if="CONTENT_PREVIEW_ENABLED && accessToken"
    :submit="knowledgeSubmissionApi.submit"
    :upload="videoSubmissionApi.upload"
    :access-token="accessToken"
    :city-code="cityCode()"
    :city-name="cityName()"
    :idempotency-key="idempotencyKey"
    @back="goBack"
    @submitted="submitted"
    @mine="mine"
  />
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
