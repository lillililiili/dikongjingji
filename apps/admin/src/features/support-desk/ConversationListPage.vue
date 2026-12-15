<script setup lang="ts">
import { ChatDotRound, ChatLineRound, Close, Search } from '@element-plus/icons-vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import { formatDateTime } from '@/core/ui/format'
import { usePagedList } from '@/core/ui/use-paged-list'

import ConversationThread from './ConversationThread.vue'
import { useDeskNotice } from './desk-unread-notice'
import DeskConnectionStatus from './DeskConnectionStatus.vue'
import {
  COUNTERPART_LABELS,
  createSupportDeskApi,
  lastMessageLabel,
  type CounterpartKind,
  type DeskConversation,
  type DeskConversationPage,
  type DeskQueue,
  type DeskSort,
} from './support-desk-api'
import { provideDeskRealtime } from './use-desk-realtime'

type ProviderKindScope = 'ALL' | 'PROVIDER' | 'MERCHANT'

const KIND_SCOPES: ReadonlyArray<{ value: ProviderKindScope, label: string }> = [
  { value: 'ALL', label: '全部咨询' },
  { value: 'PROVIDER', label: '找服务商' },
  { value: 'MERCHANT', label: '找商家' },
]

const QUEUES: ReadonlyArray<{ value: DeskQueue, label: string }> = [
  { value: 'ALL', label: '全部' },
  { value: 'AWAITING_REPLY', label: '待回复' },
  { value: 'UNREAD', label: '未读' },
]

const route = useRoute()
const router = useRouter()
const api = createSupportDeskApi(http, 'provider')
const deskNotice = useDeskNotice()

const list = usePagedList<DeskConversation, Record<string, never>>(
  (filters, page, size) => api.conversations(filters, page, size),
  {},
  50,
)
const { items, page, size, total, error, loading, last } = list
const { state } = provideDeskRealtime(api, list.refresh, () => true)

const kindScope = computed<ProviderKindScope>(() =>
  KIND_SCOPES.find((option) => option.value === route.query.kind)?.value ?? 'ALL',
)
const routeQueue = computed<DeskQueue>(() =>
  QUEUES.find((option) => option.value === route.query.queue)?.value ?? 'ALL',
)
const selected = computed(() =>
  typeof route.query.conversationId === 'string' ? route.query.conversationId : '',
)

const keyword = ref('')
const sort = ref<DeskSort>('UNREAD_FIRST')
const queuePane = ref<HTMLElement>()
const conversationPane = ref<HTMLElement>()
const searchBox = ref<HTMLInputElement>()

const unread = computed(() => (last.value as DeskConversationPage | null)?.unreadCount)
watch(
  unread,
  (count) => {
    if (typeof count === 'number') deskNotice?.setUnread(count)
  },
  { immediate: true },
)

const awaitingCount = computed(() =>
  items.value.filter((row) => row.lastMessage?.senderSide === 'CUSTOMER').length,
)

function messageTimestamp(row: DeskConversation): number {
  const iso = row.lastMessage?.sentAt || row.createdAt
  const parsed = Date.parse(iso)
  return Number.isNaN(parsed) ? 0 : parsed
}

const filteredItems = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  const matched = items.value.filter((row) => {
    if (kindScope.value !== 'ALL' && row.counterpartKind !== kindScope.value) return false
    if (routeQueue.value === 'UNREAD' && row.unreadCount <= 0) return false
    if (routeQueue.value === 'AWAITING_REPLY' && row.lastMessage?.senderSide !== 'CUSTOMER') return false
    if (q) {
      const inName = row.customer.name.toLowerCase().includes(q)
      const inPreview = (row.lastMessage?.preview ?? '').toLowerCase().includes(q)
      if (!inName && !inPreview) return false
    }
    return true
  })

  return [...matched].sort((a, b) => {
    if (sort.value === 'UNREAD_FIRST') {
      const aUnread = a.unreadCount > 0 ? 1 : 0
      const bUnread = b.unreadCount > 0 ? 1 : 0
      if (aUnread !== bUnread) return bUnread - aUnread
    }
    return messageTimestamp(b) - messageTimestamp(a)
  })
})

const first = computed(() => filteredItems.value[0])

function selectKind(nextKind: ProviderKindScope): void {
  if (nextKind === kindScope.value) return
  void router.replace({
    path: route.path,
    query: {
      ...route.query,
      kind: nextKind === 'ALL' ? undefined : nextKind,
    },
  })
}

function selectQueue(nextQueue: DeskQueue): void {
  if (nextQueue === routeQueue.value) return
  void router.replace({
    path: route.path,
    query: {
      ...route.query,
      queue: nextQueue === 'ALL' ? undefined : nextQueue,
    },
  })
}

