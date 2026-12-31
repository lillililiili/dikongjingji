<script setup lang="ts">
import { onHide, onLoad, onReachBottom, onShow } from '@dcloudio/uni-app'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { ref } from 'vue'

import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { openProfileEditor, useOwnProfile } from '@/features/content/application/own-profile'
import { videoSubmissionApi } from '@/features/content/data/video-submission-api-client'
import { knowledgeSubmissionApi } from '@/features/content/data/knowledge-submission-api'
import { buildContentArticleUrl, buildContentVideoUrl } from '@/features/content/navigation/content-routes'
import {
  consumeCreatorSubmission,
  creatorMineUrl,
  openCreatorEditorFromMine,
} from '@/features/content/navigation/creator-stack-navigation'
import ContentUnavailable from '@/features/content/presentation/shared/ContentUnavailable.vue'
import MyVideoSubmissionsPage from '@/features/content/presentation/publish/MyVideoSubmissionsPage.vue'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'

const currentCity = useCurrentCityStore()
const initialKnowledge = ref(false)
const profile = useOwnProfile()

const accessToken = ref<string | null>(null)
const list = ref<{ refresh(knowledge?: boolean): Promise<void>; loadMore(): void; pause(): void } | null>(null)
let refreshOnReturn = false

function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  uni.switchTab({ url: '/pages/discover/index' })
}

function openArticle(id: string, cityCode: string): void {
  const city = cityCode === 'ALL'
    ? currentCity.currentCity?.code || import.meta.env.VITE_INSPECTION_DEFAULT_CITY_CODE?.trim()
    : cityCode
  if (!city) {
    uni.showToast({ title: '请先选择所在城市', icon: 'none' })
    return
  }
  uni.navigateTo({ url: buildContentArticleUrl(id, city) })
}

function edit(mode: 'draftId' | 'revise', id: string): void {
  uni.navigateTo({ url: '/pages/content/write?' + mode + '=' + encodeURIComponent(id) })
}

function publish(knowledge: boolean): void {
  openCreatorEditorFromMine(knowledge)
}

function openVideo(videoId: string, cityCode: string): void {
  uni.navigateTo({ url: buildContentVideoUrl(videoId, cityCode) })
}

onLoad((query) => {
  initialKnowledge.value = query?.type === 'knowledge'
  accessToken.value = getBookingAuthContext().getAccessToken()
  if (!accessToken.value) uni.redirectTo({ url: buildInspectionLoginUrl(creatorMineUrl(initialKnowledge.value)) })
})

onHide(() => {
  list.value?.pause()
  refreshOnReturn = true
})

onShow(() => {
  const submitted = consumeCreatorSubmission()
  if (!refreshOnReturn && !submitted) return
  refreshOnReturn = false
  const latestToken = getBookingAuthContext().getAccessToken()
  accessToken.value = latestToken
  if (!latestToken) {
    uni.redirectTo({ url: buildInspectionLoginUrl(creatorMineUrl(submitted?.knowledge ?? initialKnowledge.value)) })
    return
  }
  if (submitted) {
    void list.value?.refresh(submitted.knowledge)
    uni.showToast({ title: submitted.toast, icon: 'none' })
    return
  }
  void list.value?.refresh()
})

onReachBottom(() => list.value?.loadMore())
</script>

<template>
  <MyVideoSubmissionsPage
    v-if="CONTENT_PREVIEW_ENABLED && accessToken"
    ref="list"
    :api="videoSubmissionApi"
    :profile="profile"
    @edit-profile="openProfileEditor"
    :knowledge-api="knowledgeSubmissionApi"
    :initial-knowledge="initialKnowledge"
    @edit="edit"
    @open-article="openArticle"
    :access-token="accessToken"
    @back="goBack"
    @publish="publish"
    @open-video="openVideo"
  />
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
