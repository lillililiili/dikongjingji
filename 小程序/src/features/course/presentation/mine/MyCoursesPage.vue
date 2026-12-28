<script setup lang="ts">
import { ref, watch } from 'vue'

import { ApiRequestError } from '@/shared/http/public-api-request'
import { createPagedListLoader, emptyPagedList } from '@/shared/list/paged-list-loader'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'

import { courseAccessLabel, courseLearningAction, formatCourseDate, formatResume, progressSegments } from '../../application/course-format'
import { courseApi } from '../../data/course-api-client'
import {
  COURSE_PAGE_SIZE,
  type CourseEnrollmentBucket,
  type CourseEnrollmentCard,
} from '../../domain/course'

// 我的课程 (board MyCourses): open courses with their progress.
// Expired courses stay in 全部 with their own label.
const props = defineProps<{
  accessToken: string | null
  refreshKey: number
  initialBucket: CourseEnrollmentBucket
}>()

const emit = defineEmits<{
  back: []
  login: []
  learn: [enrollmentId: string, lessonId: string | null]
}>()

const CHIPS: readonly { bucket: CourseEnrollmentBucket; label: string }[] = [
  { bucket: 'ALL', label: '全部' },
  { bucket: 'LEARNING', label: '学习中' },
  { bucket: 'FINISHED', label: '已学完' },
]

const bucket = ref<CourseEnrollmentBucket>(props.initialBucket)
const list = ref(emptyPagedList<CourseEnrollmentCard>())
type CourseQuery = { token: string; bucket: CourseEnrollmentBucket; refreshKey: number }
const loader = createPagedListLoader<CourseQuery, CourseEnrollmentCard>({
  async loadPage(query, page, size) {
    try {
      return await courseApi.loadEnrollments(query.token, query.bucket, page, size)
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401 && query.token === props.accessToken
        && query.bucket === bucket.value && query.refreshKey === props.refreshKey) emit('login')
      throw error
    }
  },
  getState: () => list.value,
  setState: (state) => { list.value = state },
  keyOf: (card) => card.enrollmentId,
  pageSize: COURSE_PAGE_SIZE,
})

function load(): void {
  if (!props.accessToken) {
    emit('login')
    return
  }
  void loader.reload({ token: props.accessToken, bucket: bucket.value, refreshKey: props.refreshKey })
}

function loadMore(): void {
  if (!list.value.loadMoreFailed) void loader.loadMore()
}

function sourceLine(card: CourseEnrollmentCard): string {
  if (card.bundle) return `来源：${card.bundle.productName} · ${card.bundle.skuName.replace(/（.*）$/, '')}`
  if (!card.expiresAt) return card.status === 'ACTIVE' ? '长期有效' : ''
  return `${card.status === 'EXPIRED' ? '到期日' : '有效期至'} ${formatCourseDate(card.expiresAt)}`
}

watch([bucket, () => props.accessToken, () => props.refreshKey], load, { immediate: true })
</script>

<template>
  <view class="my-courses" data-testid="my-courses">
    <AppPageHeader title="我的课程" test-id="my-courses-header" @back="emit('back')" />
    <view class="my-courses__chips" role="group" aria-label="按学习状态筛选">
      <button
        v-for="chip in CHIPS"
        :key="chip.bucket"
        :class="['my-courses__chip', { 'my-courses__chip--on': chip.bucket === bucket }]"
        :aria-pressed="chip.bucket === bucket"
        :data-testid="`my-courses-bucket-${chip.bucket.toLowerCase()}`"
        @click="bucket = chip.bucket"
      >
        {{ chip.label }}
      </button>
    </view>

    <scroll-view class="my-courses__scroll" scroll-y @scrolltolower="loadMore">
      <view class="my-courses__list">
        <view v-if="list.status === 'loading'" class="my-courses__empty"><text>正在加载…</text></view>
        <view v-else-if="list.status === 'error'" class="my-courses__empty" data-testid="my-courses-error">
          <text>加载失败</text>
          <button class="my-courses__retry" @click="load">重新加载</button>
        </view>

        <template v-else>
          <button
            v-for="card in list.items"
            :key="card.enrollmentId"
            class="my-courses__card"
            :data-testid="`my-course-${card.courseId}`"
            :data-status="card.status"
            @click="emit('learn', card.enrollmentId, card.resume?.lessonId ?? null)"
          >
            <view class="my-courses__top">
              <image v-if="card.coverImage?.url" class="my-courses__cover" :src="card.coverImage?.url ?? ''" mode="aspectFill" :alt="card.title" lazy-load />
              <view v-else class="my-courses__cover"><LineIcon name="book" :size="28" color="#8796ac" /></view>
              <view class="my-courses__copy">
                <view class="my-courses__tag-row">
                  <text :class="['my-courses__tag', card.source === 'BUNDLE' ? 'my-courses__tag--bundle' : 'my-courses__tag--paid']">
                    {{ courseAccessLabel(card) }}
                  </text>
                  <text class="my-courses__lessons">{{ card.lessonCount }} 课时</text>
                </view>
                <text class="my-courses__title">{{ card.title }}</text>
                <text class="my-courses__source">{{ sourceLine(card) }}</text>
              </view>
            </view>
            <view class="my-courses__progress">
              <text class="my-courses__progress-text">已学 {{ card.completedCount }} / {{ card.lessonCount }} 课时</text>
              <view
                class="my-courses__bar"
                role="progressbar"
                aria-label="学习进度"
                :aria-valuemax="card.lessonCount"
                :aria-valuenow="card.completedCount"
                :style="{ gridTemplateColumns: `repeat(${Math.max(card.lessonCount, 1)}, minmax(0, 1fr))` }"
              >
                <text
                  v-for="(lit, index) in progressSegments(card.lessonCount, card.completedCount)"
                  :key="index"
                  :class="['my-courses__seg', { 'my-courses__seg--on': lit }]"
                />
              </view>
            </view>
            <view class="my-courses__foot">
              <text class="my-courses__next">{{ formatResume(card.resume) }}</text>
              <text :class="['my-courses__go', { 'my-courses__go--off': card.status === 'EXPIRED' }]">
                {{ courseLearningAction(card) }}
              </text>
            </view>
          </button>

          <view v-if="!list.items.length" class="my-courses__empty" data-testid="my-courses-empty">
            <LineIcon name="book" :size="32" :stroke-width="1.6" color="#c9d3e1" />
            <text>{{ bucket === 'FINISHED' ? '还没有学完的课程' : bucket === 'LEARNING' ? '没有正在学的课程' : '还没有开通课程' }}</text>
          </view>
          <text v-else-if="list.loadingMore" class="my-courses__more" role="status">正在加载更多课程…</text>
          <button v-else-if="list.hasMore" class="my-courses__more" data-testid="my-courses-more" @click="loader.loadMore()">
            {{ list.loadMoreFailed ? '加载失败，点击重试' : '加载更多课程' }}
          </button>
        </template>
      </view>
    </scroll-view>
  </view>
