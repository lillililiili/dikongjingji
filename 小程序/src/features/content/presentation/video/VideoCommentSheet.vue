<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'

import type { CommentSheetState } from '../../application/video-feed-session'
import { commentDraftRefusal, sendableComment } from '../../application/video-feed-session'
import { REPORT_REASON_LABELS, formatCommentTime, formatVideoCount, nameInitial } from '../../application/video-view'
import {
  CONTENT_COMMENT_LIMIT,
  CONTENT_COMMENT_REPORT_REASONS,
  type ContentComment,
  type ContentCommentReportReason,
} from '../../domain/content'

const props = defineProps<{ state: CommentSheetState; count: number; initialDraft?: string }>()
const emit = defineEmits<{
  close: []
  send: [text: string, done: (sent: boolean) => void]
  more: []
  retry: []
  report: [commentId: string, reason: ContentCommentReportReason]
}>()

const draft = ref(props.initialDraft ?? '')
const composerKey = ref(0)
const replying = ref<ContentComment | null>(null)
const focusInput = ref(false)

function replyTo(comment: ContentComment) {
  if (props.state.sending) return
  replying.value = comment
  focusInput.value = true
  uni.showToast({ title: '回复与提及暂无接口', icon: 'none' })
}

function likeComment() {
  uni.showToast({ title: '评论点赞暂无接口', icon: 'none' })
}
let staleDraft: { value: string; until: number } | null = null
watch(() => props.state.videoId, () => {
  replying.value = null
  focusInput.value = false
  draft.value = props.initialDraft ?? ''
  staleDraft = null
})

// Any text makes the button live: tapping it with a draft that cannot go, or while the last one is
// still going out, says why instead of doing nothing (F06, F08).
const canSend = computed(() => draft.value.trim().length > 0)
const tooLong = computed(() => Array.from(draft.value.replace(/[\r\n]+/g, ' ').trim()).length > CONTENT_COMMENT_LIMIT)
// The panel shows the server's total once it has one; the stream's count before that.
const total = computed(() => (props.state.status === 'ready' ? props.state.total : props.count))

const COLORS = ['#ff6a00', '#11804a', '#1d63c4', '#6a4fe0']

function avatarColor(comment: ContentComment, index: number): string {
  return comment.byAuthor ? '#11804a' : COLORS[index % COLORS.length]
}

// uni-h5 throttles input events by 100ms; ignore a trailing input that echoes a just-cleared draft.
function onInput(event: Event): void {
  const value = String((event as Event & { detail?: { value?: string } }).detail?.value ?? '')
  if (event.type === 'input' && staleDraft && value === staleDraft.value && Date.now() <= staleDraft.until) {
    staleDraft = null
    draft.value = ''
    composerKey.value += 1
    return
  }
  staleDraft = null
  draft.value = value
}

function onFocus(): void {
  staleDraft = null
}

function send(): void {
  if (replying.value) {
    uni.showToast({ title: '回复与提及暂无接口', icon: 'none' })
    return
  }
  const raw = draft.value
  const text = sendableComment(raw)
  if (!text) {
    const reason = commentDraftRefusal(raw)
    if (reason) uni.showToast({ title: reason, icon: 'none' })
    return
  }
  emit('send', text, (sent) => {
    if (sent) {
      staleDraft = { value: raw, until: Date.now() + 250 }
      draft.value = ''
    }
  })
}

function report(comment: ContentComment): void {
  uni.showActionSheet({
    itemList: CONTENT_COMMENT_REPORT_REASONS.map((reason) => REPORT_REASON_LABELS[reason]),
    success: (result) => {
      const reason = CONTENT_COMMENT_REPORT_REASONS[result.tapIndex]
      if (reason) emit('report', comment.commentId, reason)
    },
  })
}
</script>

