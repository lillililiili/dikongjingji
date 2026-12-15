<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
import { ArrowLeft, ChatDotRound, Document, Headset, Promotion } from '@element-plus/icons-vue'

import { ApiRequestError, errorMessage } from '@/core/http/api-error'
import { showError } from '@/core/ui/feedback'
import { charCount, formatDateTime } from '@/core/ui/format'
import DeskConnectionStatus from './DeskConnectionStatus.vue'
import ReceptionActions from './ReceptionActions.vue'
import { useDeskRealtime } from './use-desk-realtime'
import { openReplyDraft } from './desk-reply-drafts'

import {
  CARD_TYPE_LABELS,
  COUNTERPART_LABELS,
  mergeMessages,
  REPLY_MAX,
  replyError,
  type DeskConversation,
  type SupportDeskApi,
  type SupportMessage,
} from './support-desk-api'

/**
 * 一个会话：进来读最新一页并标为已读，“更早的消息”按 before 往前翻；回复 ≤500 字，带幂等键
 * （同一次填写重试用同一个键，发出去之后换新的）。
 */
const props = defineProps<{
  api: SupportDeskApi
  conversationId: string
  embedded?: boolean
}>()
const emit = defineEmits<{ back: []; assignmentChanged: []; read: [] }>()

const conversation = shallowRef<DeskConversation | null>(null)
const messages = shallowRef<SupportMessage[]>([])
const nextBefore = ref<number | null>(null)
const loading = ref(true)
const loadingEarlier = ref(false)
const error = ref('')
const accessGone = ref(false)
const assignment = computed(() => conversation.value?.assignment)
const canReply = computed(() => !!conversation.value && !accessGone.value
  && (conversation.value.counterpartKind !== 'PLATFORM' || assignment.value?.canReply === true))
const problem = ref('')
const { draft, sending, submit } = openReplyDraft(props.api.side, props.conversationId)
const composing = ref(false)
const inputId = useId()
const shortcut = /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘ + Enter' : 'Ctrl + Enter'
const displayMessages = computed(() => {
  let previousDay = ''
  return messages.value.map(message => {
    const timestamp = formatDateTime(message.sentAt)
    const date = timestamp.slice(0, 10)
    const firstOfDay = previousDay !== date
    previousDay = date
    return { message, date, firstOfDay, time: timestamp.slice(11) }
  })
})
const customerInitial = computed(() => Array.from(conversation.value?.customer.name.trim() ?? '')[0] || '客')
const senderLabel = computed(() => conversation.value?.counterpartKind === 'PLATFORM' ? '平台客服' : '机构客服')
const viewport = ref<HTMLElement | null>(null)
const newMessagesBelow = ref(false)
let latestFetched = 0
let active = true
let revision = 0
onBeforeUnmount(() => { active = false })

function nearBottom(): boolean {
  const box = viewport.value
  return !box || box.scrollHeight - box.scrollTop - box.clientHeight < 48
}

function scrollToLatest() {
  if (viewport.value) viewport.value.scrollTop = viewport.value.scrollHeight
  newMessagesBelow.value = false
}

function reachedLatest(): void {
  if (!nearBottom() || !newMessagesBelow.value) return
  newMessagesBelow.value = false
  void live.refresh()
}

function showLatest(): void {
  const hadNew = newMessagesBelow.value
  scrollToLatest()
  if (hadNew) void live.refresh()
}

