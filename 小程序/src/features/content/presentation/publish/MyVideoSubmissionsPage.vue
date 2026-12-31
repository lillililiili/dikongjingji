<script setup lang="ts">
import { preview, openCircle } from '@/features/circle/preview'
import { onBeforeUnmount, onMounted, ref } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'

import CreatorHeader from './CreatorHeader.vue'
import {
  SUBMISSION_STATUS_LABEL,
  SUBMISSION_STATUS_TONE,
  submissionNote,
  videoSubmissionLabel,
  type ContentVisibility,
} from '../../application/video-publish'
import type { KnowledgeSubmission, knowledgeSubmissionApi } from '../../data/knowledge-submission-api'
import type { VideoSubmission, VideoSubmissionApi } from '../../data/video-submission-api'
import type { UserProfile } from '../../data/profile-api'

type Submission = VideoSubmission | KnowledgeSubmission
const PAGE_SIZE = 20
const REVIEW_CHECK_LIMIT = 20

const props = defineProps<{
  api: VideoSubmissionApi
  knowledgeApi: typeof knowledgeSubmissionApi
  initialKnowledge: boolean
  profile?: UserProfile | null
  accessToken: string
}>()

const emit = defineEmits<{
  back: []
  editProfile: []
  publish: [knowledge: boolean]
  openArticle: [articleId: string, cityCode: string]
  openVideo: [videoId: string, cityCode: string]
}>()

const items = ref<Submission[]>([])
const failedAvatar = ref('')
const knowledge = ref(props.initialKnowledge)
const circleTab = ref(false)
let revision = 0
const page = ref(0)
const hasMore = ref(true)
const loading = ref(false)
const failed = ref(false)
let retryReset = false
const canRefreshReview = ref(false)
let visible = true
let timer: ReturnType<typeof setTimeout> | undefined
let checks = 0

function pause(): void {
  visible = false
  revision++
  clearTimeout(timer)
}

// 只轮询仍在自动审核的作品。一次查一页，按投稿 ID 更新，避免覆盖已加载的其他页。
function scheduleReview(request: number): void {
  if (request !== revision || !visible || knowledge.value) return
  const index = items.value.findIndex(item => item.status === 'PENDING' && 'reviewMode' in item && item.reviewMode === 'AUTO')
  if (index < 0 || checks >= REVIEW_CHECK_LIMIT) {
    canRefreshReview.value = items.value.some(item => item.status === 'PENDING')
    return
  }
  timer = setTimeout(async () => {
    checks++
    try {
      const result = await props.api.mine(Math.floor(index / PAGE_SIZE) + 1, PAGE_SIZE, props.accessToken)
      if (request !== revision) return
      const updated = new Map(result.items.map(item => [item.submissionId, item]))
      items.value = items.value.map(item => updated.get(item.submissionId) ?? item)
    } catch {
      // 短暂断网时保留最后一次真实状态，超出轮询次数后可手动刷新。
    }
    scheduleReview(request)
  }, 3000)
}

async function load(reset = false): Promise<void> {
  if (!visible || (!reset && (loading.value || !hasMore.value))) return
  clearTimeout(timer)
  canRefreshReview.value = false
  if (reset) checks = 0
  const request = ++revision
  loading.value = true
  failed.value = false
  try {
    const next = reset ? 1 : page.value + 1
    const api = knowledge.value ? props.knowledgeApi : props.api
    const result = await api.mine(next, PAGE_SIZE, props.accessToken)
    if (request !== revision) return
    items.value = reset ? result.items : [...items.value, ...result.items]
    page.value = next
    hasMore.value = result.hasMore
    scheduleReview(request)
  } catch {
    if (request === revision) {
      retryReset = reset
      failed.value = true
    }
  } finally {
    if (request === revision) loading.value = false
  }
}

function switchType(next: boolean): void {
  circleTab.value = false
  if (next === knowledge.value) return
  knowledge.value = next
  items.value = []
  page.value = 0
  void load(true)
}

const switchingId = ref('')

function isPrivate(item: Submission): boolean {
  return item.visibility === 'PRIVATE'
}

function canToggleVisibility(item: Submission): boolean {
  return item.status === 'PENDING' || item.status === 'APPROVED'
}

function note(item: Submission): string {
  if ('articleId' in item) {
    if (item.status === 'REMOVED') return '平台已下线这篇资讯'
    return submissionNote(item.status, item.rejectReason, undefined, item.visibility ?? 'PUBLIC')
  }
  return submissionNote(item.status, item.rejectReason, item.reviewMode ?? 'MANUAL', item.visibility ?? 'PUBLIC')
}

