<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

import { newRequestUuid } from '@/core/http/request-id'
import { errorMessage } from '@/core/http/api-error'
import { showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import DeskConnectionStatus from './DeskConnectionStatus.vue'
import { useDeskRealtime } from './use-desk-realtime'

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
}>()

const conversation = shallowRef<DeskConversation | null>(null)
const messages = shallowRef<SupportMessage[]>([])
const nextBefore = ref<number | null>(null)
const loading = ref(false)
const loadingEarlier = ref(false)
const error = ref('')
const draft = ref('')
const problem = ref('')
const sending = ref(false)
const viewport = ref<HTMLElement | null>(null)
const newMessagesBelow = ref(false)
let latestFetched = 0
let active = true
let replyAttempt: { text: string; key: string } | undefined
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
    if (!active) return
    const follow = first || nearBottom()
    const hasNew = incoming.some(item => item.seq > latestFetched)
    conversation.value = latest.conversation
    messages.value = mergeMessages(messages.value, incoming)
    if (first || !latestFetched) nextBefore.value = latest.hasMore ? latest.nextBefore : null
    latestFetched = latest.items.at(-1)?.seq ?? latestFetched
    await nextTick()
    if (follow) scrollToLatest()
    else if (hasNew) newMessagesBelow.value = true
    if (follow && active && !document.hidden && latest.conversation.unreadCount > 0) {
      conversation.value = await props.api.read(props.conversationId)
    }
  } catch (failure) {
    error.value = errorMessage(failure)
    throw failure
  } finally {
    loading.value = false
  }
}

const live = useDeskRealtime(props.api, load, change => change.reason === 'message' && change.conversationId === props.conversationId)

async function loadEarlier(): Promise<void> {
  if (nextBefore.value === null || loadingEarlier.value || loading.value) return
  loadingEarlier.value = true
  try {
    const page = await props.api.messages(props.conversationId, nextBefore.value)
    if (!active) return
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
  if (sending.value || loading.value) return
  const message = replyError(draft.value)
  problem.value = message ?? ''
  if (message) return
  const text = draft.value.trim()
  if (replyAttempt?.text !== text) replyAttempt = { text, key: newRequestUuid() }
  sending.value = true
  try {
    const sent = await live.reply(props.conversationId, text, replyAttempt.key)
    if (!active) return
    messages.value = mergeMessages(messages.value, [sent])
    if (draft.value.trim() === text) draft.value = ''
    replyAttempt = undefined
    await nextTick()
    showLatest()
  } catch (failure) {
    if (active) showError(failure)
  } finally {
    sending.value = false
  }
}

watch(draft, () => {
  if (problem.value) problem.value = ''
})

defineExpose({ load: live.refresh })
</script>

<template>
  <div v-loading="loading" class="thread">
    <el-result v-if="error && !conversation" icon="error" :title="error">
      <template #extra><el-button type="primary" @click="live.refresh">重新加载</el-button></template>
    </el-result>

    <template v-if="conversation">
      <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon>
        <el-button size="small" @click="live.refresh">重新加载</el-button>
      </el-alert>
      <div class="thread__head">
        <strong>{{ conversation.customer.name }}</strong>
        <el-tag size="small" effect="plain">{{ COUNTERPART_LABELS[conversation.counterpartKind] }}</el-tag>
        <span class="muted">会话开始于 {{ formatDateTime(conversation.createdAt) }}</span>
        <DeskConnectionStatus :state="live.state.value" />
      </div>

      <div ref="viewport" class="thread__messages" @scroll="reachedLatest">
        <div class="thread__earlier">
          <el-button v-if="nextBefore !== null" link type="primary" :loading="loadingEarlier" @click="loadEarlier">
            更早的消息
          </el-button>
          <span v-else class="muted">没有更早的消息了</span>
        </div>
        <div
          v-for="message in messages"
          :key="message.messageId"
          class="message"
          :class="message.mine ? 'message--mine' : 'message--customer'"
        >
          <div class="message__meta">
            {{ message.senderSide === 'CUSTOMER' ? conversation.customer.name : '我方' }} · {{ formatDateTime(message.sentAt) }}
          </div>
          <div v-if="message.card" class="message__card">
            <el-tag size="small" type="warning" effect="plain">{{ CARD_TYPE_LABELS[message.card.type] }}</el-tag>
            <div class="message__card-title">{{ message.card.title }}</div>
            <div v-if="message.card.subtitle" class="muted">{{ message.card.subtitle }}</div>
          </div>
          <div v-else class="message__text">{{ message.text }}</div>
        </div>
      </div>
      <el-button v-if="newMessagesBelow" class="thread__latest" link type="primary" @click="showLatest">有新消息，回到最新</el-button>

      <div class="thread__reply">
        <el-input
          v-model="draft"
          type="textarea"
          :rows="3"
          :maxlength="REPLY_MAX"
          show-word-limit
          placeholder="回复客户。平台不交换手机号，请不要在这里留手机号；平台只协助沟通，不裁决。"
        />
        <div class="thread__actions">
          <span v-if="problem" class="problem">{{ problem }}</span>
          <el-button type="primary" :loading="sending" @click="send">发送</el-button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.thread {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 200px;
}

.thread__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border: 1px solid var(--admin-border);
  border-radius: 10px;
  background: #f8fafc;
}

.thread__messages {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 520px;
  padding: 16px;
  overflow-y: auto;
  overflow-anchor: none;
  border: 1px solid var(--admin-border);
  border-radius: 10px;
  background: linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%);
}
.thread__latest { align-self: center; }

.thread__earlier {
  text-align: center;
}

.message {
  max-width: 72%;
  padding: 10px 14px;
  border-radius: 12px;
  border: 1px solid var(--admin-border);
  background: #fff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

.message--mine {
  align-self: flex-end;
  border-color: color-mix(in srgb, var(--el-color-primary) 28%, #e2e8f0);
  background: var(--admin-brand-surface);
  border-bottom-right-radius: 4px;
}

.message--customer {
  align-self: flex-start;
  border-bottom-left-radius: 4px;
}

.message__meta {
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.message__text {
  white-space: pre-wrap;
  word-break: break-word;
}

.message__card-title {
  margin-top: 4px;
  font-weight: 600;
}

.thread__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 8px;
}

.problem {
  color: var(--el-color-danger);
  font-size: 13px;
}

.muted {
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