async function load(): Promise<void> {
  const current = revision
  const first = !conversation.value
  loading.value = first
  error.value = ''
  try {
    const latest = await props.api.messages(props.conversationId)
    let page = latest
    const incoming = [...latest.items]
    // Fill every missed page after a disconnection, even if a later reply was
    // already appended locally from its send acknowledgement.
    while (active && latestFetched > 0 && page.hasMore && page.nextBefore !== null
      && page.nextBefore > latestFetched + 1) {
      const before = page.nextBefore
      page = await props.api.messages(props.conversationId, before)
      incoming.push(...page.items)
      if (page.nextBefore !== null && page.nextBefore >= before) throw new Error('消息分页异常，请重试')
    }
    if (!active || current !== revision) return
    const follow = first || nearBottom()
    const hasNew = incoming.some(item => item.seq > latestFetched)
    conversation.value = latest.conversation
    accessGone.value = false
    messages.value = mergeMessages(messages.value, incoming)
    if (first || !latestFetched) nextBefore.value = latest.hasMore ? latest.nextBefore : null
    latestFetched = latest.items.at(-1)?.seq ?? latestFetched
    await nextTick()
    if (follow) scrollToLatest()
    else if (hasNew) newMessagesBelow.value = true
    if (follow && canReply.value && active && !document.hidden && latest.conversation.unreadCount > 0) {
      const read = await props.api.read(props.conversationId)
      if (active && current === revision) { conversation.value = read; emit('read') }
    }
  } catch (failure) {
    if (!active || current !== revision) return
    if (props.api.side === 'platform' && failure instanceof ApiRequestError && [403, 404].includes(failure.status)) {
      clearHistory()
      accessGone.value = true
    }
    error.value = errorMessage(failure)
    throw failure
  } finally {
    loading.value = false
  }
}

const live = useDeskRealtime(props.api, load, change => change.reason !== 'read' && change.conversationId === props.conversationId)

function clearHistory() {
  ++revision
  conversation.value = null
  messages.value = []
  nextBefore.value = null
  latestFetched = 0
  newMessagesBelow.value = false
}
function assignmentChanged() {
  clearHistory()
  emit('assignmentChanged')
  void live.refresh()
}

async function loadEarlier(): Promise<void> {
  if (nextBefore.value === null || loadingEarlier.value || loading.value) return
  const current = revision
  loadingEarlier.value = true
  try {
    const page = await props.api.messages(props.conversationId, nextBefore.value)
    if (!active || current !== revision) return
    const height = viewport.value?.scrollHeight ?? 0
    messages.value = mergeMessages(messages.value, page.items)
    nextBefore.value = page.hasMore ? page.nextBefore : null
    await nextTick()
    if (viewport.value) viewport.value.scrollTop += viewport.value.scrollHeight - height
  } catch (failure) {
    showError(failure)
  } finally {
    loadingEarlier.value = false
  }
}

async function send(): Promise<void> {
  if (sending.value || !canReply.value) return
  const message = replyError(draft.value)
  problem.value = message ?? ''
  if (message) return
  const current = revision
  try {
    const sent = await submit(live.reply)
    if (!sent || !active || current !== revision) return
    messages.value = mergeMessages(messages.value, [sent])
    await nextTick()
    showLatest()
  } catch (failure) {
    if (active) {
      showError(failure)
      if (props.api.side === 'platform' && failure instanceof ApiRequestError && [403, 404, 409].includes(failure.status)) void live.refresh()
    }
  }
}

function onReplyKey(event: KeyboardEvent) {
  if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey)
    || event.repeat || event.isComposing || composing.value || event.keyCode === 229) return
  event.preventDefault()
  void send()
}

watch(draft, () => {
  if (problem.value) problem.value = ''
})

defineExpose({ load: live.refresh })
</script>