<template>
  <view class="comments" @touchstart.stop @touchend.stop>
    <button class="comments__scrim comments__reset" aria-label="关闭评论" data-testid="video-comments-scrim" @click="emit('close')" />
    <view class="comments__panel" role="dialog" aria-label="评论" data-testid="video-comments" :data-state="state.status">
      <view class="comments__head">
        <text class="comments__count" data-testid="video-comments-count">{{ formatVideoCount(total) }} 条评论</text>
        <button class="comments__close comments__reset" aria-label="关闭" data-testid="video-comments-close" @click="emit('close')">×</button>
      </view>

      <scroll-view class="comments__list" scroll-y @scrolltolower="emit('more')">
        <view v-if="state.status === 'loading'" class="comments__state">正在加载…</view>
        <view v-else-if="state.status === 'error'" class="comments__state">
          <text>评论加载失败</text>
          <button class="comments__retry comments__reset" data-testid="video-comments-retry" @click="emit('retry')">重新加载</button>
        </view>
        <view v-else-if="!state.items.length" class="comments__state" data-testid="video-comments-empty">还没有评论，来说第一句</view>
        <template v-else>
          <view
            v-for="(comment, index) in state.items"
            :key="comment.commentId"
            class="comments__item" :class="{ 'comments__item--first': index === 0 }"
            :data-testid="`video-comment-${comment.commentId}`"
          >
            <text class="comments__avatar" :style="{ background: avatarColor(comment, index) }" aria-hidden="true">
              {{ comment.mine ? '我' : nameInitial(comment.authorName) }}
            </text>
            <view class="comments__body">
              <view class="comments__name-line">
                <text class="comments__name">{{ comment.mine ? '我' : comment.authorName }}</text>
                <text v-if="comment.byAuthor" class="comments__author" data-testid="video-comment-author">作者</text>
              </view>
              <text class="comments__text">{{ comment.text }}</text>
              <view class="comment-actions">
                <text class="comments__when">{{ formatCommentTime(comment.createdAt) }}</text>
                <button class="comment-reply comments__reset" :aria-label="'回复' + comment.authorName" @tap="replyTo(comment)">回复</button>
                <button class="like-action comments__reset" aria-label="赞评论" @tap="likeComment">
                  <LineIcon name="heart" color="#737e8c" :size="15" />赞
                </button>
              </view>
            </view>
            <button
              v-if="!comment.mine"
              class="comments__report comments__reset"
              :data-testid="`video-comment-report-${comment.commentId}`"
              aria-label="举报这条评论"
              @click="report(comment)"
            >
              举报
            </button>
          </view>
          <view v-if="state.loadingMore" class="comments__state">正在加载…</view>
          <button v-else-if="state.hasMore" class="comments__more comments__reset" data-testid="video-comments-more" @click="emit('more')">查看更多评论</button>
        </template>
      </scroll-view>

      <text v-if="state.sendError" class="comments__error" role="alert" data-testid="video-comment-error">{{ state.sendError }}</text>
      <text v-else-if="tooLong" class="comments__error" role="alert">评论最多 {{ CONTENT_COMMENT_LIMIT }} 字</text>
      <button v-if="replying" class="replying comments__reset" aria-label="取消回复" @tap="replying = null">
        <text>回复 <text class="mention">@{{ replying.authorName }}</text></text><text>×</text>
      </button>
      <view class="comments__input-row">
        <textarea
          :key="composerKey"
          class="comments__input"
          data-testid="video-comment-input"
          :value="draft"
          :focus="focusInput"
          :placeholder="replying ? '回复 @' + replying.authorName : '说点什么…'"
          aria-label="写评论"
          auto-height
          :maxlength="-1"
          @focus="onFocus"
          @input="onInput"
          @blur="onInput($event); focusInput = false"
        />
        <button
          class="comments__send comments__reset"
          data-testid="video-comment-send"
          :disabled="!canSend"
          :style="{ background: canSend ? '#ff6a00' : '#c9d3e1' }"
          @click="send()"
        >
          <LineIcon v-if="state.sending" name="spinner" :size="16" color="#ffffff" />
          <text v-else>发送</text>
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
/* Sizes and colours follow the board VideoFeed's comment panel (390 wide). */
.comments__reset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font-family: inherit;
  line-height: normal;
  text-align: left;
}

