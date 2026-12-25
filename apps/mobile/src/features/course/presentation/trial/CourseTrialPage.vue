<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { usePresenceVideoKeepAlive } from '@/app-shell/presence/use-presence-video-keepalive'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'

import { courseAccountAction, formatCoursePrice, formatLessonLength } from '../../application/course-format'
import { useCourseTrialState } from '../../application/course-trial-state'
import { courseApi } from '../../data/course-api-client'
import type { CourseMine } from '../../domain/course'

// Course previews are public. Only a player event can record a signed-in user's visit.
const props = defineProps<{
  initialLessonId: string | null
  accessToken: string | null
  refreshKey: number
  target: { courseId: string } | { experienceItemId: string } | null
}>()

const emit = defineEmits<{
  back: []
  buy: [courseId: string]
  learn: [enrollmentId: string]
  pay: [orderId: string]
  detail: [courseId: string]
  play: [experienceItemId: string | null]
}>()

const { state, load } = useCourseTrialState(courseApi.loadTrial)
const currentId = ref<string | null>(null)
const playback = ref<'idle' | 'playing' | 'failed'>('idle')
const videoKeepAlive = usePresenceVideoKeepAlive('course-trial')

const trial = computed(() => (state.value.kind === 'ready' ? state.value.trial : null))
const current = computed(() => trial.value?.lessons.find((lesson) => lesson.lessonId === currentId.value) ?? trial.value?.lessons[0] ?? null)
const source = computed(() => current.value?.playUrl ?? null)
const poster = computed(() => trial.value?.coverImage?.url ?? null)
const mine = ref<CourseMine | null>(null)
const checking = ref(false)
const action = computed(() => courseAccountAction(mine.value))
const actionLabel = computed(() => {
  if (checking.value) return '加载中…'
  if (action.value) return action.value.text
  if (trial.value?.purchasable) return '立即购买'
  return trial.value?.price ? '暂未开放购买' : '随商品赠送'
})

// A deep link can select a public trial lesson only. The player still waits for a tap.
watch(trial, loaded => {
  const selected = loaded?.lessons.find((lesson) => lesson.lessonId === props.initialLessonId)
  currentId.value = selected?.lessonId ?? loaded?.lessons[0]?.lessonId ?? null
  playback.value = 'idle'
})

watch([trial, () => props.accessToken, () => props.refreshKey], async ([course, token], _, onCleanup) => {
  mine.value = null
  checking.value = false
  if (!course?.price || !token) return
  let stale = false
  onCleanup(() => { stale = true })
  checking.value = true
  try {
    const found = await courseApi.loadMine(token, course.courseId)
    if (!stale) mine.value = found
  } catch {
    // Public playback remains available. The detail page rechecks ownership before checkout.
  } finally {
    if (!stale) checking.value = false
  }
})

function onAction(): void {
  if (!trial.value || checking.value) return
  if (action.value?.kind === 'learn') emit('learn', action.value.id)
  else if (action.value?.kind === 'pay') emit('pay', action.value.id)
  else if (trial.value.purchasable) emit('buy', trial.value.courseId)
}

function pick(lessonId: string): void {
  if (currentId.value === lessonId) return
  currentId.value = lessonId
  playback.value = 'idle'
  videoKeepAlive.onPause()
}

watch(() => props.target, target => { void load(target) }, { immediate: true })
</script>

