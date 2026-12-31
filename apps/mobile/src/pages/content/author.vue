<script setup lang="ts">
import { onHide, onLoad, onReachBottom, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { openContentOrAuthorPage } from '@/app-shell/navigation/content-stack-navigation'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { contentApi } from '@/features/content/data/content-api-client'
import type { Target, Work } from '@/features/content/data/social-api'
import PersonalAuthorPage from '@/features/content/presentation/video/PersonalAuthorPage.vue'
import { buildContentArticleUrl, buildContentVideoUrl, parseContentArticleTarget, parseContentVideoTarget } from '@/features/content/navigation/content-routes'
import ContentUnavailable from '@/features/content/presentation/shared/ContentUnavailable.vue'
import VideoAuthorPage from '@/features/content/presentation/video/VideoAuthorPage.vue'

const personal = ref<Target | null>(null)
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

function openWork(work: Work) {
  if (!personal.value) return
  const build = work.kind === 'VIDEO' ? buildContentVideoUrl : buildContentArticleUrl
  openContentOrAuthorPage(build(work.articleId, work.cityCode || personal.value.cityCode))
}

onLoad((query) => {
  if (query?.articleId) personal.value = parseContentArticleTarget(query)
  else target.value = parseContentVideoTarget(query)
})
onReachBottom(() => { void author.value?.load() })
onHide(() => { refreshOnReturn = true })
onShow(() => {
  if (refreshOnReturn) void author.value?.load(true)
  refreshOnReturn = false
})
</script>

<template>
  <PersonalAuthorPage
    v-if="CONTENT_PREVIEW_ENABLED && personal"
    ref="author"
    :target="personal"
    @back="back"
    @open="openWork"
  />
  <VideoAuthorPage
    v-else-if="CONTENT_PREVIEW_ENABLED && target"
    ref="author"
    :api="contentApi"
    :video-id="target.videoId"
    :city-code="target.cityCode"
    @back="back"
    @open="open"
  />
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
