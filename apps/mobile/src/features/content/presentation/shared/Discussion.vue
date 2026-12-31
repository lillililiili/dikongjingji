<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'

import { resolveBusinessMediaUrl } from '@/shared/http/business-media'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { actionError, commentKey, reportContent, requireSocialLogin } from '../../application/social'
import { formatCommentTime, formatVideoCount, nameInitial } from '../../application/video-view'
import { socialAccount, socialApi, socialToken, type SocialComment, type Target } from '../../data/social-api'

const props = defineProps<{ target: Target; hidden?: boolean }>()
const emit = defineEmits<{ close: []; change: [count: number] }>()
const account = socialAccount()
const items = ref<SocialComment[]>([])
const total = ref<number>()
const more = ref(false)
const enabled = ref(false)
const loading = ref(false)
const sending = ref(false)
const failed = ref(false)
const errorText = ref('')
const draft = ref('')
const reply = ref<SocialComment>()
const focused = ref(false)
const text = computed(() => draft.value.trim())
const key = commentKey()
const reacting = new Set<string>()
let page = 0
let disposed = false
const isCurrent = () => !disposed && socialAccount() === account
onBeforeUnmount(() => { disposed = true })

async function load() {
  if (loading.value || sending.value || !isCurrent()) return
  loading.value = true
  failed.value = false
  try {
    const result = await socialApi.comments(props.target, page + 1, socialToken())
    if (!isCurrent()) return
    const known = new Set(items.value.map(row => row.commentId))
    items.value.push(...result.items.filter(row => !known.has(row.commentId)))
    page++
    enabled.value = result.enabled
    total.value = result.total
    more.value = result.hasMore
    emit('change', result.total)
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

async function send() {
  if (!isCurrent() || sending.value || loading.value || !enabled.value || !text.value) return
  const token = requireSocialLogin(props.target)
  if (!token) return
  const input = text.value
  if (Array.from(input).length > 300) {
    errorText.value = '评论最多 300 字'
    return
  }
  sending.value = true
  errorText.value = ''
  const parent = reply.value?.commentId
  try {
    const posted = await socialApi.reply(props.target, input, key.forDraft(input, parent), token, parent)
    if (!isCurrent()) return
    if (!items.value.some(row => row.commentId === posted.commentId)) {
      items.value.unshift(posted)
      total.value = (total.value ?? 0) + 1
      emit('change', total.value)
    }
    draft.value = ''
    reply.value = undefined
    key.clear()
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : '评论未发出，请重试'
  } finally {
    sending.value = false
  }
}

async function react(row: SocialComment) {
  if (!isCurrent() || reacting.has(row.commentId)) return
  const token = requireSocialLogin(props.target)
  if (!token) return
  reacting.add(row.commentId)
  try {
    const result = await socialApi.react(props.target, row.commentId, !row.liked, token)
    if (isCurrent()) Object.assign(row, result)
  } catch (error) { actionError(error) } finally { reacting.delete(row.commentId) }
}

void load()
</script>

<template>
  <view class="thread" @touchmove.stop>
    <button class="mask" aria-label="收起评论" @click="emit('close')" />
    <view class="sheet" role="dialog" aria-modal="true" aria-label="文章评论">
      <view class="heading">
        <text>评论{{ total === undefined ? '' : ' ' + total }}</text>
        <button aria-label="关闭评论面板" data-testid="discussion-close" @click="emit('close')"><LineIcon name="close" :size="21" /></button>
      </view>
      <scroll-view scroll-y class="list" @scrolltolower="more && !failed && load()">
        <view v-for="row in items" :key="row.commentId" class="comment">
          <image v-if="resolveBusinessMediaUrl(row.avatarUrl)" class="avatar" :src="resolveBusinessMediaUrl(row.avatarUrl) || ''" mode="aspectFill" />
          <text v-else class="avatar">{{ nameInitial(row.authorName) }}</text>
          <view class="copy">
            <view class="byline">{{ row.authorName }} <text v-if="row.byAuthor">作者</text><text v-else-if="row.mine">我</text></view>
            <text class="body">{{ row.replyTo ? '回复 ' + row.replyTo + '：' : '' }}{{ row.text }}</text>
            <view class="actions">
              <text>{{ formatCommentTime(row.createdAt) }}</text>
              <button v-if="enabled" :disabled="sending" @click="reply = row; focused = true">回复</button>
              <button v-if="!row.mine" @click="reportContent(target, row.commentId)">举报</button>
            </view>
          </view>
          <button v-if="enabled" class="like" :aria-label="row.liked ? '取消点赞评论' : '点赞评论'"
            :aria-pressed="row.liked" :data-testid="'comment-like-' + row.commentId" @click="react(row)">
            <LineIcon name="heart" :size="18" :color="row.liked ? '#d42f4d' : '#61728a'" :fill="row.liked ? '#d42f4d' : undefined" />
            <text>{{ formatVideoCount(row.likeCount) }}</text>
          </button>
        </view>
        <button v-if="failed" class="state" @click="load">评论加载失败，点击重试</button>
        <view v-else-if="loading" class="state">正在加载评论…</view>
        <button v-else-if="more" class="state" @click="load">查看更多评论</button>
        <view v-else-if="!items.length && enabled" class="state">还没有评论，来聊聊你的看法</view>
      </scroll-view>
      <template v-if="enabled">
        <view v-if="reply" class="reply">
          <text>回复 {{ reply.authorName }}</text>
          <button :disabled="sending" @click="reply = undefined">取消回复</button>
        </view>
        <view v-if="errorText" class="error" role="alert">{{ errorText }}</view>
        <view class="composer">
          <textarea v-model="draft" class="input" aria-label="写评论" data-testid="article-comment-input"
            :maxlength="-1" auto-height :focus="focused" :disabled="sending" placeholder="说点什么…" @blur="focused = false" />
          <button class="send" data-testid="article-comment-send" :disabled="!text || sending || loading" @click="send">{{ sending ? '发送中' : '发送' }}</button>
        </view>
      </template>
      <text v-else-if="total !== undefined" class="state">{{ hidden ? '已屏蔽此资讯，恢复推荐后可评论' : '评论已关闭' }}</text>
    </view>
  </view>
</template>

<style scoped>
.thread, .mask { position: fixed; inset: 0; z-index: 80; }
button { padding: 0; margin: 0; background: transparent; color: inherit; font: inherit; line-height: 1.45; }
button::after { border: 0; }
.mask { width: 100%; height: 100%; background: rgba(16, 29, 45, .48); }
.sheet { position: absolute; z-index: 81; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; max-height: 82vh;
  padding-bottom: env(safe-area-inset-bottom); background: #fff; color: #202c42; border-radius: 18px 18px 0 0; }
.heading, .actions, .comment, .composer, .reply { display: flex; align-items: center; gap: 12px; }
.heading { justify-content: space-between; padding: 4px 8px 4px 18px; font-size: 16px; font-weight: 650; border-bottom: 1px solid #edf0f5; }
.heading button { padding: 10px; display: flex; }
.list { min-height: 0; height: 48vh; }
.comment { align-items: flex-start; padding: 16px 14px 0; }
.avatar { width: 34px; height: 34px; background: #537776; border-radius: 50%; color: white; text-align: center; font-size: 14px; line-height: 34px; }
.copy { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.byline, .actions, .like, .reply { color: #5b6980; font-size: 12px; }
.byline text { color: #ad4300; background: #fff2e9; margin-left: 4px; padding: 1px 4px; }
.body { display: block; margin-top: 5px; line-height: 1.55; white-space: pre-wrap; font-size: 15px; }
.actions { flex-wrap: wrap; gap: 0 12px; min-height: 36px; }
.actions button { padding: 9px 3px; }
.like { display: flex; flex-direction: column; align-items: center; min-width: 34px; padding: 6px; }
.state { padding: 24px 16px; color: #5b6980; text-align: center; font-size: 14px; }
.reply, .error { justify-content: space-between; padding: 8px 16px; background: #f5f7fb; }
.reply text { overflow-wrap: anywhere; }
.reply button { flex-shrink: 0; }
.error { font-size: 13px; color: #a94c00; }
.composer { border-top: 1px solid #edf0f5; padding: 10px 16px; font-size: 14px; }
.input { flex: 1; box-sizing: border-box; max-height: 102px; min-height: 39px; padding: 9px 14px; border-radius: 18px; background: #f4f6fa; }
.send { min-width: 60px; line-height: 38px; border-radius: 19px; color: white; background: #e95a0a; }
.send[disabled] { background: #c8d1de; color: white; }
</style>