<template>
  <view class="course-trial" data-testid="course-trial">
    <AppPageHeader title="课程试听" test-id="course-trial-header" @back="emit('back')" />

    <view v-if="state.kind === 'loading'" class="course-trial__state"><text>正在加载…</text></view>
    <view v-else-if="state.kind !== 'ready'" class="course-trial__state" data-testid="course-trial-missing">
      <text class="course-trial__state-title">{{ state.kind === 'missing' ? '这门课暂时不能试听' : '加载失败，请稍后重试' }}</text>
      <button v-if="state.kind === 'error'" class="course-trial__state-action" @click="load(target)">重新加载</button>
    </view>

    <template v-else-if="trial">
      <view class="course-trial__slot" data-testid="course-trial-slot">
        <video
          v-if="playback === 'playing' && source"
          class="course-trial__video"
          :src="source"
          :poster="poster ?? ''"
          :autoplay="true"
          controls
          data-testid="course-trial-video"
          @play="videoKeepAlive.onPlay(); emit('play', trial.experienceItemId)"
          @timeupdate="videoKeepAlive.onTimeUpdate"
          @pause="videoKeepAlive.onPause"
          @ended="videoKeepAlive.onEnded"
          @error="videoKeepAlive.onError(); playback = 'failed'"
        />
        <template v-else>
          <image v-if="poster" class="course-trial__poster" :src="poster" mode="aspectFill" />
          <view class="course-trial__cover">
            <text class="course-trial__kicker">试听 · 第 {{ current?.no }} 课 · {{ current ? formatLessonLength(current.durationSeconds) : '' }}</text>
            <text class="course-trial__slot-title">{{ current?.title }}</text>
            <text v-if="playback === 'failed'" role="alert">视频加载失败，请重试</text>
            <button v-if="source" class="course-trial__play" role="button" data-testid="course-trial-play" @click="playback = 'playing'">
              <LineIcon name="play" :size="18" :stroke-width="2" color="#ffffff" />
              <text>{{ playback === 'failed' ? '重新播放' : '开始试听' }}</text>
            </button>
          </view>
        </template>
      </view>

      <scroll-view class="course-trial__scroll" scroll-y>
        <button class="course-trial__card course-trial__course" data-testid="course-trial-course" @click="emit('detail', trial.courseId)">
          <view class="course-trial__lesson-copy">
            <text class="course-trial__course-title">{{ trial.title }}</text>
            <text class="course-trial__course-meta">{{ trial.organization.name }} · 共 {{ trial.lessonCount }} 课时</text>
          </view>
          <text class="course-trial__more">课程详情 ›</text>
        </button>
        <view class="course-trial__card">
          <view class="course-trial__head">
            <text class="course-trial__h2">试听课时</text>
            <text class="course-trial__note">可试听 {{ trial.lessons.length }} 节</text>
          </view>
          <button
            v-for="lesson in trial.lessons"
            :key="lesson.lessonId"
            :class="['course-trial__lesson', { 'course-trial__lesson--on': lesson.lessonId === current?.lessonId }]"
            :aria-pressed="lesson.lessonId === current?.lessonId"
            :data-testid="`course-trial-lesson-${lesson.no}`"
            @click="pick(lesson.lessonId)"
          >
            <text class="course-trial__lesson-no">{{ String(lesson.no).padStart(2, '0') }}</text>
            <view class="course-trial__lesson-copy">
              <text class="course-trial__lesson-title">{{ lesson.title }}</text>
              <text class="course-trial__lesson-chapter">{{ lesson.chapterTitle }}</text>
            </view>
            <text class="course-trial__lesson-length">{{ formatLessonLength(lesson.durationSeconds) }}</text>
          </button>
        </view>

        <text class="course-trial__fine">{{ action?.kind === 'learn' ? '试听不计入学习进度，进入学习页可记录进度。' : '试听不计入学习进度，也不会自动购买。' }}</text>
      </scroll-view>

      <view class="course-trial__bar">
        <text v-if="checking" class="course-trial__course-meta">正在查询课程状态…</text>
        <text v-else-if="action" class="course-trial__status">{{ action.kind === 'learn' ? '课程已开通' : '订单待支付' }}</text>
        <text v-else class="course-trial__price">{{ formatCoursePrice(trial.price) }}</text>
        <button
          class="course-trial__buy"
          data-testid="course-trial-buy"
          :disabled="checking || (!action && !trial.purchasable)"
          @click="onAction"
        >
          {{ actionLabel }}
        </button>
      </view>
    </template>
  </view>
</template>