async function toggleVisibility(item: Submission): Promise<void> {
  if (!canToggleVisibility(item) || switchingId.value) return
  const next: ContentVisibility = isPrivate(item) ? 'PUBLIC' : 'PRIVATE'
  const isArticle = 'articleId' in item
  switchingId.value = item.submissionId
  try {
    const api = isArticle ? props.knowledgeApi : props.api
    await api.setVisibility(item.submissionId, next, props.accessToken)
    items.value = items.value.map((entry) =>
      entry.submissionId === item.submissionId ? { ...entry, visibility: next } : entry,
    )
    uni.showToast({ title: next === 'PRIVATE' ? '已设为仅自己可见' : '已设为同城公开', icon: 'none' })
  } catch {
    uni.showToast({ title: '切换失败，请稍后再试', icon: 'none' })
  } finally {
    switchingId.value = ''
  }
}

function open(item: Submission): void {
  if (item.status !== 'APPROVED') return
  if ('articleId' in item) {
    if (item.articleId) emit('openArticle', item.articleId, item.cityCode)
  } else if (item.videoId) emit('openVideo', item.videoId, item.cityCode)
}

function remove(item: Submission): void {
  const isArticle = 'articleId' in item
  uni.showModal({
    title: isArticle ? '删除这篇资讯？' : '删除这条视频？',
    content: item.status === 'APPROVED' ? '删除后发现页里也看不到了。' : '删除后就找不回来了。',
    confirmText: '删除',
    success: async ({ confirm }) => {
      if (!confirm) return
      try {
        const api = isArticle ? props.knowledgeApi : props.api
        await api.withdraw(item.submissionId, props.accessToken)
        if (knowledge.value === isArticle) {
          items.value = items.value.filter((entry) => entry.submissionId !== item.submissionId)
          void load(true)
        }
        uni.showToast({ title: '已删除', icon: 'none' })
      } catch {
        uni.showToast({ title: '没删掉，请稍后再试', icon: 'none' })
      }
    },
  })
}