.comments__reset::after {
  border: 0;
}

.comments__scrim {
  position: fixed;
  z-index: 30;
  inset: 0;
  background: rgba(0, 0, 0, 0.3);
}

.comments__panel {
  position: fixed;
  z-index: 31;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  height: 520px;
  max-height: 80vh;
  flex-direction: column;
  border-radius: 16px 16px 0 0;
  color: #202c42;
  background: #ffffff;
}

.comments__head {
  display: flex;
  height: 48px;
  flex-shrink: 0;
  align-items: center;
  padding: 0 4px 0 16px;
  border-bottom: 1px solid #f0f1f3;
}

.comments__count {
  font-size: 15px;
  font-weight: 700;
}

.comments__close {
  width: 44px;
  height: 44px;
  margin-left: auto;
  color: #536178;
  font-size: 22px;
  text-align: center;
}

.comments__list {
  flex: 1;
  min-height: 0;
  box-sizing: border-box;
}

.comments__item {
  display: flex;
  gap: 10px;
  padding: 7px 16px;
}

.comments__item--first {
  padding-top: 14px;
}

.comments__avatar {
  display: flex;
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: #ffffff;
  font-size: 14px;
  font-weight: 700;
  line-height: 34px;
  text-align: center;
}

.comments__body {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.comments__name-line {
  display: flex;
  max-width: 100%;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.comments__name {
  min-width: 0;
  overflow: hidden;
  color: #738096;
  font-size: 12px;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.comments__author {
  flex-shrink: 0;
  padding: 0 4px;
  border-radius: 4px;
  color: #ba470b;
  background: #fff0e3;
  font-size: 11px;
  white-space: nowrap;
}

.comments__text {
  font-size: 14px;
  line-height: 20px;
  word-break: break-all;
}

.comments__when {
  color: #91a0b4;
  font-size: 12px;
  line-height: 17px;
}

.comments__report {
  flex-shrink: 0;
  min-height: 32px;
  padding: 0 4px;
  color: #91a0b4;
  font-size: 12px;
}

.comments__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 16px;
  color: #738096;
  font-size: 13px;
  text-align: center;
}

.comments__retry,
.comments__more {
  min-height: 36px;
  padding: 0 16px;
  color: #ba470b;
  font-size: 13px;
  text-align: center;
}

.comments__more {
  display: block;
  width: 100%;
}

.comments__error {
  padding: 6px 16px 0;
  color: #d64f67;
  font-size: 12px;
  line-height: 17px;
}

.comments__send {
  color: #ffffff;
}

.comments__input-row {
  display: flex;
  flex-shrink: 0;
  align-items: flex-end;
  gap: 8px;
  padding: 8px 16px calc(8px + env(safe-area-inset-bottom));
  border-top: 1px solid #f0f1f3;
}

.comments__input {
  width: auto;
  flex: 1;
  min-width: 0;
  max-height: 120px;
  padding: 10px 14px;
  overflow-y: auto;
  border-radius: 20px;
  box-sizing: border-box;
  color: #202c42;
  background: #eef2f8;
  font-size: 14px;
  line-height: 20px;
}

.comments__send {
  display: flex;
  flex-shrink: 0;
  height: 40px;
  align-items: center;
  justify-content: center;
  padding: 0 16px;
  border-radius: 999px;
  color: #ffffff;
  font-size: 14px;
  font-weight: 500;
}
.comment-actions, .like-action, .replying { display: flex; align-items: center; gap: 6px; }
.comment-actions { flex-wrap: wrap; }
.like-action, .comment-reply { color: #657085; font-size: 12px; padding: 0 5px; min-height: 32px; }
.replying { justify-content: space-between; margin: 6px 16px; font-size: 13px; color: #a74600; padding: 7px 12px; border-radius: 10px; background: #fff4ea; }
.mention { color: #686e78; overflow-wrap: anywhere; }
</style>