<style scoped>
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

.course-trial {
  display: flex;
  height: 100vh;
  flex-direction: column;
  background: #f5f7fc;
  color: #202c42;
}

.course-trial__state {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: #627187;
}

.course-trial__state-title {
  color: #536178;
  font-size: 15px;
  font-weight: 600;
}

.course-trial__state-action {
  display: inline-flex;
  min-height: 44px;
  padding: 0 20px;
  align-items: center;
  justify-content: center;
  border-radius: 22px;
  color: #ffffff;
  background: #ff6a00;
}

.course-trial__slot {
  position: relative;
  height: clamp(156px, min(56.25vw, 40vh), 340px);
  flex-shrink: 0;
  overflow: hidden;
  background: #2b2e33;
}

.course-trial__video,
.course-trial__poster {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.course-trial__poster {
  filter: blur(5px);
  transform: scale(1.06);
}

.course-trial__cover {
  position: absolute;
  inset: 0;
  display: flex;
  padding: 0 24px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: #ffffff;
  background: rgba(11, 22, 37, 0.58);
  text-align: center;
}

.course-trial__kicker {
  font-size: 13px;
}

.course-trial__slot-title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
  font-size: 20px;
  font-weight: 700;
  line-height: 30px;
}

.course-trial__play {
  display: flex;
  min-height: 44px;
  margin-top: 6px;
  padding: 0 18px;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 14px;
  font-weight: 500;
}

.course-trial__scroll {
  min-height: 0;
  flex: 1 1 auto;
}

.course-trial__card {
  display: flex;
  margin: 10px 12px 0;
  overflow-wrap: anywhere;
  padding: 14px;
  flex-direction: column;
  gap: 6px;
  border-radius: 14px;
  background: #ffffff;
}

.course-trial__head {
  display: flex;
  padding-bottom: 4px;
  align-items: baseline;
  gap: 8px;
}

.course-trial__h2 {
  font-size: 16px;
  font-weight: 700;
}

.course-trial__note {
  margin-left: auto;
  color: #738096;
  font-size: 12px;
}

.course-trial__lesson {
  display: flex;
  min-height: 52px;
  padding: 0 8px;
  align-items: center;
  gap: 10px;
  border-radius: 10px;
}

.course-trial__lesson--on {
  background: #fff0e3;
}

.course-trial__lesson-no {
  color: #738096;
  font-size: 13px;
}

.course-trial__lesson--on .course-trial__lesson-no {
  color: #ba470b;
}

.course-trial__lesson-copy {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-direction: column;
}

.course-trial__lesson-title {
  font-size: 14px;
  line-height: 20px;
}

.course-trial__lesson--on .course-trial__lesson-title {
  font-weight: 700;
}

.course-trial__lesson-chapter,
.course-trial__lesson-length {
  color: #738096;
  font-size: 12px;
}

.course-trial__course-title {
  font-size: 15px;
  font-weight: 700;
}

.course-trial__course-meta {
  margin-top: 4px;
  color: #627187;
  font-size: 12px;
}

.course-trial__course {
  flex-direction: row;
  align-items: center;
  gap: 12px;
}

.course-trial__status {
  font-size: 15px;
  font-weight: 600;
}

.course-trial__price {
  color: #e85400;
  font-size: 22px;
  font-weight: 700;
}

.course-trial__more {
  flex: none;
  color: #ba470b;
  font-size: 13px;
}

.course-trial__fine {
  display: block;
  padding: 12px 18px 16px;
  color: #738096;
  font-size: 12px;
}

.course-trial__bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  padding: 8px 16px calc(8px + env(safe-area-inset-bottom));
  border-top: 1px solid #e5ebf3;
  background: #ffffff;
}

.course-trial__buy {
  display: flex;
  max-width: 60%;
  margin-left: auto;
  height: 44px;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 15px;
  font-weight: 500;
}

.course-trial__buy[disabled] {
  color: #738096;
  background: #eef2f8;
}
</style>
