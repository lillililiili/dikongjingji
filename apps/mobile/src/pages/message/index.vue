<script setup lang="ts">
import { onHide, onReachBottom, onShow, onUnload } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { messageTargetUrl } from '@/app-shell/navigation/message-destination'
import { useRootTabBadgeStore } from '@/app-shell/state/root-tab-badges'
import { ACTIVITY_PREVIEW_ENABLED } from '@/features/activity/application/activity-preview'
import { EXPERIENCE_PREVIEW_ENABLED } from '@/features/experience/application/experience-preview'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl, MESSAGE_TAB_PATH } from '@/features/inspection/navigation/inspection-routes'
import {
  createMessageCenter,
  type MessageCenterState,
} from '@/features/message/application/message-center'
import { currentInboxScope } from '@/features/message/application/inbox-scope-client'
import { SYSTEM_NOTICE_PREVIEW_ENABLED } from '@/features/message/application/notice-preview'
import { messageApi } from '@/features/message/data/message-api-client'
import type { MessageItem } from '@/features/message/domain/message'
import MessageCenterPage from '@/features/message/presentation/MessageCenterPage.vue'
import type { MessageConversationRow, MessageSquare } from '@/features/message/presentation/message-format'
import { toConversationRow } from '@/features/support/application/chat-view'
import { SUPPORT_PREVIEW_ENABLED } from '@/features/support/application/support-preview'
import { supportApi } from '@/features/support/data/support-api-client'
import { customerRealtime } from '@/features/support/data/support-realtime-client'
import { buildSupportChatUrl, buildSupportOpenUrl } from '@/features/support/navigation/support-routes'
import { TRADE_PREVIEW_ENABLED } from '@/features/trade/application/trade-preview'
import { createPagedListLoader, emptyPagedList } from '@/shared/list/paged-list-loader'

const markingRead = ref(false)
const unreadChats = ref(0)

// 交易物流 and 活动提醒 (R6-5) come with the trade and activity / venue previews, 系统通知 (S5-9) with
// the settings preview; public builds keep the 服务进度 square only.
const squares: MessageSquare[] = [
  ...(TRADE_PREVIEW_ENABLED ? ['TRADE_LOGISTICS' as const] : []),
  'SERVICE_PROGRESS',
  ...(ACTIVITY_PREVIEW_ENABLED || EXPERIENCE_PREVIEW_ENABLED ? ['ACTIVITY_REMINDER' as const] : []),
  ...(SYSTEM_NOTICE_PREVIEW_ENABLED ? ['SYSTEM_NOTICE' as const] : []),
]

const badgeStore = useRootTabBadgeStore()
const state = ref<MessageCenterState>(
  getBookingAuthContext().getAccessToken() ? { kind: 'loading' } : { kind: 'guest' },
)

const center = createMessageCenter({
  api: messageApi,
  getAccessToken: () => getBookingAuthContext().getAccessToken(),
  getState: () => state.value,
  setState: (next) => { state.value = next },
  onUnreadCount: (count) => badgeStore.setMessageUnread(count),
  getAccountKey: currentAccount,
  onReadError: () => uni.showToast({ title: '标记已读失败，请重试', icon: 'none' }),
  // Only a build that shows 系统通知 asks for them, with the App's current city; opened before any
  // page has resolved one, with the city the home page would fall back to.
  getInboxScope: currentInboxScope,
})

// 客服会话 (step G1, preview builds): the account's conversations, newest message first. The
// notifications below report a rejected login.
const conversations = ref(emptyPagedList<MessageConversationRow>())
let visibleAccount: string | null = null

function currentAccount(): string | null {
  const auth = getBookingAuthContext()
  const token = auth.getAccessToken()
  return token ? auth.getPrincipalId() ?? token : null
}

const conversationPager = createPagedListLoader<string | null, MessageConversationRow>({
  pageSize: 20,
  keyOf: (row) => row.conversationId,
  getState: () => conversations.value,
  setState: (next) => { conversations.value = next },
  async loadPage(account, page, size) {
    const token = getBookingAuthContext().getAccessToken()
    if (!SUPPORT_PREVIEW_ENABLED || !token || account !== currentAccount()) return { items: [], hasMore: false }
    try {
      const result = await supportApi.listConversations(token, page, size)
      if (account === currentAccount()) unreadChats.value = result.unreadCount
      const now = new Date()
      return { items: result.items.map((item) => toConversationRow(item, now)), hasMore: result.hasMore }
    } finally {
      if (account !== currentAccount() && visibleAccount === account) void loadConversations()
    }
  },
})