<template>
  <section class="thread" :class="{ 'thread--embedded': embedded }" aria-label="客户会话">
    <header v-if="conversation || embedded" class="thread__head">
      <button v-if="embedded" class="thread__back" type="button" data-testid="thread-back"
        aria-label="返回会话列表" title="返回会话列表" @click="$emit('back')">
        <el-icon><ArrowLeft /></el-icon>
      </button>
      <template v-if="conversation">
        <span class="thread__avatar" aria-hidden="true">{{ customerInitial }}</span>
        <div class="thread__identity">
          <div class="thread__title">
            <h2>{{ conversation.customer.name }}</h2>
            <span v-if="!embedded || conversation.counterpartKind !== 'PLATFORM'" class="thread__kind">
              {{ COUNTERPART_LABELS[conversation.counterpartKind] }}
            </span>
          </div>
          <div v-if="assignment" class="thread__since" data-testid="reception-owner">
            {{ assignment.state === 'WAITING' ? '等待分配客服' : assignment.state === 'ENDED' ? '接待已结束' : '接待中' }}
            <template v-if="assignment.operatorName"> · 负责人 {{ assignment.operatorName }}</template>
          </div>
          <div v-else class="thread__since">会话开始于 {{ formatDateTime(conversation.createdAt) }}</div>
        </div>
        <ReceptionActions v-if="assignment" :conversation-id="conversationId" :customer="conversation.customer.name"
          :assignment="assignment" @changed="assignmentChanged" />
      </template>
      <strong v-else>客户会话</strong>
      <DeskConnectionStatus v-if="!embedded" :state="live.state.value" />
    </header>

    <div v-if="!conversation" v-loading="loading" class="thread__initial" aria-live="polite">
      <div v-if="accessGone" class="thread__notice" data-testid="reception-readonly" role="status">
        <p>此会话已不在你的接待范围。</p>
        <el-button v-if="embedded" @click="$emit('back')">返回会话列表</el-button>
      </div>
      <el-result v-else-if="error" icon="error" :title="error">
        <template #extra><el-button type="primary" @click="live.refresh">重新加载</el-button></template>
      </el-result>
    </div>
    <template v-else>
      <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon>
        <el-button size="small" @click="live.refresh">重新加载</el-button>
      </el-alert>

      <div class="thread__history">
        <div ref="viewport" class="thread__messages" role="region" aria-label="聊天记录" tabindex="0" @scroll="reachedLatest">
          <div v-if="messages.length" class="thread__earlier">
            <el-button v-if="nextBefore !== null" link type="primary" :loading="loadingEarlier" @click="loadEarlier">
              查看更早的消息
            </el-button>
            <span v-else>没有更早的消息了</span>
          </div>
          <div v-else class="thread__empty">
            <el-icon><ChatDotRound /></el-icon>
            <span>暂无聊天记录</span>
          </div>
          <template v-for="{ message, date, firstOfDay, time } in displayMessages" :key="message.messageId">
            <div v-if="firstOfDay" class="message__day"><span>{{ date }}</span></div>
            <div v-if="message.systemEvent === 'RECEPTION_ENDED'" class="system-message" data-testid="desk-system-message">
              <div class="system-message__meta">系统通知 <time :datetime="message.sentAt">{{ time }}</time></div>
              <span>{{ message.text }}</span>
            </div>
            <div v-else class="message" :class="message.mine ? 'message--mine' : 'message--customer'">
              <span class="message__avatar" aria-hidden="true">
                <el-icon v-if="message.mine"><Headset /></el-icon>
                <template v-else>{{ customerInitial }}</template>
              </span>
              <div class="message__body">
                <div class="message__meta">
                  <span>{{ message.senderSide === 'CUSTOMER' ? conversation.customer.name : senderLabel }}</span>
                  <time :datetime="message.sentAt">{{ time }}</time>
                </div>
                <div v-if="message.card" class="message__card">
                  <div class="message__card-kind">
                    <el-icon><Document /></el-icon>{{ CARD_TYPE_LABELS[message.card.type] }}
                  </div>
                  <strong class="message__card-title">{{ message.card.title }}</strong>
                  <div v-if="message.card.subtitle" class="message__card-subtitle">{{ message.card.subtitle }}</div>
                </div>
                <div v-else class="message__text">{{ message.text }}</div>
              </div>
            </div>
          </template>
        </div>
        <button v-if="newMessagesBelow" type="button" class="thread__latest" @click="showLatest">有新消息，回到最新 ↓</button>
      </div>

      <div v-if="canReply" class="thread__reply">
        <div class="thread__editor-title">
          <label :for="inputId">回复客户</label>
          <span class="thread__count" :class="{ 'problem': charCount(draft) > REPLY_MAX }">{{ charCount(draft) }} / {{ REPLY_MAX }}</span>
        </div>
        <textarea :id="inputId" v-model="draft" rows="2" placeholder="输入回复内容…"
          :aria-describedby="problem ? inputId + '-error' : undefined"
          :aria-invalid="Boolean(problem)"
          @compositionstart="composing = true" @compositionend="composing = false" @keydown="onReplyKey" />
        <div class="thread__actions">
          <span v-if="problem" :id="inputId + '-error'" role="alert" class="problem">{{ problem }}</span>
          <span v-else class="thread__shortcut">{{ shortcut }} 发送，Enter 换行</span>
          <el-button type="primary" :icon="Promotion" :loading="sending" :disabled="!draft.trim()" @click="send">发送</el-button>
        </div>
      </div>
      <p v-else class="thread__notice" data-testid="reception-readonly" role="status">
        {{ assignment?.state === 'ENDED' ? '本次接待已结束' : assignment?.state === 'WAITING' ? '等待客服接入' : '由当前负责人回复客户' }}
      </p>
    </template>
  </section>
