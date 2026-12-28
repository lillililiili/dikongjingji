<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { clearMpPageShare, setMpPageShare } from '@/shared/platform/share'
import { recordBrowseHistory } from '@/shared/platform/browse-history'

import { openSupportChat } from '@/features/support/application/support-entry'
import { ApiRequestError } from '@/shared/http/public-api-request'
import ShareSheet from '@/shared/share/ShareSheet.vue'
import type { ShareTarget } from '@/shared/share/share-link'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { mpFixedCapsuleTopStyle } from '@/shared/ui/mp-nav-metrics'

const mpHeroBarStyle = mpFixedCapsuleTopStyle()
let singleEntry = false
// #ifdef MP-WEIXIN
singleEntry = typeof getCurrentPages === 'function' && getCurrentPages().length <= 1
// #endif
function onHeaderBack(): void {
  if (singleEntry && typeof uni !== 'undefined' && typeof uni.switchTab === 'function') {
    uni.switchTab({ url: '/pages/home/index' })
  } else {
    emit('back')
  }
}
import QualificationBadge from '@/shared/ui/QualificationBadge.vue'

import {
  COURSE_REFUND_NOTE,
  REFUND_BLOCK_TEXTS,
  courseAccountAction,
  courseLearningAction,
  courseOpeningLine,
  courseSpecRows,
  courseSummaryLine,
  formatCoursePrice,
  formatLessonLength,
  formatCourseDate,
} from '../../application/course-format'
import { describeCourseFailure } from '../../application/course-failures'
import { createCourseKey } from '../../application/course-keys'
import { courseApi } from '../../data/course-api-client'
import type { CourseDetail, CourseEnrollment, CourseMine } from '../../domain/course'
import { buildCourseDetailUrl } from '../../navigation/course-routes'
import CourseBuySheet from './CourseBuySheet.vue'

const props = defineProps<{
  courseId: string | null
  accessToken: string | null
  // Changes whenever the page is shown again (back from the cashier or the login page).
  refreshKey: number
  // Opened from a card's 立即购买, or back from the login page: show the sheet once loaded.
  openBuy: boolean
}>()

const emit = defineEmits<{
  back: []
  login: []
  trial: [courseId: string, lessonId?: string]
  learn: [enrollmentId: string]
  pay: [tradeOrderId: string]
}>()

type State = { kind: 'loading' } | { kind: 'ready'; detail: CourseDetail } | { kind: 'missing' } | { kind: 'error' }

const state = ref<State>({ kind: 'loading' })
const mine = ref<CourseMine | null>(null)
const checking = ref(false)
const learning = ref<CourseEnrollment | null>(null)
const sheetOpen = ref(false)
const submitting = ref(false)
const buyMessage = ref<string | null>(null)
const open = ref<'spec' | 'pack' | 'intro' | ''>('pack')
const slide = ref(0)
const shareTarget = ref<ShareTarget | null>(null)
const HEAD_BACKING_FROM = 110
const headBacked = ref(false)

function onScroll(event: { detail: { scrollTop: number } }) {
  headBacked.value = event.detail.scrollTop > HEAD_BACKING_FROM
}
let idempotencyKey = createCourseKey()
let requestVersion = 0

const detail = computed(() => (state.value.kind === 'ready' ? state.value.detail : null))

// #ifdef MP-WEIXIN
watch(detail, (item) => {
  if (item) {
    setMpPageShare('/pages/course/detail', { title: item.title, imageUrl: item.coverImage?.url })
    recordBrowseHistory({
      key: `COURSE:${item.courseId}`,
      kind: 'COURSE',
      title: item.title,
      imageUrl: item.coverImage?.url,
      url: buildCourseDetailUrl(item.courseId),
    })
  }
}, { immediate: true })
onBeforeUnmount(() => { clearMpPageShare('/pages/course/detail') })
// #endif
const coverUrl = computed(() => (detail.value
  ? detail.value.coverImage?.url ?? null
  : null))
