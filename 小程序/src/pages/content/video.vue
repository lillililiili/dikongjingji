<script setup lang="ts">
import { onHide, onLoad, onShareAppMessage, onShareTimeline, onShow } from '@dcloudio/uni-app'
import { resolveMpPageShare, resolveMpTimelineShare } from '@/shared/platform/share'
import { ref } from 'vue'

import { openContentOrAuthorPage, type StackPageEntry } from '@/app-shell/navigation/content-stack-navigation'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { contentVideoApi } from '@/features/content/data/content-video-api-client'
import {
  CONTENT_VIDEO_FEED_PATH,
  buildContentVideoFeedUrl,
  buildContentVideoUrl,
  parseContentVideoTarget,
} from '@/features/content/navigation/content-routes'
import ContentUnavailable from '@/features/content/presentation/shared/ContentUnavailable.vue'
import ContentVideoPage from '@/features/content/presentation/video/ContentVideoPage.vue'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'

// A video's detail (board ContentVideo, 1.2.0), preview builds only. Reached from the stream's
// caption and from shared links.
const DISCOVER_PATH = '/pages/discover/index'

const target = ref<{ videoId: string; cityCode: string } | null>(null)
const accessToken = ref<string | null>(null)
const detail = ref<{ refresh(token?: string | null): Promise<void>; pause?(): void } | null>(null)
let refreshOnReturn = false

function decodeValue(raw: string): string {
  try {
    return decodeURIComponent(raw).trim()
  } catch {
    return raw.trim()
  }
}

function isPreviousSameCityVideoFeed(cityCode: string): boolean {
  const pages = getCurrentPages() as StackPageEntry[]
  if (pages.length < 2) return false
  const prev = pages[pages.length - 2]
  const fullPath = prev?.$page?.fullPath ?? prev?.$route?.fullPath
  if (typeof fullPath === 'string' && fullPath.trim()) {
    const [rawPath, search = ''] = fullPath.trim().split('?')
    const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`
    if (path !== CONTENT_VIDEO_FEED_PATH) return false
    for (const pair of search.split('&')) {
      const eq = pair.indexOf('=')
      const key = eq >= 0 ? pair.slice(0, eq) : pair
      if (key === 'cityCode') {
        const prevCity = decodeValue(eq >= 0 ? pair.slice(eq + 1) : '')
        return !prevCity || prevCity === cityCode
      }
    }
    return true
  }
  const route = prev?.route?.replace(/^\/+/, '')
  if (`/${route ?? ''}` !== CONTENT_VIDEO_FEED_PATH) return false
  const rawCity = (prev?.options ?? prev?.$page?.options)?.cityCode
  if (typeof rawCity !== 'string') return true
  const prevCity = decodeValue(rawCity)
  return !prevCity || prevCity === cityCode
}

function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  uni.switchTab({ url: DISCOVER_PATH })
}

function browse(): void {
  uni.switchTab({ url: DISCOVER_PATH })
}

function open(url: string): void {
  openContentOrAuthorPage(url)
}

// 点赞 needs a login; the login page comes back here.
function login(): void {
  if (!target.value) return
  uni.redirectTo({ url: buildInspectionLoginUrl(buildContentVideoUrl(target.value.videoId, target.value.cityCode)) })
}

function stream(videoId: string): void {
  if (!target.value) return
  if (isPreviousSameCityVideoFeed(target.value.cityCode)) {
    uni.navigateBack()
    return
  }
  openContentOrAuthorPage(buildContentVideoFeedUrl(target.value.cityCode, videoId))
}

onLoad((query) => {
  accessToken.value = getBookingAuthContext().getAccessToken()
  target.value = parseContentVideoTarget(query as Record<string, unknown> | undefined)
})

// #ifdef MP-WEIXIN
onShareAppMessage(() => {
  const cur = target.value
  return resolveMpPageShare('/pages/content/video', {
    title: '汇智地空 · 精彩视频',
    path: cur ? buildContentVideoUrl(cur.videoId, cur.cityCode) : '/pages/discover/index',
  })
})
onShareTimeline(() => {
  const cur = target.value
  const qs = cur
    ? `videoId=${encodeURIComponent(cur.videoId)}${cur.cityCode ? `&cityCode=${encodeURIComponent(cur.cityCode)}` : ''}`
    : ''
  return resolveMpTimelineShare('/pages/content/video', {
    title: '汇智地空 · 精彩视频',
    query: qs || undefined,
  })
})
// #endif

onHide(() => {
  refreshOnReturn = true
  detail.value?.pause?.()
})

onShow(() => {
  accessToken.value = getBookingAuthContext().getAccessToken()
  if (!refreshOnReturn) return
  refreshOnReturn = false
  void detail.value?.refresh(accessToken.value)
})
</script>

<template>
  <ContentVideoPage
    v-if="CONTENT_PREVIEW_ENABLED && target"
    ref="detail"
    :video-id="target.videoId"
    :city-code="target.cityCode"
    :api="contentVideoApi"
    :access-token="accessToken"
    @back="goBack"
    @browse="browse"
    @open="open"
    @login="login"
    @stream="stream"
  />
  <ContentUnavailable v-else-if="!CONTENT_PREVIEW_ENABLED" />
</template>