</template>

<style scoped>
/* Sizes and colours follow the board MyCourses (390 wide). */
button {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: 1.3;
  text-align: left;
}

button::after {
  border: 0;
}

.my-courses {
  display: flex;
  height: 100vh;
  flex-direction: column;
  background: #f5f7fc;
  color: #202c42;
}

.my-courses__chips {
  display: flex;
  padding: 0 16px 12px;
  gap: 8px;
  background: #ffffff;
}

.my-courses__chip {
  display: flex;
  height: 36px;
  padding: 0 16px;
  align-items: center;
  border: 1px solid #eef2f8;
  border-radius: 999px;
  color: #202c42;
  background: #eef2f8;
  font-size: 13px;
  line-height: 18px;
  white-space: nowrap;
  box-sizing: border-box;
}

.my-courses__chip--on {
  border-color: #ffd8b8;
  color: #ba470b;
  background: #fff0e3;
  font-weight: 500;
}

.my-courses__scroll {
  min-height: 0;
  flex: 1 1 auto;
}

.my-courses__list {
  display: flex;
  padding: 12px 12px calc(16px + env(safe-area-inset-bottom));
  flex-direction: column;
  gap: 10px;
}

.my-courses__card {
  display: flex;
  overflow-wrap: anywhere;
  padding: 12px;
  flex-direction: column;
  gap: 10px;
  border-radius: 14px;
  background: #ffffff;
}

.my-courses__top {
  display: flex;
  gap: 12px;
}

.my-courses__cover {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32%;
  max-width: 120px;
  height: 70px;
  flex-shrink: 0;
  border-radius: 10px;
  background: #eef2f8;
}

.my-courses__copy {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 4px;
}

.my-courses__tag-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.my-courses__tag {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
}

.my-courses__tag--bundle {
  color: #147453;
  background: #e6f7ee;
}

.my-courses__tag--paid {
  color: #ba470b;
  background: #fff0e3;
}

.my-courses__lessons {
  margin-left: auto;
  color: #627187;
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
}

.my-courses__title {
  font-size: 15px;
  font-weight: 700;
  line-height: 21px;
}

.my-courses__source {
  min-width: 0;
  color: #536178;
  font-size: 12px;
  line-height: 17px;
}

.my-courses__progress {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.my-courses__progress-text {
  font-size: 13px;
  line-height: 18px;
}

.my-courses__bar {
  display: grid;
  gap: 3px;
}

.my-courses__seg {
  height: 5px;
  border-radius: 3px;
  background: #e5ebf3;
}

.my-courses__seg--on {
  background: #ff6a00;
}

.my-courses__foot {
  display: flex;
  align-items: center;
  gap: 12px;
}

.my-courses__next {
  min-width: 0;
  flex: 1 1 auto;
  color: #536178;
  font-size: 13px;
  line-height: 18px;
}

.my-courses__go {
  display: flex;
  height: 38px;
  padding: 0 16px;
  flex-shrink: 0;
  align-items: center;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
}

.my-courses__go--off {
  color: #536178;
  background: #eef2f8;
}

.my-courses__more {
  display: flex;
  min-height: 44px;
  align-items: center;
  justify-content: center;
  color: #52627a;
  font-size: 14px;
}

.my-courses__empty {
  display: flex;
  height: 160px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: 14px;
  color: #738096;
  background: #ffffff;
  font-size: 14px;
}

.my-courses__retry {
  min-height: 44px;
  color: #ba470b;
}
</style>