const slides = computed(() => {
  const pictures = [coverUrl.value, ...(detail.value?.gallery.map((image) => image.url) ?? [])]
  return pictures.filter((url): url is string => Boolean(url))
})
const bundled = computed(() => learning.value ? learning.value.source === 'BUNDLE' : !detail.value?.price)
const specs = computed(() => (detail.value ? courseSpecRows(detail.value) : []))
// The main button, by what this account already has.
const action = computed<{ kind: 'buy' | 'learn' | 'pay' | 'none'; text: string }>(() => {
  if (checking.value) return { kind: 'none', text: '加载中…' }
  const account = courseAccountAction(mine.value)
  if (account?.kind === 'learn' && learning.value) {
    return { kind: 'learn', text: courseLearningAction(learning.value) }
  }
  if (account) return account
  if (!detail.value?.price) return { kind: 'none', text: '随商品附带' }
  if (!detail.value.purchasable) return { kind: 'none', text: '暂未开放购买' }
  return { kind: 'buy', text: '立即购买' }
})

async function load(): Promise<void> {
  const version = ++requestVersion
  if (!props.courseId) {
    state.value = { kind: 'missing' }
    return
  }
  if (state.value.kind !== 'ready') state.value = { kind: 'loading' }
  try {
    const loaded = await courseApi.loadCourse(props.courseId)
    if (version !== requestVersion) return
    state.value = { kind: 'ready', detail: loaded }
  } catch (error) {
    if (version !== requestVersion) return
    state.value = error instanceof ApiRequestError && error.status === 404 ? { kind: 'missing' } : { kind: 'error' }
    return
  }
  mine.value = null
  learning.value = null
  checking.value = Boolean(props.accessToken)
  if (props.accessToken) {
    try {
      const found = await courseApi.loadMine(props.accessToken, props.courseId)
      if (version !== requestVersion) return
      mine.value = found
      // Only enrich the label and expiry. Never delay or gate access on the progress read.
      if (found.status === 'ACTIVE' && found.enrollmentId) {
        void courseApi.loadEnrollment(props.accessToken, found.enrollmentId).then((progress) => {
          if (version === requestVersion && progress.status === 'ACTIVE') learning.value = progress
        }).catch(() => { /* The generic learning entry remains available. */ })
      }
    } catch {
      // Without it the page still sells the course; the server refuses a second purchase anyway.
    }
  }
  if (version !== requestVersion) return
  checking.value = false
  if (action.value.kind !== 'buy') sheetOpen.value = false
  else if (props.openBuy) sheetOpen.value = true
}

function onAction(): void {
  if (action.value.kind === 'learn' && mine.value?.enrollmentId) emit('learn', mine.value.enrollmentId)
  else if (action.value.kind === 'pay' && mine.value?.tradeOrderId) emit('pay', mine.value.tradeOrderId)
  else if (action.value.kind === 'buy') {
    buyMessage.value = null
    sheetOpen.value = true
  }
}

async function submit(): Promise<void> {
  const current = detail.value
  if (!current?.price?.amountMinor || submitting.value) return
  if (!props.accessToken) {
    emit('login')
    return
  }
  submitting.value = true
  buyMessage.value = null
  try {
    const enrollment = await courseApi.enroll(props.accessToken, idempotencyKey, current.courseId, current.price.amountMinor)
    idempotencyKey = createCourseKey()
    sheetOpen.value = false
    if (enrollment.status === 'ACTIVE') emit('learn', enrollment.enrollmentId)
    else if (enrollment.payment) emit('pay', enrollment.payment.tradeOrderId)
  } catch (error) {
    const failure = describeCourseFailure(error)
    if (failure.signIn) {
      emit('login')
      return
    }
    buyMessage.value = failure.message
    if (failure.reload) {
      idempotencyKey = createCourseKey()
      void load()
    }
  } finally {
    submitting.value = false
  }
}

