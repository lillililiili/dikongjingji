<script setup lang="ts">
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { refreshMessageUnread } from '@/app-shell/state/root-tab-badges'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { MESSAGE_CENTER_PATH } from '@/app-shell/navigation/root-tabs'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { buildProviderPageUrl } from '@/features/proservice/navigation/proservice-routes'
import { createChatSession, type ChatState } from '@/features/support/application/chat-session'
import { createSupportKey } from '@/features/support/application/chat-view'
import { supportCardTargetUrl } from '@/features/support/application/support-card'
import { SUPPORT_PREVIEW_ENABLED } from '@/features/support/application/support-preview'
import { supportApi } from '@/features/support/data/support-api-client'
import { customerRealtime } from '@/features/support/data/support-realtime-client'
import type { ConnectionState } from '@/features/support/application/support-realtime'
import type { SupportApi } from '@/features/support/data/support-api'
import type { SupportCard } from '@/features/support/domain/support'
import {
  buildSupportChatUrl,
  buildSupportHelpUrl,
  buildSupportOpenUrl,
  parseSupportChatQuery,
  type SupportChatQuery,
} from '@/features/support/navigation/support-routes'
import SupportChatPage from '@/features/support/presentation/chat/SupportChatPage.vue'
import SupportUnavailable from '@/features/support/presentation/shared/SupportUnavailable.vue'
import { useCurrentCityStore } from '@/shared/city/state/current-city'

const state = ref<ChatState>({ kind: 'loading' })
const query = ref<SupportChatQuery | null>(null)
const cityStore = useCurrentCityStore()
let leaving = false
let visible = false
let readingLatest = true
let owner: string | null = null
const connection = ref<ConnectionState>('connecting')

const realtime = customerRealtime({
  accepts: change => change.conversationId === stateConversationId(),
  sync: async () => { await session.refresh() },
  onState: value => { connection.value = value },
})

function stateConversationId(): string | null {
  return state.value.kind === 'ready' ? state.value.conversation.conversationId : null
}

const sendMessage: SupportApi['sendMessage'] = (token, id, key, body) =>
  realtime.send(id, key, body, () => supportApi.sendMessage(token, id, key, body))

const session = createChatSession({
  api: { ...supportApi, sendMessage },
  visible: () => visible && !leaving,
  readingLatest: () => readingLatest,
  getAccessToken: () => getBookingAuthContext().getAccessToken(),
  getState: () => state.value,
  setState: (next) => {
    state.value = next
    if (next.kind === 'login' && visible) openLogin()
  },
  createKey: createSupportKey,
  onRead: () => { void refreshMessageUnread() },
})

function cityCode(): string | null {
  return cityStore.currentCity?.code ?? (import.meta.env.VITE_INSPECTION_DEFAULT_CITY_CODE?.trim() || null)
}

function currentUrl(): string {
  const value = query.value
  if (!value) return MESSAGE_CENTER_PATH
  return value.target
    ? buildSupportOpenUrl(value.target, value.card)
    : buildSupportChatUrl(value.conversationId, value.card)
}

function openLogin(): void {
  if (leaving) return
  leaving = true
  realtime.stop()
  uni.redirectTo({ url: buildInspectionLoginUrl(currentUrl()) })
}

function suspend(): void {
  visible = false
  realtime.stop()
}

async function start(): Promise<void> {
  const value = query.value
  if (!value) {
    state.value = { kind: 'missing' }
    return
  }
  if (!value.target) {
    if (stateConversationId() !== value.conversationId) await session.load(value.conversationId)
    if (visible && !leaving && state.value.kind === 'ready') realtime.start()
    return
  }
  // Opened by counterpart: open (or make) the conversation, then stand on its id so back, reload
  // and the login return all come to the same conversation.
  const conversationId = await session.open(value.target)
  if (conversationId && visible && !leaving) {
    leaving = true
    uni.redirectTo({ url: buildSupportChatUrl(conversationId, value.card) })
  }
}

// The page clears its input only when the session took the text (sent or waiting for the
// conversation to open); otherwise it says so and keeps the draft.
function sendText(text: string, done: (accepted: boolean) => void): void {
  done(session.sendText(text))
}

function followLatest(value: boolean): void {
  readingLatest = value
  if (value) void session.readVisible()
}

function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  uni.reLaunch({ url: MESSAGE_CENTER_PATH })
}

function openCard(card: SupportCard): void {
  const url = supportCardTargetUrl(card, cityCode())
  if (url) uni.navigateTo({ url })
  else uni.showToast({ title: '请先选择所在城市', icon: 'none' })
}

function peerAction(kind: 'HELP' | 'PROVIDER'): void {
  if (kind === 'HELP') {
    uni.navigateTo({ url: buildSupportHelpUrl() })
    return
  }
  const current = state.value.kind === 'ready' ? state.value.conversation.counterpart : null
  const city = cityCode()
  if (current?.organizationId && city) uni.navigateTo({ url: buildProviderPageUrl(current.organizationId, city) })
}

// The merchant or provider cannot be reached: the platform support takes the same card.
function openPlatform(): void {
  leaving = true
  realtime.stop()
  uni.redirectTo({ url: buildSupportOpenUrl({ kind: 'PLATFORM' }, query.value?.card ?? null) })
}

onLoad((options) => {
  query.value = parseSupportChatQuery(options as Record<string, unknown> | undefined)
})

onShow(() => {
  if (!SUPPORT_PREVIEW_ENABLED) return
  leaving = false
  visible = true
  const account = getBookingAuthContext().getPrincipalId()
  if (account !== owner) {
    owner = account
    readingLatest = true
    session.reset()
  }
  void start()
})

onHide(suspend)
onUnload(() => {
  leaving = true
  suspend()
})
</script>

<template>
  <SupportChatPage
    v-if="SUPPORT_PREVIEW_ENABLED"
    :state="state"
    :connection="connection"
    :card="query?.card ?? null"
    @back="goBack"
    @retry-load="start"
    @send-text="sendText"
    @send-card="session.sendCard"
    @retry-send="session.retry"
    @load-older="session.loadOlder"
    @follow-latest="followLatest"
    @open-card="openCard"
    @peer-action="peerAction"
    @open-platform="openPlatform"
  />
  <SupportUnavailable v-else text="客服会话尚未开通" />
</template>
