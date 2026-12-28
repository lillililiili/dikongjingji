<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, ref, watch } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'
import { mpHeaderBarStyle } from '@/shared/ui/mp-nav-metrics'

const mpHeaderStyle = mpHeaderBarStyle()

import type { ChatState } from '../../application/chat-session'
import type { ConnectionState } from '../../application/support-realtime'
import { sendableSupportText, supportTextRefusal } from '../../application/chat-session'
import { SUPPORT_CARD_LABELS } from '../../application/support-card'
import { PLATFORM_WELCOME_TEXT, buildChatLines, describeChatPeer, type ChatLine } from '../../application/chat-view'
import type { SupportCard, SupportMessage } from '../../domain/support'

const props = defineProps<{
  state: ChatState
  connection: ConnectionState
  // The "关于什么" card the page was opened with; sent only when the customer taps 发送.
  card: SupportCard | null
}>()

const emit = defineEmits<{
  back: []
  retryLoad: []
  // `done(false)`: the conversation could not take it; the draft stays in the input.
  sendText: [text: string, done: (accepted: boolean) => void]
  sendCard: [card: SupportCard]
  retrySend: [localId: string]
  loadOlder: []
  followLatest: [value: boolean]
  openCard: [card: SupportCard]
  peerAction: [kind: 'HELP' | 'PROVIDER']
  openPlatform: []
}>()

const draft = ref('')
const composerKey = ref(0)
const scrollTarget = ref('')
const showNewMessages = ref(false)
const instance = getCurrentInstance()
let viewportHeight = 0
let following = true
let staleDraft: { value: string; until: number } | null = null

const ready = computed(() => (props.state.kind === 'ready' ? props.state : null))
const peer = computed(() => (ready.value ? describeChatPeer(ready.value.conversation.counterpart) : null))
const receptionLabels = {
  WAITING: '已收到消息，正在排队等候客服接入',
  ACTIVE: '客服已接入',
  ENDED: '本次接待已结束',
}
const subtitle = computed(() => {
  if (props.connection === 'reconnecting') return '连接中断，正在重连…'
  const state = ready.value?.conversation.receptionState
  return state ? receptionLabels[state] : peer.value?.sub
})
const lines = computed<ChatLine[]>(() =>
  // "今天 / 昨天" are read against the moment the lines are drawn.
  ready.value ? buildChatLines(ready.value.messages, ready.value.outgoing, new Date()) : [],
)
// The offered card, until it is sent in this visit or the customer already sent the same one.
const pendingCard = computed(() => {
  const current = ready.value
  const card = props.card
  if (!current || !card || current.cardSent) return null
  const alreadySent = current.messages.some((message) =>
    message.mine && message.card?.type === card.type && message.card.refId === card.refId)
  return alreadySent ? null : card
})
// Any text makes the button live: tapping it with a draft that cannot go says why (F05, F06).
const canSend = computed(() => draft.value.trim().length > 0)
// An empty conversation with the platform support opens with its greeting (not stored).
const showWelcome = computed(() => {
  const current = ready.value
  return Boolean(current && peer.value?.initial === null && current.messages.length === 0 && !current.hasOlder)
})

// Icons copied from the board Chat.
const ICONS = {
  back: 'M15 5l-7 7 7 7',
  note: 'M12 3l7 3v6c0 4.5-3 7.5-7 9c-4-1.5-7-4.5-7-9V6z',
  headset: 'M4 14v-2a8 8 0 1 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1zM17 19c0 1.5-2 2-5 2',
  alert: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7.5v5.5M12 16.5h.01',
  card: 'M4 9l2-5h12l2 5M4 9v11h16V9M4 9h16M9 20v-6h6v6',
}

// Over-long text is not cut down here: send() refuses it and says how long it is (F05).
function onInput(event: Event): void {
  const value = String((event as Event & { detail?: { value?: string } }).detail?.value ?? '')
  // uni-h5 throttles input by 100ms; a trailing input after send can restore the cleared draft and cancel value sync.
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
  const raw = draft.value
  const text = sendableSupportText(raw)
  if (!text) {
    const reason = supportTextRefusal(raw)
    if (reason) uni.showToast({ title: reason, icon: 'none' })
    return
  }
  emit('sendText', text, (accepted) => {
    if (accepted) {
      staleDraft = { value: raw, until: Date.now() + 250 }
      draft.value = ''
    } else {
      uni.showToast({ title: '会话还没打开，请稍后再发', icon: 'none' })
    }
  })
}