function minutes(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function day(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : `${date.getMonth() + 1}月${date.getDate()}日`
}

function refresh(nextKnowledge?: boolean): Promise<void> {
  visible = true
  if (typeof nextKnowledge === 'boolean' && nextKnowledge !== knowledge.value) {
    knowledge.value = nextKnowledge
    items.value = []
    page.value = 0
  }
  return load(true)
}

defineExpose({ refresh, pause, loadMore: () => load() })

onMounted(() => load(true))
onBeforeUnmount(pause)
</script>

<template>
  <view class="mine" data-testid="my-videos">
    <CreatorHeader title="我的发布" test-id="my-videos" @back="emit('back')">
      <button role="button" v-if="!circleTab && items.length" class="mine__create" :aria-label="knowledge ? '写资讯' : '发布视频'"
              data-testid="mine-create" @click="emit('publish', knowledge)">
        <LineIcon name="plus" :size="21" color="#fff" :stroke-width="2.4" />
      </button>
      <template #tabs>
        <button class="mine__profile" data-testid="my-videos-edit-profile" @click="emit('editProfile')">
          <image v-if="profile?.avatarUrl && failedAvatar !== profile.avatarUrl" class="mine__avatar" mode="aspectFill"
                 :src="profile.avatarUrl" @error="failedAvatar = profile?.avatarUrl || ''" lazy-load />
          <view v-else class="mine__avatar"><LineIcon d="M20 21a8 8 0 0 0-16 0M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0" :size="23" color="#c95b11" /></view>
          <view class="mine__profile-text">
            <text>{{ profile?.nickname || '个人资料' }}</text>
            <text>{{ profile?.bio || '设置头像、昵称和个人简介' }}</text>
          </view>
          <text class="mine__edit">编辑资料</text>
        </button>
        <view class="mine__tabs">
          <button role="button" :class="{ active: !circleTab && !knowledge }" :aria-pressed="!circleTab && !knowledge" data-testid="mine-video" @click="switchType(false)">视频</button>
          <button role="button" :class="{ active: !circleTab && knowledge }" :aria-pressed="!circleTab && knowledge" data-testid="mine-knowledge" @click="switchType(true)">资讯</button>
          <button v-if="preview" class="mine__circle-tab" :class="{ active: circleTab }" :aria-pressed="circleTab" @tap="circleTab = true">飞行圈</button>
        </view>
      </template>
    </CreatorHeader>

    <view v-if="circleTab" class="mine__empty">
      <text class="mine__heading">我的飞行圈</text>
      <text class="mine__intro">仅展示本次预览中的飞行圈内容</text>
      <button class="mine__go" @tap="openCircle('edit')">飞行圈发帖</button>
      <button class="mine__go" @tap="openCircle('profile', 'me')">管理我的帖子与互动</button>
    </view>
    <view v-else-if="!loading && !failed && !items.length" class="mine__empty" data-testid="my-videos-empty">
      <view class="mine__art" aria-hidden="true">
        <image src="/static/images/creator/empty.svg" mode="aspectFit" lazy-load />
        <view class="mine__badge">
          <LineIcon v-if="knowledge" d="M5 6h14M5 12h14M5 18h8" color="#fff" :stroke-width="2.5" :size="31" />
          <LineIcon v-else name="play" fill="#fff" color="#fff" :size="30" />
        </view>
      </view>
      <text class="mine__heading">{{ knowledge ? '还没发过资讯' : '还没发过视频' }}</text>
      <text class="mine__intro">{{ knowledge ? '把你的经验和实用技巧分享给大家' : '记录一次飞行，或分享机器人的新玩法' }}</text>
      <button role="button" class="mine__go" data-testid="mine-create" @click="emit('publish', knowledge)">
        <LineIcon :name="knowledge ? 'edit' : 'plus'" :stroke-width="2" :size="20" color="#fff" />
        {{ knowledge ? '写资讯' : '发布视频' }}
      </button>
    </view>

    <view v-else class="mine__list">
      <view v-for="item in items" :key="item.submissionId" class="mine__item" :data-testid="'my-videos-item-' + item.submissionId">
        <button role="button" class="mine__work" :disabled="item.status !== 'APPROVED'" @click="open(item)">
          <view class="mine__thumb">
            <LineIcon :name="knowledge ? 'doc' : 'play'" :size="30" :stroke-width="1.6" color="#ee803b" />
            <!-- The public cover endpoint only serves approved submissions. -->
            <image v-if="item.status === 'APPROVED' && item.coverImage" class="mine__cover" :src="item.coverImage.url" mode="aspectFill" lazy-load />
            <text v-if="'durationSeconds' in item" class="mine__duration">{{ minutes(item.durationSeconds) }}</text>
          </view>
          <view class="mine__text">
            <text class="mine__title">{{ item.title }}</text>
            <view class="mine__meta">
              <text :class="['mine__status', 'mine__status--' + SUBMISSION_STATUS_TONE[item.status]]">
                {{ 'articleId' in item ? SUBMISSION_STATUS_LABEL[item.status] : videoSubmissionLabel(item) }}
              </text>
              <text v-if="isPrivate(item)" class="mine__visibility-tag">仅自己可见</text>
              <text>{{ day(item.submittedAt) }}</text>
            </view>
            <text :class="['mine__note', { 'mine__note--bad': item.status === 'REJECTED' }]">
              {{ note(item) }}
            </text>
            <view v-if="canToggleVisibility(item)" class="mine__actions">
              <button
                role="button"
                class="mine__visibility-btn"
                :data-testid="'my-videos-visibility-' + item.submissionId"
                :disabled="switchingId === item.submissionId"
                @click.stop="toggleVisibility(item)"
              >
                {{ isPrivate(item) ? '设为公开' : '设为私密' }}
              </button>
            </view>
          </view>
        </button>
        <button role="button" class="mine__delete" :data-testid="'my-videos-delete-' + item.submissionId"
                :aria-label="'删除' + item.title" @click="remove(item)">
          <LineIcon d="M3.5 6h17M9 6V3h6v3m3.5 0-.8 13a2 2 0 0 1-2 2H8.3a2 2 0 0 1-2-2L5.5 6M10 10v7m4-7v7" :size="19" color="#71757f" />
        </button>
      </view>

      <view v-if="failed" class="mine__error" role="alert">
        <text>作品加载失败</text>
        <button role="button" class="mine__go" @click="load(retryReset)">重新加载</button>
      </view>
      <text v-if="loading" class="mine__more" role="status">加载中…</text>
      <button v-else-if="canRefreshReview" class="mine__more" @click="load(true)">刷新审核状态</button>
    </view>
  </view>
</template>

<style scoped>
.mine {
  min-height: 100vh;
  background: #fff;
  color: #1d2026;
  padding-bottom: env(safe-area-inset-bottom);
  box-sizing: border-box;
}
button, button[disabled] {
  padding: 0;
  margin: 0;
  font-size: inherit;
  line-height: 1.4;
  color: inherit;
  background: transparent;
}
button::after { border: none; }
.mine__create, .mine__delete {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex: none;
}
.mine__create :deep(.line-icon) { background: #fb5a09; padding: 4px; border-radius: 9px; }
button.mine__profile {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 18px;
  text-align: left;
}
.mine__avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 48px;
  height: 48px;
  background: #fff2e6;
  border-radius: 50%;
}
.mine__profile-text { flex: 1; min-width: 0; font-size: 16px; font-weight: 600; }
.mine__profile-text text { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mine__profile-text text + text { margin-top: 4px; font-size: 13px; font-weight: 400; color: #71747d; }
.mine__edit { flex: none; border: 1px solid #dedfe4; padding: 7px 12px; border-radius: 18px; font-size: 13px; }
.mine__tabs {
  display: flex;
  align-items: center;
  justify-content: center;
  border-bottom: 1px solid #efeff1;
}
.mine__tabs button {
  position: relative;
  width: 34%;
  height: 46px;
  font-size: 16px;
  color: #74777f;
  line-height: 44px;
}
.mine__tabs .active { color: #1d2026; font-weight: 600; }
.mine__tabs .active::before {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 0;
  margin-left: -12px;
  width: 24px;
  height: 3px;
  border-radius: 3px;
  background: #fb5a09;
}
.mine__empty, .mine__error {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: clamp(40px, 14vh, 162px) 18px 40px;
  text-align: center;
}
.mine__art { position: relative; width: 184px; height: 138px; }
.mine__art > image { display: block; width: 100%; height: 100%; }
.mine__badge {
  position: absolute;
  left: 51%;
  top: 71%;
  transform: translate(-50%, -50%) rotate(7deg);
}
.mine__heading { font-weight: 600; font-size: 18px; margin-top: 18px; }
.mine__intro { color: #71747d; font-size: 14px; line-height: 1.6; margin-top: 8px; }
.mine__go {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 152px;
  height: 46px;
  padding: 0 28px;
  margin-top: 24px;
  font-size: 16px;
  font-weight: 600;
  background: #fb5a09;
  color: white;
  border-radius: 24px;
}
.mine__go:active { background: #df4f08; }
.mine__list { padding: 0 36rpx 24px; }
.mine__item { display: flex; align-items: center; padding: 16px 0; border-bottom: 1px solid #f0f0f2; }
.mine__work { display: flex; flex: 1; min-width: 0; text-align: left; align-items: center; gap: 14px; }
.mine__delete { margin-right: -10px; }
.mine__thumb {
  position: relative;
  overflow: hidden;
  display: flex;
  flex: none;
  width: 82px;
  height: 100px;
  align-items: center;
  justify-content: center;
  background: #fff4ea;
  border-radius: 11px;
}
.mine__cover { position: absolute; inset: 0; width: 100%; height: 100%; }
.mine__duration { position: absolute; right: 5px; bottom: 5px; padding: 1px 5px; border-radius: 5px; color: #fff; background: rgba(0,0,0,.55); font-size: 11px; }
.mine__text { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 7px; }
.mine__title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-size: 16px;
  font-weight: 600;
  word-break: break-all;
  white-space: normal;
  text-wrap: balance;
  overflow: hidden;
}
.mine__meta { display: flex; align-items: center; gap: 10px; color: #71747d; font-size: 12px; }
.mine__status { padding: 2px 7px; border-radius: 5px; font-weight: 500; }
.mine__status--waiting { color: #aa4900; background: #fff1e5; }
.mine__status--ok { color: #11805a; background: #e9f8ef; }
.mine__status--bad { color: #bd351b; background: #ffefed; }
.mine__status--muted { color: #5b6475; background: #f1f2f4; }
.mine__note { color: #71747d; font-size: 13px; line-height: 1.5; white-space: normal; word-break: break-all; }
.mine__note--bad { color: #b6361f; }
.mine__visibility-tag { padding: 2px 6px; border-radius: 5px; font-size: 11px; color: #5b6475; background: #f1f2f4; }
.mine__actions { display: flex; align-items: center; margin-top: 2px; }
.mine__visibility-btn {
  padding: 2px 10px;
  border: 1px solid #e0e3e8;
  border-radius: 999px;
  color: #4b5563;
  background: #fff;
  font-size: 12px;
  line-height: 20px;
}
.mine__visibility-btn[disabled] { opacity: 0.6; }
.mine__more { display: block; padding: 24px 0; color: #71747d; font-size: 14px; text-align: center; }
</style>
