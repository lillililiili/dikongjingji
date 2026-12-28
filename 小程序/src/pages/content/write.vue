<script setup lang="ts">
import { onLoad } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { usePublishCityPicker } from '@/features/content/application/use-publish-city-picker'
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
import CitySelectionSheet from '@/shared/city/presentation/CitySelectionSheet.vue'

// 发布本城资讯。要登录；默认取当前浏览城市，可在页面内切换发布城市。
const PUBLISH_PATH = CREATOR_KNOWLEDGE_WRITE_PATH

const cityPicker = usePublishCityPicker()
const accessToken = ref<string | null>(null)
// 一次打开页面一把幂等键：网络抖动重试不会投两条。
const idempotencyKey = createSupportKey()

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
    toast: '资讯已提交',
    fallbackToast: '资讯已提交，请到“我的发布”查看',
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
  <view v-if="CONTENT_PREVIEW_ENABLED && accessToken">
    <KnowledgePublishPage
      :submit="knowledgeSubmissionApi.submit"
      :upload="videoSubmissionApi.upload"
      :access-token="accessToken"
      :city-code="cityPicker.selectedCity.value?.code ?? ''"
      :city-name="cityPicker.selectedCity.value?.name ?? ''"
      :idempotency-key="idempotencyKey"
      @back="goBack"
      @submitted="submitted"
      @mine="mine"
      @pick-city="cityPicker.open"
    />
    <CitySelectionSheet
      v-if="cityPicker.isOpen.value"
      :directory="cityPicker.directory.value"
      :current-city="cityPicker.selectedCity.value"
      :located-city-name="cityPicker.locatedCityName()"
      :recent-cities="cityPicker.recentCities.value"
      :loading="cityPicker.isLoading.value"
      :error="cityPicker.error.value"
      :relocating="cityPicker.isRelocating.value"
      :location-denied="cityPicker.locationDenied.value"
      @close="cityPicker.close"
      @retry="cityPicker.loadDirectory"
      @relocate="cityPicker.relocate"
      @open-setting="cityPicker.openLocationSetting"
      @select="cityPicker.select"
    />
  </view>
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