function cardOf(message: SupportMessage): SupportCard | null {
  return message.kind === 'CARD' ? message.card : null
}

watch(ready, async (current, previous) => {
  if (!current || previous || !instance?.proxy) return
  await nextTick()
  uni.createSelectorQuery().in(instance.proxy).select('.support-chat__log').boundingClientRect(rect => {
    if (rect && !Array.isArray(rect)) viewportHeight = rect.height ?? 0
  }).exec()
})

function onScroll(event: { detail: { scrollHeight: number; scrollTop: number } }) {
  if (!viewportHeight) return
  const atBottom = event.detail.scrollHeight - event.detail.scrollTop - viewportHeight < 48
  if (following !== atBottom) emit('followLatest', atBottom)
  following = atBottom
  if (following) showNewMessages.value = false
}

async function scrollTo(key: string) {
  scrollTarget.value = ''
  await nextTick()
  scrollTarget.value = key
}

function jumpToLatest() {
  void scrollTo(lastKey)
}

let lastKey = ''
let firstKey = ''
watch(lines, (next) => {
  const newLast = next.length ? next[next.length - 1].key : ''
  const newFirst = next.length ? next[0].key : ''
  if (newLast === lastKey && newFirst === firstKey) return
  if (firstKey && newFirst !== firstKey && newLast === lastKey) {
    void scrollTo(firstKey)
  } else if (newLast !== lastKey) {
    if (following || !lastKey || next[next.length - 1]?.kind === 'OUTGOING') {
      showNewMessages.value = false
      void scrollTo(newLast)
    } else showNewMessages.value = true
  }
  lastKey = newLast
  firstKey = newFirst
})
</script>