async function select(id?: string): Promise<void> {
  const previous = selected.value
  if ((id ?? '') === previous) return
  const query = { ...route.query, conversationId: id || undefined }
  await router.replace({ path: route.path, query })
  await nextTick()
  if (selected.value !== (id || '')) return
  if (id) {
    if (!queuePane.value?.getClientRects().length) conversationPane.value?.focus()
  } else {
    const previousButton = Array.from(
      queuePane.value?.querySelectorAll<HTMLButtonElement>('[data-conversation-id]') ?? [],
    ).find((button) => button.dataset.conversationId === previous)
    const target = previousButton ?? searchBox.value
    target?.focus()
  }
}

function rowTime(value: string): string {
  const time = formatDateTime(value)
  const today = formatDateTime(new Date().toISOString())
  if (time.slice(0, 10) === today.slice(0, 10)) return time.slice(11)
  if (time.slice(0, 4) === today.slice(0, 4)) return time.slice(5, 10)
  return time.slice(0, 10)
}

function channelClass(kind: CounterpartKind): string {
  return kind === 'MERCHANT' ? 'channel-tag--merchant' : 'channel-tag--provider'
}

const emptyLabel = computed(() => {
  if (keyword.value.trim()) return '没有找到匹配的客户或消息'
  if (routeQueue.value === 'AWAITING_REPLY') return '当前没有待回复的咨询'
  if (routeQueue.value === 'UNREAD') return '当前没有未读咨询'
  if (kindScope.value === 'PROVIDER') return '暂无找服务商的客户咨询'
  if (kindScope.value === 'MERCHANT') return '暂无找商家的客户咨询'
  return '还没有客户发来消息'
})
</script>