function loadConversations(): Promise<void> {
  return conversationPager.reload(currentAccount())
}

const realtime = customerRealtime({
  async sync() {
    await Promise.all([center.load(true), conversationPager.reload(currentAccount(), true)])
  },
})

function loadMore(): void {
  void center.loadMore()
  void conversationPager.loadMore()
}

function openConversation(conversationId: string): void {
  uni.navigateTo({ url: buildSupportChatUrl(conversationId) })
}

function contactPlatform(): void {
  uni.navigateTo({ url: buildSupportOpenUrl({ kind: 'PLATFORM' }) })
}

// A notification only carries stable ids; the page it opens reads the facts from the server. One
// whose target this version does not know is only marked read.
function openMessage(message: MessageItem): void {
  void center.markRead(message.id)
  const url = messageTargetUrl(message.target)
  if (url) uni.navigateTo({ url })
}

async function markSupportRead(token: string): Promise<void> {
  if (!SUPPORT_PREVIEW_ENABLED || !unreadChats.value) return
  // Read all pages before marking anything so changes in sort order cannot skip a chat.
  const unread = new Set<string>()
  let page = 1
  let more = true
  while (more && token === getBookingAuthContext().getAccessToken()) {
    const result = await supportApi.listConversations(token, page++, 20)
    result.items.forEach(row => { if (row.unreadCount) unread.add(row.conversationId) })
    more = result.hasMore && result.items.length > 0
  }
  if (token !== getBookingAuthContext().getAccessToken()) return
  const writes = await Promise.allSettled(Array.from(unread, id => supportApi.markRead(token, id)))
  if (token !== getBookingAuthContext().getAccessToken()) return
  await Promise.all([center.load(true), loadConversations()])
  if (writes.some(result => result.status === 'rejected')) throw new Error('客服消息未全部标记已读')
}

async function markAllRead(): Promise<void> {
  const token = getBookingAuthContext().getAccessToken()
  if (!token || markingRead.value) return
  markingRead.value = true
  try {
    const results = await Promise.allSettled([
      center.markAllRead(),
      markSupportRead(token),
    ])
    if (token === getBookingAuthContext().getAccessToken() && results.some(result => result.status === 'rejected')) {
      uni.showToast({ title: '部分消息未标记已读，请重试', icon: 'none' })
    }
  } finally {
    markingRead.value = false
  }
}

function openLogin(): void {
  // Login redirects to this secondary page. Replace the guest inbox so Back still reaches its source.
  uni.redirectTo({ url: buildInspectionLoginUrl(MESSAGE_TAB_PATH) })
}

onShow(() => {
  const account = currentAccount()
  if (account !== visibleAccount) {
    visibleAccount = account
    unreadChats.value = 0
    state.value = account ? { kind: 'loading' } : { kind: 'guest' }
    badgeStore.setMessageUnread(0)
  }
  void center.load()
  void loadConversations()
  if (SUPPORT_PREVIEW_ENABLED && account) realtime.start()
  else realtime.stop()
})

onHide(realtime.stop)
onUnload(realtime.stop)
onReachBottom(loadMore)
</script>

<template>
  <view>
    <MessageCenterPage
      :state="state"
      :marking-read="markingRead"
      :unread-chats="unreadChats"
      :conversations="SUPPORT_PREVIEW_ENABLED && currentAccount() ? conversations.items : null"
      :conversation-loading="SUPPORT_PREVIEW_ENABLED && !!currentAccount() && (conversations.status === 'idle' || conversations.status === 'loading')"
      :conversation-error="conversations.status === 'error'"
      :conversation-pagination="conversations"
      :squares="squares"
      @login="openLogin"
      @retry="center.load()"
      @retry-conversations="loadConversations"
      @open="openMessage"
      @mark-all-read="markAllRead"
      @load-more="loadMore"
      @open-conversation="openConversation"
      @contact-platform="contactPlatform"
    />
  </view>
</template>