<template>
  <view class="support-chat" data-testid="support-chat" :data-state="state.kind">
    <view class="support-chat__header" :style="mpHeaderStyle">
      <button class="support-chat__back" data-testid="support-chat-back" aria-label="返回" @click="emit('back')">
        <LineIcon :d="ICONS.back" :size="24" color="#202c42" />
      </button>
      <view class="support-chat__peer">
        <text class="support-chat__title" data-testid="support-chat-title">{{ peer?.title ?? '客服' }}</text>
        <text v-if="peer" class="support-chat__sub" data-testid="support-reception-status" aria-live="polite">{{ subtitle }}</text>
      </view>
      <button
        v-if="peer?.action"
        class="support-chat__peer-action"
        data-testid="support-chat-peer-action"
        @click="emit('peerAction', peer.action.kind)"
      >
        <text>{{ peer.action.label }}</text>
      </button>
    </view>

    <view v-if="state.kind === 'loading' || state.kind === 'login'" class="support-chat__state" aria-label="正在加载">
      <view class="support-chat__skeleton" />
      <view class="support-chat__skeleton support-chat__skeleton--right" />
    </view>

    <view v-else-if="state.kind === 'error'" class="support-chat__state" data-testid="support-chat-error">
      <text class="support-chat__state-title">会话没有加载出来，请稍后重试</text>
      <button class="support-chat__state-action" data-testid="support-chat-retry" @click="emit('retryLoad')">重新加载</button>
    </view>

    <view v-else-if="state.kind === 'missing'" class="support-chat__state" data-testid="support-chat-missing">
      <text class="support-chat__state-title">没有这个会话</text>
      <button class="support-chat__state-action" data-testid="support-chat-platform" @click="emit('openPlatform')">联系平台客服</button>
    </view>

    <view v-else-if="state.kind === 'unavailable'" class="support-chat__state" data-testid="support-chat-unavailable">
      <text class="support-chat__state-title">对方暂时不能在线沟通</text>
      <text class="support-chat__state-copy">可以先联系平台客服，我们协助你沟通</text>
      <button class="support-chat__state-action" data-testid="support-chat-platform" @click="emit('openPlatform')">联系平台客服</button>
    </view>

    <template v-else-if="ready && peer">
      <scroll-view
        class="support-chat__log"
        scroll-y
        role="log"
        aria-label="会话记录"
        :scroll-into-view="scrollTarget"
        data-testid="support-chat-log"
        @scroll="onScroll"
        @scrolltoupper="emit('loadOlder')"
      >
        <view class="support-chat__thread">
          <button
            v-if="ready.hasOlder"
            class="support-chat__older"
            data-testid="support-chat-older"
            :disabled="ready.loadingOlder"
            @click="emit('loadOlder')"
          >
            {{ ready.loadingOlder ? '正在加载…' : ready.olderFailed ? '加载失败，点此重试' : '查看更早的消息' }}
          </button>
          <view class="support-chat__note">
            <LineIcon :d="ICONS.note" :size="13" color="#738096" :stroke-width="2" />
            <text>{{ peer.note }}</text>
          </view>
          <view v-if="showWelcome" class="support-chat__row" data-testid="support-chat-welcome">
            <view class="support-chat__avatar">
              <LineIcon :d="ICONS.headset" :size="20" color="#ff6a00" />
            </view>
            <text class="support-chat__bubble support-chat__bubble--theirs">{{ PLATFORM_WELCOME_TEXT }}</text>
          </view>
          <template v-for="line in lines" :key="line.key">
            <text v-if="line.kind === 'TIME'" :id="line.key" class="support-chat__time">{{ line.text }}</text>
            <view
              v-else-if="line.kind === 'MESSAGE' && line.message.systemEvent === 'RECEPTION_ENDED'"
              :id="line.key"
              class="support-chat__system"
              data-testid="support-chat-system"
            >
              <text class="support-chat__system-label">系统通知</text>
              <text>{{ line.message.text }}</text>
            </view>
            <view
              v-else-if="line.kind === 'MESSAGE'"
              :id="line.key"
              :class="['support-chat__row', { 'support-chat__row--mine': line.message.mine }]"
              :data-testid="`support-message-${line.message.seq}`"
              :data-mine="line.message.mine"
            >
              <view v-if="!line.message.mine" class="support-chat__avatar">
                <LineIcon v-if="peer.initial === null" :d="ICONS.headset" :size="20" color="#ff6a00" />
                <text v-else>{{ peer.initial }}</text>
              </view>
              <button
                v-if="cardOf(line.message)"
                class="support-chat__card"
                :data-testid="`support-card-${line.message.seq}`"
                @click="emit('openCard', cardOf(line.message) as SupportCard)"
              >
                <view class="support-chat__card-icon">
                  <LineIcon :d="ICONS.card" :size="24" color="#ff6a00" />
                </view>
                <view class="support-chat__card-copy">
                  <text class="support-chat__card-title">{{ (cardOf(line.message) as SupportCard).title }}</text>
                  <text class="support-chat__card-sub">
                    {{ SUPPORT_CARD_LABELS[(cardOf(line.message) as SupportCard).type] }}{{ (cardOf(line.message) as SupportCard).subtitle ? ` · ${(cardOf(line.message) as SupportCard).subtitle}` : '' }}
                  </text>
                </view>
              </button>
              <view
                v-else
                :class="['support-chat__bubble', line.message.mine ? 'support-chat__bubble--mine' : 'support-chat__bubble--theirs']"
              >{{ line.message.text }}</view>
            </view>
            <view
              v-else
              :id="line.key"
              class="support-chat__row support-chat__row--mine support-chat__row--outgoing"
              data-testid="support-outgoing"
              :data-status="line.outgoing.status"
            >
              <button
                v-if="line.outgoing.status === 'FAILED'"
                class="support-chat__failed"
                data-testid="support-outgoing-retry"
                aria-label="发送失败，点击重试"
                @click="emit('retrySend', line.outgoing.localId)"
              >
                <LineIcon :d="ICONS.alert" :size="18" color="#d64f67" :stroke-width="2" />
              </button>
              <text v-else class="support-chat__sending">发送中</text>
              <view v-if="'card' in line.outgoing.body" class="support-chat__card support-chat__card--pending">
                <view class="support-chat__card-icon">
                  <LineIcon :d="ICONS.card" :size="24" color="#ff6a00" />
                </view>
                <view class="support-chat__card-copy">
                  <text class="support-chat__card-title">{{ line.outgoing.body.card.title }}</text>
                  <text class="support-chat__card-sub">{{ SUPPORT_CARD_LABELS[line.outgoing.body.card.type] }}</text>
                </view>
              </view>
              <view v-else class="support-chat__bubble support-chat__bubble--mine">{{ line.outgoing.body.text }}</view>
            </view>
          </template>
        </view>
      </scroll-view>

      <button v-if="showNewMessages" class="support-chat__latest" role="button" aria-label="查看新消息" @click="jumpToLatest">查看新消息 ↓</button>

      <view v-if="pendingCard" class="support-chat__pin" data-testid="support-chat-pending-card">
        <button class="support-chat__pin-copy" @click="emit('openCard', pendingCard)">
          <view class="support-chat__pin-icon">
            <LineIcon :d="ICONS.card" :size="22" color="#ff6a00" />
          </view>
          <view class="support-chat__card-copy">
            <text class="support-chat__card-title">{{ pendingCard.title }}</text>
            <text class="support-chat__card-sub">
              {{ SUPPORT_CARD_LABELS[pendingCard.type] }}{{ pendingCard.subtitle ? ` · ${pendingCard.subtitle}` : '' }}
            </text>
          </view>
        </button>
        <button class="support-chat__pin-send" data-testid="support-chat-send-card" @click="emit('sendCard', pendingCard)">发送</button>
      </view>

      <view class="support-chat__composer">
        <textarea
          :key="composerKey"
          class="support-chat__input"
          data-testid="support-chat-input"
          aria-label="输入消息"
          :value="draft"
          :maxlength="-1"
          auto-height
          :placeholder="peer.placeholder"
          placeholder-class="support-chat__placeholder"
          @focus="onFocus"
          @input="onInput"
          @blur="onInput"
        />
        <button
          :class="['support-chat__send', { 'support-chat__send--off': !canSend }]"
          data-testid="support-chat-send"
          :disabled="!canSend"
          @click="send()"
        >
          发送
        </button>
      </view>
    </template>
  </view>