</template>

<style scoped>
.thread {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: clamp(390px, calc(100dvh - 238px), 900px);
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--admin-border);
  border-radius: 8px;
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
}
.thread--embedded { height: 100%; min-height: 0; border: 0; border-radius: 0; }
.thread__head {
  display: flex; flex: 0 0 auto; align-items: center; gap: 12px;
  padding: 14px 20px; border-bottom: 1px solid var(--admin-border);
}
.thread__avatar, .message__avatar {
  display: grid; flex: none; width: 40px; height: 40px; place-items: center;
  border-radius: 11px; color: #235788; background: #e2eefb; font-weight: 650;
}
.thread__back {
  display: var(--desk-thread-back-display, none); flex: none; align-items: center; justify-content: center;
  width: 36px; height: 36px; border: 1px solid var(--admin-border); border-radius: 8px;
  color: var(--el-text-color-primary); background: var(--el-bg-color); cursor: pointer;
}
.thread__identity { flex: 1; min-width: 0; }
.thread__since { overflow-wrap: anywhere; }
.thread__title { display: flex; align-items: center; gap: 8px; }
.thread__title h2 {
  margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 17px; font-weight: 650; line-height: 1.45;
}
.thread__kind {
  flex: none; padding: 1px 6px; border-radius: 4px; background: var(--admin-brand-surface);
  color: var(--el-color-primary-dark-2); font-size: 11px;
}
.thread__since, .message__meta, .thread__count, .thread__earlier, .thread__shortcut, .message__card-subtitle {
  font-size: 12px; line-height: 1.6; color: var(--admin-text-secondary);
}
.thread__initial { flex: 1; min-height: 130px; }
.thread__notice { margin: 0; padding: 16px; border-top: 1px solid var(--admin-border); color: var(--admin-text-secondary); text-align: center; font-size: 13px; }
.thread__history { position: relative; flex: 1; min-height: 0; }
.thread__messages {
  box-sizing: border-box; display: flex; flex-direction: column; gap: 14px;
  height: 100%; padding: 16px 20px 20px; overflow: auto;
  overflow-anchor: none; overscroll-behavior: contain; background: var(--el-fill-color-lighter);
}
.thread__messages:focus-visible, .thread__back:focus-visible, .thread__latest:focus-visible {
  outline: 2px solid var(--el-color-primary); outline-offset: -2px;
}
.thread__earlier { align-self: center; }
.thread__empty { display: grid; place-items: center; gap: 8px; margin: auto; color: var(--admin-text-secondary); }
.thread__empty .el-icon { font-size: 24px; }
.message__day {
  display: flex; align-items: center; justify-content: center; gap: 9px;
  font-size: 11px; color: var(--admin-text-secondary); font-variant-numeric: tabular-nums;
}
.message__day::before, .message__day::after { content: ''; width: 25px; height: 1px; background: var(--admin-border); }
.system-message {
  align-self: center; max-width: min(90%, 540px); padding: 6px 12px;
  color: var(--admin-text-secondary); text-align: center; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere;
}
.system-message__meta { font-size: 12px; font-weight: 600; }
.system-message__meta time { margin-inline-start: 6px; font-weight: 400; font-variant-numeric: tabular-nums; }
.message { display: flex; align-items: flex-start; gap: 8px; max-width: min(86%, 640px); }
.message--customer { align-self: flex-start; }
.message--mine { align-self: flex-end; flex-direction: row-reverse; }
.message__avatar { width: 30px; height: 30px; border-radius: 8px; font-size: 13px; }
.message--mine .message__avatar { background: var(--admin-brand-surface); color: var(--el-color-primary); }
.message__body { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; }
.message--mine .message__body { align-items: flex-end; }
.message__meta { display: flex; gap: 8px; overflow-wrap: anywhere; font-size: 11px; }
.message__meta time { white-space: nowrap; font-variant-numeric: tabular-nums; }
.message__text, .message__card {
  box-sizing: border-box; max-width: 100%; padding: 8px 12px; border: 1px solid var(--admin-border);
  border-radius: 2px 10px 10px; background: var(--el-bg-color); overflow-wrap: anywhere;
  font-size: 14px; line-height: 1.6;
}
.message__text { white-space: pre-wrap; }
.message--mine .message__text { border-radius: 10px 2px 10px 10px; border-color: var(--el-color-primary-light-8); background: var(--admin-brand-surface); }
.message__card { padding: 10px 13px; }
.message__card-kind { display: flex; align-items: center; gap: 5px; color: var(--el-color-primary-dark-2); font-size: 12px; }
.message__card-title { display: block; margin: 4px 0 0; }
.thread__latest {
  position: absolute; right: 16px; bottom: 12px; padding: 7px 12px; cursor: pointer;
  border: 1px solid var(--el-color-primary-light-7); border-radius: 16px;
  background: var(--el-bg-color); color: var(--el-color-primary-dark-2); font: inherit; font-size: 12px;
}
.thread__reply { flex: 0 0 auto; padding: 12px 18px; border-top: 1px solid var(--admin-border); }
.thread__editor-title, .thread__actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.thread__editor-title label { font-size: 13px; font-weight: 600; }
.thread__count { font-variant-numeric: tabular-nums; }
.thread__reply textarea {
  display: block; box-sizing: border-box; width: 100%; min-height: 54px; margin: 6px 0; padding: 7px 10px;
  resize: none; border: 1px solid var(--admin-border); border-radius: 6px;
  background: var(--el-bg-color); color: inherit; font: inherit; font-size: 14px; line-height: 1.5;
}
.thread__reply textarea:focus { outline: 2px solid var(--el-color-primary); outline-offset: -1px; }
.thread__reply textarea::placeholder { color: var(--admin-text-secondary); }
.thread__actions .el-button { flex-shrink: 0; margin-left: auto; }
.problem { color: var(--el-color-danger-dark-2); font-size: 12px; }
@container (max-width:730px) {
  .thread--embedded .thread__back { display: inline-flex; }
  .thread__head { padding: 10px 12px; gap: 8px; }
  .thread__messages { padding: 12px; }
  .thread__reply { padding: 10px 12px; }
  .thread__shortcut { display: none; }
}
@container (max-width:480px) {
  .thread__head { flex-wrap: wrap; row-gap: 6px; }
  .thread__head :deep(.reception-actions) { flex: 0 0 100%; justify-content: flex-end; }
}
</style>
