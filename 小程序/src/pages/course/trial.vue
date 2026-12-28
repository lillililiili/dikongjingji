<script setup lang="ts">
import { onLoad, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { EXPERIENCE_PREVIEW_ENABLED } from '@/features/experience/application/experience-preview'
import { experienceRecordApi } from '@/features/experience/data/experience-record-api-client'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { openHomeChannel } from '@/app-shell/navigation/home-entry'
import { COURSE_PREVIEW_ENABLED } from '@/features/course/application/course-preview'
import {
  buildCourseDetailUrl,
  buildCourseLearnUrl,
  parseTrialLessonId,
  parseTrialTarget,
} from '@/features/course/navigation/course-routes'
import { buildCashierUrl } from '@/features/trade/navigation/trade-routes'
import CourseUnavailable from '@/features/course/presentation/shared/CourseUnavailable.vue'
import CourseTrialPage from '@/features/course/presentation/trial/CourseTrialPage.vue'

const target = ref<{ courseId: string } | { experienceItemId: string } | null>(null)
const loaded = ref(false)
const initialLessonId = ref<string | null>(null)
const accessToken = ref<string | null>(null)
const refreshKey = ref(0)

let recording = false

async function recordExperiencePlay(experienceItemId: string | null): Promise<void> {
  if (!EXPERIENCE_PREVIEW_ENABLED || !experienceItemId || recording) return
  const token = getBookingAuthContext().getAccessToken()
  if (!token) return
  recording = true
  try {
    // The server reuses an active trial on subsequent plays.
    await experienceRecordApi.startTrial(token, experienceItemId)
  } catch {
    uni.showToast({ title: '试听记录未保存，重新播放可重试', icon: 'none' })
  } finally {
    recording = false
  }
}

function goBack(): void {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else if (target.value && 'courseId' in target.value) uni.redirectTo({ url: buildCourseDetailUrl(target.value.courseId) })
  else openHomeChannel('RECOMMEND')
}

function openBuy(courseId: string): void {
  uni.navigateTo({ url: buildCourseDetailUrl(courseId, { buy: true }) })
}

function openDetail(courseId: string): void {
  uni.navigateTo({ url: buildCourseDetailUrl(courseId) })
}

function openLearn(enrollmentId: string): void {
  uni.navigateTo({ url: buildCourseLearnUrl(enrollmentId) })
}

function openCashier(orderId: string): void {
  uni.navigateTo({ url: buildCashierUrl(orderId) })
}

onShow(() => {
  accessToken.value = getBookingAuthContext().getAccessToken()
  refreshKey.value += 1
})

onLoad((query) => {
  target.value = parseTrialTarget(query)
  initialLessonId.value = parseTrialLessonId(query)
  loaded.value = true
})
</script>

<template>
  <CourseTrialPage
    v-if="COURSE_PREVIEW_ENABLED && loaded"
    :target="target"
    :initial-lesson-id="initialLessonId"
    :access-token="accessToken"
    :refresh-key="refreshKey"
    @learn="openLearn"
    @pay="openCashier"
    @back="goBack"
    @buy="openBuy"
    @play="recordExperiencePlay"
    @detail="openDetail"
  />
  <CourseUnavailable v-else-if="!COURSE_PREVIEW_ENABLED" />
</template>