</template>

<style scoped>
/* Sizes and colours follow the 2026-11-14 prototype board Chat (390 wide). */
.support-chat {
  display: flex;
  height: 100vh;
  flex-direction: column;
  overflow: hidden;
  color: #202c42;
  background: #f5f7fc;
}

button {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: normal;
  text-align: left;
}

button::after {
  border: 0;
}

.support-chat__header {
  display: flex;
  flex-shrink: 0;
  padding: calc(var(--status-bar-height) + 8px) 16px 8px 8px;
  align-items: center;
  gap: 4px;
  border-bottom: 1px solid #f0f1f3;
  /* The page head of the light theme (theme-page-head). */
  background: linear-gradient(125deg, #fff9f3, #f3f7ff 65%, #edf9f4);
}

.support-chat__back {
  display: flex;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}

.support-chat__peer {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.support-chat__title {
  overflow: hidden;
  font-size: 18px;
  font-weight: 700;
  line-height: 25px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.support-chat__sub {
  overflow: hidden;
  color: #738096;
  font-size: 12px;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.support-chat__peer-action {
  display: flex;
  height: 44px;
  flex-shrink: 0;
  align-items: center;
}

.support-chat__peer-action text {
  height: 32px;
  padding: 0 14px;
  box-sizing: border-box;
  border: 1px solid #e5ebf3;
  border-radius: 999px;
  color: #536178;
  background: #ffffff;
  font-size: 13px;
  line-height: 30px;
  white-space: nowrap;
}

.support-chat__log {
  min-height: 0;
  flex: 1;
}

.support-chat__latest {
  align-self: center;
  padding: 8px 16px;
  color: #9b4200;
  background: #fff0df;
  border-radius: 20px;
  font-size: 13px;
}

.support-chat__thread {
  display: flex;
  padding: 14px 16px;
  flex-direction: column;
  gap: 14px;
}

.support-chat__older {
  align-self: center;
  min-height: 32px;
  padding: 0 12px;
  color: #536178;
  font-size: 12px;
}

.support-chat__note {
  display: flex;
  max-width: 100%;
  padding: 5px 10px;
  align-self: center;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  border-radius: 8px;
  color: #627187;
  background: #eef0f3;
  font-size: 12px;
  line-height: 17px;
}

.support-chat__time {
  align-self: center;
  color: #91a0b4;
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
}

.support-chat__system {
  display: flex;
  max-width: 90%;
  align-self: center;
  flex-direction: column;
  gap: 2px;
  color: #536178;
  text-align: center;
  font-size: 13px;
  line-height: 19px;
  overflow-wrap: anywhere;
}

.support-chat__system-label {
  font-size: 12px;
  font-weight: 600;
}

.support-chat__row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.support-chat__row--mine {
  justify-content: flex-end;
}

.support-chat__row--outgoing {
  align-items: center;
}

.support-chat__avatar {
  display: flex;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: #ff6a00;
  background: #fff0e3;
  font-size: 15px;
  font-weight: 700;
}

.support-chat__bubble {
  max-width: 258px;
  padding: 9px 12px;
  box-sizing: border-box;
  font-size: 14px;
  line-height: 21px;
  white-space: pre-wrap;
  word-break: break-word;
}

.support-chat__bubble--theirs {
  border-radius: 4px 14px 14px 14px;
  background: #ffffff;
}

.support-chat__bubble--mine {
  border: 1px solid #ffd8b8;
  border-radius: 14px 4px 14px 14px;
  background: #fff0e3;
}

.support-chat__card {
  display: flex;
  width: 258px;
  max-width: calc(100% - 44px);
  padding: 10px;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
  border-radius: 12px;
  color: #202c42;
  background: #ffffff;
  box-shadow: var(--app-card-shadow);
}

.support-chat__card--pending {
  opacity: 0.7;
}

.support-chat__card-icon,
.support-chat__pin-icon {
  display: flex;
  width: 52px;
  height: 52px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: #fff0e3;
}

.support-chat__pin-icon {
  width: 44px;
  height: 44px;
}

.support-chat__card-icon,
.support-chat__pin-icon {
  overflow: hidden;
}

.support-chat__card-image {
  width: 100%;
  height: 100%;
}

/* A product cut-out on the tint the mall uses for it. */
.support-chat__card-icon--contain {
  background: #f0edff;
}

.support-chat__card-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 3px;
}

.support-chat__card-title {
  overflow: hidden;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.support-chat__card-sub {
  overflow: hidden;
  color: #627187;
  font-size: 12px;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.support-chat__sending {
  flex-shrink: 0;
  color: #91a0b4;
  font-size: 12px;
}

.support-chat__failed {
  display: flex;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}

.support-chat__pin {
  display: flex;
  flex-shrink: 0;
  margin: 0 16px 8px;
  padding: 8px 10px;
  align-items: center;
  gap: 10px;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: var(--app-card-shadow);
}

.support-chat__pin-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 10px;
  color: #202c42;
}

.support-chat__pin-send {
  height: 36px;
  flex-shrink: 0;
  padding: 0 16px;
  box-sizing: border-box;
  border: 1px solid #ff6a00;
  border-radius: 999px;
  color: #ba470b;
  background: #ffffff;
  font-size: 13px;
  line-height: 34px;
  white-space: nowrap;
}

.support-chat__composer {
  display: flex;
  flex-shrink: 0;
  padding: 8px 16px calc(24px + env(safe-area-inset-bottom)) 16px;
  align-items: flex-end;
  gap: 8px;
  border-top: 1px solid #e5ebf3;
  background: #ffffff;
}

.support-chat__input {
  width: auto;
  min-width: 0;
  max-height: 120px;
  flex: 1;
  padding: 10px 14px;
  overflow-y: auto;
  box-sizing: border-box;
  border-radius: 20px;
  color: #202c42;
  background: #eef2f8;
  font-size: 14px;
  line-height: 20px;
}

.support-chat__send {
  height: 36px;
  flex-shrink: 0;
  padding: 0 16px;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 14px;
  font-weight: 500;
  line-height: 36px;
  white-space: nowrap;
}

.support-chat__send--off,
.support-chat__send[disabled] {
  color: #ffffff;
  background: #c9d3e1;
}

.support-chat__state {
  display: flex;
  margin: 16px;
  padding: 40px 16px;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  border-radius: 14px;
  background: #ffffff;
  text-align: center;
}

.support-chat__state-title {
  font-size: 15px;
  font-weight: 500;
  line-height: 21px;
}

.support-chat__state-copy {
  color: #627187;
  font-size: 13px;
  line-height: 19px;
}

.support-chat__state-action {
  height: 40px;
  margin-top: 8px;
  padding: 0 24px;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 14px;
  font-weight: 500;
  line-height: 40px;
  text-align: center;
}

.support-chat__skeleton {
  width: 70%;
  height: 40px;
  border-radius: 14px;
  background: #eef2f8;
}

.support-chat__skeleton--right {
  align-self: flex-end;
}
</style>