function openTrial(lessonId?: string): void {
  if (detail.value) emit('trial', detail.value.courseId, lessonId)
}

function consult(): void {
  if (detail.value?.organization.organizationId) {
    openSupportChat({ kind: 'PROVIDER', organizationId: detail.value.organization.organizationId })
  }
}

function share(): void {
  const current = detail.value
  if (!current) return
  shareTarget.value = {
    subject: '课程',
    title: current.title,
    subtitle: `${formatCoursePrice(current.price)} · ${courseSummaryLine(current)}`,
    owner: current.organization.name,
    imageUrl: coverUrl.value,
    path: buildCourseDetailUrl(current.courseId),
  }
}

function toggle(section: 'spec' | 'pack' | 'intro'): void {
  open.value = open.value === section ? '' : section
}

watch(() => [props.courseId, props.accessToken, props.refreshKey], () => { void load() }, { immediate: true })
</script>

<template>
  <view class="course-detail" data-testid="course-detail">
    <view v-if="state.kind === 'loading'" class="course-detail__state" data-testid="course-detail-loading">
      <text>正在加载…</text>
    </view>
    <view v-else-if="state.kind === 'missing' || state.kind === 'error'" class="course-detail__state" data-testid="course-detail-missing">
      <text class="course-detail__state-title">{{ state.kind === 'missing' ? '课程不存在或已下架' : '课程加载失败' }}</text>
      <button v-if="state.kind === 'error'" class="course-detail__state-action" @click="load">重新加载</button>
      <button class="course-detail__state-link" @click="emit('back')">返回</button>
    </view>

    <template v-else-if="detail">
      <scroll-view class="course-detail__scroll" scroll-y @scroll="onScroll">
        <view class="course-detail__hero">
          <swiper class="course-detail__swiper" :current="slide" @change="slide = $event.detail.current">
            <swiper-item v-for="url in slides" :key="url">
              <image class="course-detail__hero-image" :src="url" mode="aspectFill" :alt="detail.title" lazy-load />
            </swiper-item>
          </swiper>
          <view v-if="slides.length === 0" class="course-detail__hero-empty"><LineIcon name="book" :size="46" color="#8796ac" /></view>
          <view :class="['course-detail__backing', { 'course-detail__backing--on': headBacked }]" />
          <view class="course-detail__hero-bar" :style="mpHeroBarStyle">
            <button class="course-detail__round" :aria-label="singleEntry ? '返回首页' : '返回'" data-testid="course-detail-back" @click="onHeaderBack">
              <text class="course-detail__round-dot"><LineIcon :name="singleEntry ? 'tabHome' : 'back'" :size="20" :stroke-width="2" color="#ffffff" /></text>
            </button>
            <button class="course-detail__round course-detail__round--push" aria-label="分享" @click="share">
              <text class="course-detail__round-dot"><LineIcon name="share" :size="20" :stroke-width="2" color="#ffffff" /></text>
            </button>
          </view>
          <text v-if="slides.length > 1" class="course-detail__counter">{{ slide + 1 }}/{{ slides.length }}</text>
        </view>

        <view class="course-detail__card course-detail__card--lift">
          <text class="course-detail__title">{{ detail.title }}</text>
          <text v-if="detail.subtitle" class="course-detail__subtitle">{{ detail.subtitle }}</text>
          <text class="course-detail__summary">{{ courseSummaryLine(detail) }}</text>
          <view class="course-detail__price-row" data-testid="course-detail-opening">
            <text v-if="checking" class="course-detail__muted">正在查询课程状态…</text>
            <template v-else-if="action.kind === 'learn'">
              <text class="course-detail__active">{{ learning?.source === 'BUNDLE' ? '已获赠' : '已开通' }}</text>
              <text v-if="learning?.expiresAt" class="course-detail__muted">有效期至 {{ formatCourseDate(learning.expiresAt) }}</text>
            </template>
            <text v-else-if="action.kind === 'pay'" class="course-detail__muted">订单待支付，支付后立即开通</text>
            <template v-else>
              <text class="course-detail__price" data-testid="course-detail-price">{{ formatCoursePrice(detail.price) }}</text>
              <text class="course-detail__muted">{{ courseOpeningLine(detail) }}</text>
            </template>
          </view>
        </view>

        <view class="course-detail__card course-detail__card--sections">
          <button class="course-detail__section" :aria-expanded="open === 'pack'" data-testid="course-detail-pack" @click="toggle('pack')">
            <text class="course-detail__h2">课程目录</text>
            <text class="course-detail__count">共 {{ detail.lessonCount }} 课时{{ detail.trialLessonCount ? ` · ${detail.trialLessonCount} 节可试听` : '' }}</text>
            <LineIcon :name="open === 'pack' ? 'chevronUp' : 'chevronDown'" :size="16" :stroke-width="2" color="#91a0b4" />
          </button>
          <view v-if="open === 'pack'" class="course-detail__section-body">
            <view v-for="chapter in detail.chapters" :key="chapter.chapterId" class="course-detail__chapter">
              <text class="course-detail__chapter-title">{{ chapter.title }}</text>
              <view v-for="lesson in chapter.lessons" :key="lesson.lessonId" class="course-detail__lesson">
                <text class="course-detail__lesson-no">{{ String(lesson.no).padStart(2, '0') }}</text>
                <text class="course-detail__lesson-title">{{ lesson.title }}</text>
                <button
                  v-if="lesson.trial"
                  class="course-detail__lesson-trial"
                  :data-testid="`course-detail-trial-${lesson.no}`"
                  :aria-label="`试听第 ${lesson.no} 课 ${lesson.title}`"
                  @click="openTrial(lesson.lessonId)"
                >
                  <LineIcon name="play" :size="12" color="#a64100" />
                  <text>试听</text>
                </button>
                <text class="course-detail__muted">{{ formatLessonLength(lesson.durationSeconds) }}</text>
              </view>
            </view>
            <view v-if="detail.includes.length" class="course-detail__list">
              <text class="course-detail__chapter-title">配套内容</text>
              <view v-for="item in detail.includes" :key="item.name" class="course-detail__list-row">
                <text class="course-detail__list-name">{{ item.name }}</text>
                <text class="course-detail__muted">×{{ item.quantity }}</text>
              </view>
            </view>
          </view>

          <button class="course-detail__section course-detail__section--line" :aria-expanded="open === 'spec'" @click="toggle('spec')">
            <text class="course-detail__h2">课程信息</text>
            <LineIcon :name="open === 'spec' ? 'chevronUp' : 'chevronDown'" :size="16" :stroke-width="2" color="#91a0b4" />
          </button>
          <view v-if="open === 'spec'" class="course-detail__section-body">
            <view class="course-detail__table">
              <template v-for="row in specs" :key="row.label">
                <text class="course-detail__table-key">{{ row.label }}</text>
                <text class="course-detail__table-value">{{ row.value }}</text>
              </template>
            </view>
          </view>

          <button v-if="detail.intro.length" class="course-detail__section course-detail__section--line" :aria-expanded="open === 'intro'" @click="toggle('intro')">
            <text class="course-detail__h2">图文介绍</text>
            <LineIcon :name="open === 'intro' ? 'chevronUp' : 'chevronDown'" :size="16" :stroke-width="2" color="#91a0b4" />
          </button>
          <view v-if="detail.intro.length && open === 'intro'" class="course-detail__section-body">
            <text v-for="(paragraph, index) in detail.intro" :key="index" class="course-detail__paragraph">{{ paragraph }}</text>
          </view>
        </view>

        <view class="course-detail__card course-detail__notes">
          <text class="course-detail__h2">{{ action.kind === 'learn' || !detail.price ? '学习须知' : '购课须知' }}</text>
          <view class="course-detail__note">
            <text class="course-detail__label">{{ !bundled ? '开课及收款方' : '开课机构' }}</text>
            <view class="course-detail__org">
              <text>{{ detail.organization.name }}</text>
              <QualificationBadge v-if="detail.organization.qualificationReviewed" />
            </view>
          </view>
          <view class="course-detail__note">
            <text class="course-detail__label">退款说明</text>
            <text>{{ bundled ? REFUND_BLOCK_TEXTS.BUNDLED : COURSE_REFUND_NOTE }}</text>
          </view>
          <view class="course-detail__note">
            <text class="course-detail__label">平台协助</text>
            <text>如与开课方协商未果，可联系平台客服协助沟通。</text>
          </view>
          <view class="course-detail__note">
            <text class="course-detail__label">发票</text>
            <text>由开课方开具，平台不代开。</text>
          </view>
        </view>
      </scroll-view>

      <view class="course-detail__bar">
        <button class="course-detail__bar-icon" data-testid="course-detail-consult" @click="consult">
          <LineIcon name="chat" :size="22" color="#536178" />
          <text>咨询</text>
        </button>
        <button
          v-if="detail.trialLessonCount > 0"
          class="course-detail__bar-trial"
          data-testid="course-detail-trial"
          @click="openTrial()"
        >
          免费试听
        </button>
        <button
          :class="['course-detail__bar-main', { 'course-detail__bar-main--off': action.kind === 'none' }]"
          data-testid="course-detail-action"
          :data-action="action.kind"
          :disabled="action.kind === 'none'"
          @click="onAction"
        >
          {{ action.text }}
        </button>
      </view>

      <CourseBuySheet
        v-if="sheetOpen"
        :detail="detail"
        :cover-url="coverUrl"
        :access-token="accessToken"
        :submitting="submitting"
        :message="buyMessage"
        @close="sheetOpen = false"
        @submit="submit"
      />
      <ShareSheet :target="shareTarget" @close="shareTarget = null" />
    </template>
  </view>