<template>
  <section class="inbox" data-testid="provider-desk-inbox" aria-labelledby="desk-title">
    <header class="desk-header">
      <div class="desk-heading">
        <span class="desk-mark"><ChatDotRound aria-hidden="true" /></span>
        <div class="desk-title-group">
          <h1 id="desk-title" class="page-section__title">客户咨询</h1>
          <span class="desk-subtitle">处理客户对本机构服务与商品的在线咨询</span>
        </div>
      </div>
      <div class="desk-indicators">
        <span v-if="awaitingCount > 0 && !loading" class="desk-pill desk-pill--awaiting">
          待回复 <b>{{ awaitingCount }}</b>
        </span>
        <span v-if="unread !== undefined && !loading" data-testid="inbox-unread" class="global-unread">
          未读消息 <b :class="{ 'has-unread': unread > 0 }">{{ unread }}</b> 条
        </span>
        <DeskConnectionStatus :state="state" />
      </div>
    </header>

    <div class="desk-layout" :class="{ 'with-thread': selected }">
      <aside ref="queuePane" class="queue-pane" aria-label="咨询会话列表">
        <div class="queue-controls">
          <nav class="scope-tabs" aria-label="咨询来源">
            <button
              v-for="option in KIND_SCOPES"
              :key="option.value"
              type="button"
              :data-kind="option.value"
              :aria-pressed="kindScope === option.value"
              @click="selectKind(option.value)"
            >
              {{ option.label }}
            </button>
          </nav>

          <form class="queue-search" role="search" @submit.prevent>
            <Search aria-hidden="true" />
            <input
              ref="searchBox"
              v-model="keyword"
              type="search"
              maxlength="80"
              placeholder="搜索客户名称或消息内容"
              aria-label="搜索客户名称或消息内容"
              data-testid="queue-search"
            >
            <button
              v-if="keyword"
              type="button"
              aria-label="清除搜索"
              @click="keyword = ''; searchBox?.focus()"
            >
              <Close />
            </button>
          </form>

          <nav class="queue-switches" aria-label="筛选会话">
            <button
              v-for="queue in QUEUES"
              :key="queue.value"
              type="button"
              :data-queue="queue.value"
              :aria-pressed="queue.value === routeQueue"
              @click="selectQueue(queue.value)"
            >
              {{ queue.label }}
            </button>
          </nav>
        </div>

        <div class="queue-meta">
          <span data-testid="queue-count">
            {{ last && !loading ? `${filteredItems.length} 个会话` : '会话' }}
          </span>
          <select
            v-model="sort"
            aria-label="会话排序"
            data-testid="queue-sort"
          >
            <option value="UNREAD_FIRST">未读优先</option>
            <option value="LATEST">最近消息优先</option>
          </select>
        </div>

        <div class="queue-entries" :aria-busy="loading">
          <div v-if="error" class="queue-error" role="alert">
            <span>{{ error }}</span>
            <button type="button" @click="list.load()">重试</button>
          </div>
          <p v-if="loading" class="queue-empty" role="status">正在加载会话…</p>
          <ul v-else-if="filteredItems.length" class="rows">
            <li v-for="row in filteredItems" :key="row.conversationId">
              <button
                type="button"
                class="queue-row"
                :data-conversation-id="row.conversationId"
                :aria-current="selected === row.conversationId ? 'true' : undefined"
                @click="select(row.conversationId)"
              >
                <span class="customer-avatar" aria-hidden="true">
                  {{ Array.from(row.customer.name)[0] || '客' }}
                </span>
                <span class="row-body">
                  <span class="row-line">
                    <span class="row-customer">
                      <strong>{{ row.customer.name }}</strong>
                      <span :class="['channel-tag', channelClass(row.counterpartKind)]">
                        {{ COUNTERPART_LABELS[row.counterpartKind] }}
                      </span>
                    </span>
                    <time
                      :datetime="row.lastMessage?.sentAt || row.createdAt"
                      :title="formatDateTime(row.lastMessage?.sentAt || row.createdAt)"
                    >
                      {{ rowTime(row.lastMessage?.sentAt || row.createdAt) }}
                    </time>
                  </span>
                  <span class="row-line">
                    <span class="row-preview">
                      {{ row.lastMessage ? lastMessageLabel(row.lastMessage) : '暂无消息' }}
                    </span>
                    <span
                      v-if="row.unreadCount"
                      class="row-badge row-badge--alert"
                      :aria-label="`${row.unreadCount} 条未读`"
                    >
                      {{ row.unreadCount > 99 ? '99+' : row.unreadCount }}
                    </span>
                  </span>
                  <span v-if="row.lastMessage?.senderSide === 'CUSTOMER'" class="awaiting">
                    待回复
                  </span>
                </span>
              </button>
            </li>
          </ul>
          <div v-else-if="!error" class="queue-empty" role="status">
            <ChatLineRound aria-hidden="true" />
            <span>{{ emptyLabel }}</span>
          </div>
        </div>

        <footer v-if="total > size" class="queue-pages">
          <el-pagination
            small
            background
            layout="prev, pager, next"
            :pager-count="5"
            :current-page="page"
            :page-size="size"
            :total="total"
            @current-change="list.changePage"
          />
        </footer>
      </aside>

      <section ref="conversationPane" class="conversation-pane" aria-label="当前会话" tabindex="-1">
        <ConversationThread
          v-if="selected"
          :key="selected"
          :api="api"
          :conversation-id="selected"
          embedded
          @back="select()"
          @read="list.refresh().catch(() => {})"
        />
        <div v-else class="selection-empty">
          <article v-if="first && !loading && !error" class="first-preview">
            <div class="preview-heading">
              <ChatLineRound aria-hidden="true" />
              <span>{{ page === 1 ? '队列首个咨询' : '本页首个咨询' }}</span>
              <span :class="['channel-tag', channelClass(first.counterpartKind)]">
                {{ COUNTERPART_LABELS[first.counterpartKind] }}
              </span>
            </div>
            <div class="preview-customer">
              <span class="customer-avatar" aria-hidden="true">
                {{ Array.from(first.customer.name)[0] || '客' }}
              </span>
              <div>
                <h2>{{ first.customer.name }}</h2>
                <time>{{ formatDateTime(first.lastMessage?.sentAt || first.createdAt) }}</time>
              </div>
            </div>
            <p>{{ first.lastMessage ? lastMessageLabel(first.lastMessage) : '客户已发起咨询，尚未发送消息。' }}</p>
            <button class="open-first" type="button" @click="select(first.conversationId)">
              进入会话
            </button>
          </article>
          <template v-else>
            <span class="selection-icon"><ChatDotRound aria-hidden="true" /></span>
            <h2>{{ error ? '暂时无法获取咨询会话' : loading ? '正在加载会话…' : emptyLabel }}</h2>
          </template>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped src="../platform-support/platform-inbox.css"></style>
<style scoped>
.desk-title-group {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.desk-subtitle {
  font-size: 12.5px;
  color: var(--admin-text-secondary);
}

.desk-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.desk-pill--awaiting {
  background: #fff3dc;
  color: #815317;
}

.global-unread b.has-unread {
  color: #f5222d;
}

.row-customer {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.channel-tag {
  flex: none;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  line-height: 16px;
}

.channel-tag--provider {
  background: #eef4ff;
  color: #1d4ed8;
}

.channel-tag--merchant {
  background: #ecfdf5;
  color: #047857;
}

.row-badge--alert {
  background: #f5222d;
}

@container (max-width: 560px) {
  .desk-subtitle {
    display: none;
  }
}
</style>
