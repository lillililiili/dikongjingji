<script setup lang="ts">
import { onBackPress, onLoad } from '@dcloudio/uni-app'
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

const draftId = ref('')
const reviseId = ref('')
const editor = ref<{ leave(): void } | null>(null)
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

function submitted(saved: boolean): void {
  finishCreatorSubmission({
    knowledge: true,
    toast: saved ? '草稿已保存' : '资讯已提交审核',
    fallbackToast: '请到“我的发布”查看',
  })
}

function mine(): void {
  openCreatorMineFromEditor(true)
}

onBackPress((event) => {
  if (event.from === 'navigateBack' || !editor.value) return false
  editor.value.leave()
  return true
})

onLoad((query) => {
  draftId.value = query?.draftId || ''
  reviseId.value = query?.revise || ''
  accessToken.value = getBookingAuthContext().getAccessToken()
  if (!accessToken.value) uni.redirectTo({ url: buildInspectionLoginUrl(PUBLISH_PATH) })
})
</script>

<template>
  <KnowledgePublishPage
    v-if="CONTENT_PREVIEW_ENABLED && accessToken"
    ref="editor"
    :api="knowledgeSubmissionApi"
    :draft-id="draftId"
    :revise-id="reviseId"
    :upload="videoSubmissionApi.upload"
    :access-token="accessToken"
    :city-code="cityCode()"
    :city-name="cityName()"
    :idempotency-key="draftId || idempotencyKey"
    @back="goBack"
    @submitted="submitted"
    @mine="mine"
  />
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