</template>

<style scoped>
/* Sizes and colours follow the board CourseFly (390 wide). */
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

.course-detail {
  display: flex;
  height: 100vh;
  flex-direction: column;
  background: #f5f7fc;
  color: #202c42;
}

.course-detail__state {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: #627187;
}

.course-detail__state-title {
  color: #536178;
  font-size: 15px;
  font-weight: 600;
}

.course-detail__state-action {
  display: inline-flex;
  min-height: 44px;
  padding: 0 20px;
  align-items: center;
  justify-content: center;
  border-radius: 22px;
  color: #ffffff;
  background: #ff6a00;
}

.course-detail__state-link {
  min-height: 44px;
  color: #ba470b;
}

.course-detail__scroll {
  min-height: 0;
  flex: 1 1 auto;
}

.course-detail__hero {
  position: relative;
  height: min(56.25vw, 340px);
  background: #eef0f3;
}

.course-detail__swiper,
.course-detail__hero-image {
  width: 100%;
  height: 100%;
}

.course-detail__hero-empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #738096;
  font-size: 12px;
}

.course-detail__backing {
  position: fixed;
  z-index: 1;
  top: 0;
  right: 0;
  left: 0;
  height: calc(var(--status-bar-height, 0px) + 52px);
  background: var(--app-head-gradient);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s;
}

