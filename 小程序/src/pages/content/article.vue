<script setup lang="ts">
import { onHide, onLoad, onShareAppMessage, onShareTimeline, onShow } from '@dcloudio/uni-app'
import { resolveMpPageShare, resolveMpTimelineShare } from '@/shared/platform/share'
import { ref } from 'vue'

import { openContentOrAuthorPage } from '@/app-shell/navigation/content-stack-navigation'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { parseContentArticleTarget } from '@/features/content/navigation/content-routes'
import { openContentDiscover } from '@/features/content/navigation/open-content-discover'
import ContentArticlePage from '@/features/content/presentation/article/ContentArticlePage.vue'
import ContentUnavailable from '@/features/content/presentation/shared/ContentUnavailable.vue'
import { openSupportChat } from '@/features/support/application/support-entry'
import type { SupportTarget } from '@/features/support/navigation/support-routes'

const target = ref<{ articleId: string; cityCode: string } | null>(null)
const detail = ref<{ refresh(): Promise<void> } | null>(null)
const pageVisible = ref(false)
let refreshOnReturn = false

onShow(() => {
  pageVisible.value = true
  if (!refreshOnReturn) return
  refreshOnReturn = false
  void detail.value?.refresh()
})

onHide(() => {
  pageVisible.value = false
  refreshOnReturn = true
})

// Back goes where the user came from; opened on its own (a shared link), back is 发现.
function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  void openContentDiscover(target.value?.cityCode)
}

function browse(): void {
  goBack()
}

function open(url: string): void {
  openContentOrAuthorPage(url)
}

// 咨询服务商 / 咨询商家 (step G1): the conversation with the author's organization.
function consult(supportTarget: SupportTarget): void {
  openSupportChat(supportTarget)
}

onLoad((query) => {
  target.value = parseContentArticleTarget(query as Record<string, unknown> | undefined)
})

// #ifdef MP-WEIXIN
onShareAppMessage(() => {
  const cur = target.value
  const qs = cur
    ? `articleId=${encodeURIComponent(cur.articleId)}${cur.cityCode ? `&cityCode=${encodeURIComponent(cur.cityCode)}` : ''}`
    : ''
  return resolveMpPageShare('/pages/content/article', {
    title: '百工智汇 · 精选图文',
    path: qs ? `/pages/content/article?${qs}` : '/pages/discover/index',
  })
})
onShareTimeline(() => {
  const cur = target.value
  const qs = cur
    ? `articleId=${encodeURIComponent(cur.articleId)}${cur.cityCode ? `&cityCode=${encodeURIComponent(cur.cityCode)}` : ''}`
    : ''
  return resolveMpTimelineShare('/pages/content/article', {
    title: '百工智汇 · 精选图文',
    query: qs || undefined,
  })
})
// #endif
</script>

<template>
  <ContentArticlePage
    v-if="CONTENT_PREVIEW_ENABLED && target"
    ref="detail"
    :article-id="target.articleId"
    :city-code="target.cityCode"
    :page-visible="pageVisible"
    @back="goBack"
    @browse="browse"
    @open="open"
    @consult="consult"
  />
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