.course-detail__backing--on {
  opacity: 1;
}

.course-detail__hero-bar {
  /* Fixed, so there is still a way back after the picture has scrolled away. */
  position: fixed;
  z-index: 2;
  top: calc(var(--status-bar-height, 0px) + 4px);
  right: 8px;
  left: 8px;
  display: flex;
  align-items: center;
}

.course-detail__round {
  display: flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
}

.course-detail__round--push {
  margin-left: auto;
}

.course-detail__round-dot {
  display: flex;
  width: 36px;
  height: 36px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.35);
}

.course-detail__counter {
  position: absolute;
  right: 12px;
  bottom: 26px;
  padding: 2px 8px;
  border-radius: 10px;
  color: #ffffff;
  background: rgba(0, 0, 0, 0.4);
  font-size: 12px;
}

.course-detail__card {
  display: flex;
  margin: 10px 12px 0;
  padding: 16px;
  overflow-wrap: anywhere;
  flex-direction: column;
  gap: 10px;
  border-radius: 14px;
  background: #ffffff;
  box-sizing: border-box;
}

.course-detail__card--lift {
  position: relative;
  margin-top: -14px;
  gap: 6px;
}

.course-detail__title {
  font-size: 20px;
  font-weight: 700;
  line-height: 1.4;
}

.course-detail__subtitle {
  font-size: 14px;
  line-height: 1.55;
  color: #536178;
}

.course-detail__summary,
.course-detail__muted,
.course-detail__count {
  color: #627187;
  font-size: 13px;
}

.course-detail__summary {
  margin-top: 2px;
}

.course-detail__price-row {
  display: flex;
  flex-wrap: wrap;
  margin-top: 5px;
  align-items: baseline;
  gap: 4px 10px;
}

.course-detail__price {
  color: #e85400;
  font-size: 24px;
  font-weight: 700;
}

.course-detail__active {
  font-size: 16px;
  font-weight: 600;
  color: #10815f;
}

.course-detail__card--sections {
  gap: 0;
  padding-top: 0;
  padding-bottom: 0;
}

.course-detail__section {
  display: flex;
  width: 100%;
  min-height: 54px;
  align-items: center;
  gap: 8px;
}

.course-detail__section--line {
  border-top: 1px solid #edf0f4;
}

.course-detail__h2 {
  margin-right: auto;
  color: #182337;
  font-size: 16px;
  font-weight: 700;
}

.course-detail__section-body {
  display: flex;
  padding-bottom: 12px;
  flex-direction: column;
  gap: 12px;
}

.course-detail__table {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 10px;
  font-size: 14px;
  line-height: 1.5;
}

.course-detail__table-key,
.course-detail__label {
  color: #627187;
}

.course-detail__chapter-title {
  display: block;
  margin-bottom: 4px;
  color: #536178;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
}

.course-detail__lesson,
.course-detail__list-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  font-size: 14px;
  line-height: 1.45;
}

.course-detail__lesson-no {
  font-size: 13px;
  color: #738096;
  font-variant-numeric: tabular-nums;
}

.course-detail__lesson-title,
.course-detail__list-name {
  min-width: 0;
  flex: 1;
}

.course-detail__lesson-trial {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 36px;
  margin: -2px 0;
  padding: 0 9px;
  border-radius: 18px;
  color: #a64100;
  background: #fff2e4;
  font-size: 12px;
}

.course-detail__paragraph {
  font-size: 14px;
  line-height: 1.75;
  white-space: pre-line;
}

.course-detail__notes {
  margin-bottom: 16px;
}

.course-detail__note {
  display: grid;
  grid-template-columns: 80px minmax(0, 1fr);
  gap: 10px;
  font-size: 13px;
  line-height: 1.6;
}

.course-detail__org {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.course-detail__bar {
  display: flex;
  padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
  flex: none;
  align-items: center;
  gap: 6px;
  border-top: 1px solid #e5ebf3;
  background: #ffffff;
}

.course-detail__bar-icon {
  display: flex;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  color: #536178;
  font-size: 11px;
  line-height: 15px;
}

.course-detail__bar-trial {
  display: flex;
  height: 44px;
  padding: 0 14px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border: 1.5px solid #ff6a00;
  border-radius: 999px;
  color: #ba470b;
  font-size: 15px;
  font-weight: 500;
  box-sizing: border-box;
  white-space: nowrap;
}

.course-detail__bar-main {
  display: flex;
  min-height: 44px;
  text-align: center;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 15px;
  font-weight: 500;
}

.course-detail__bar-main--off {
  color: #738096;
  background: #eef2f8;
}
</style>
