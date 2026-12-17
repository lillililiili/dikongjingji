<script setup lang="ts">
import { ChatDotRound, ChatLineRound, Close, Search, Service } from '@element-plus/icons-vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import { formatDateTime } from '@/core/ui/format'
import { usePagedList } from '@/core/ui/use-paged-list'
import ConversationThread from '@/features/support-desk/ConversationThread.vue'
import DeskConnectionStatus from '@/features/support-desk/DeskConnectionStatus.vue'
import {
  createSupportDeskApi, lastMessageLabel, type DeskConversation, type DeskConversationFilters,
  type DeskConversationPage, type DeskQueue, type DeskSort, type DeskScope,
} from '@/features/support-desk/support-desk-api'
import { provideDeskRealtime } from '@/features/support-desk/use-desk-realtime'
import { useDeskNotice } from '@/features/support-desk/desk-unread-notice'
import { useReception } from '@/features/support-desk/reception-presence'

const route = useRoute()
const router = useRouter()
const api = createSupportDeskApi(http, 'platform')
const { eligible, supervisor, status, busy, error: presenceError, setAccepting, refresh: refreshPresence } = useReception()
const scopes = computed<{ value: DeskScope; label: string }[]>(() => [
  ...(eligible.value ? [{ value: 'MINE' as const, label: '我的接待' }] : []),
  ...(supervisor.value ? [{ value: 'ALL' as const, label: '全部会话' }] : []),
  { value: 'WAITING', label: '待接入' },
])
const scope = computed(() => scopes.value.find(option => option.value === route.query.scope)?.value ?? (eligible.value ? 'MINE' : 'ALL'))
const queues: { value: DeskQueue; label: string }[] = [
  { value: 'ALL', label: '全部' }, { value: 'AWAITING_REPLY', label: '待回复' }, { value: 'UNREAD', label: '未读' },
]
const routeQueue = computed(() => scope.value === 'WAITING' ? 'ALL' : queues.find(queue => queue.value === route.query.queue)?.value ?? 'ALL')
const list = usePagedList<DeskConversation, DeskConversationFilters>(
  (filters, page, size) => api.conversations(filters, page, size), { sort: 'UNREAD_FIRST', scope: scope.value, queue: routeQueue.value, keyword: '' },
)
const { items, page, size, total, error, loading, last, filters } = list
const { state } = provideDeskRealtime(api, list.refresh, () => true)
const selected = computed(() => typeof route.query.conversationId === 'string' ? route.query.conversationId : '')
const queuePreviewOnly = computed(() => scope.value === 'WAITING' && !supervisor.value)
const queueSelection = computed(() => items.value.find(row => row.conversationId === selected.value))
const deskNotice = useDeskNotice()
const unread = computed(() => (last.value as DeskConversationPage | null)?.unreadCount)
watch(last, () => {
  if (scope.value === deskNotice?.target?.scope && typeof unread.value === 'number') {
    deskNotice.setUnread(unread.value)
  }
}, { immediate: true })
const first = computed(() => items.value[0])
const keyword = ref('')
const queuePane = ref<HTMLElement>()
const conversationPane = ref<HTMLElement>()
const searchBox = ref<HTMLInputElement>()
let timer: ReturnType<typeof setTimeout> | undefined
const now = ref(Date.now())
let clock: number
onMounted(() => { clock = window.setInterval(() => { now.value = Date.now() }, 30_000) })
onBeforeUnmount(() => window.clearInterval(clock))

function waitingLabel(row: DeskConversation) {
  const since = row.assignment?.waitingSince
  if (!since) return '正在排队'
  const minutes = Math.max(0, Math.floor((now.value - Date.parse(since)) / 60_000))
  if (minutes < 1) return '等待不足 1 分钟'
  return '已等待 ' + minutes + ' 分钟'
}

function selectScope(value: DeskScope) {
  if (value === scope.value) return
  void router.replace({ path: route.path, query: { ...route.query, scope: value, queue: undefined, conversationId: undefined } })
}

function applySearch() {
  clearTimeout(timer)
  const value = keyword.value.trim()
  if (filters.keyword === value) return
  filters.keyword = value
  void list.search()
}
watch(keyword, () => {
  clearTimeout(timer)
  timer = setTimeout(applySearch, 250)
})
onBeforeUnmount(() => clearTimeout(timer))

function setOptions(options: Omit<DeskConversationFilters, 'keyword'>) {
  clearTimeout(timer)
  Object.assign(filters, options, { keyword: keyword.value.trim() })
  void list.search()
}
watch([scope, routeQueue], ([newScope, queue]) => setOptions({ scope: newScope, queue }))
function selectQueue(queue: DeskQueue) {
  if (queue === routeQueue.value) return
  void router.replace({ path: route.path, query: { ...route.query, queue: queue === 'ALL' ? undefined : queue } })
}

async function select(id?: string) {
  const previous = selected.value
  if (id === previous) return
  const query = { ...route.query, conversationId: id || undefined }
  await router.replace({ path: route.path, query })
  await nextTick()
  if (selected.value !== (id || '')) return
  if (id) {
    if (!queuePane.value?.getClientRects().length) conversationPane.value?.focus()
  } else {
    const previousButton = Array.from(queuePane.value?.querySelectorAll<HTMLButtonElement>('[data-conversation-id]') ?? [])
      .find(button => button.dataset.conversationId === previous)
    const target = previousButton ?? searchBox.value
    target?.focus()
  }
}

function rowTime(value: string) {
  const time = formatDateTime(value)
  const today = formatDateTime(new Date().toISOString())
  if (time.slice(0, 10) === today.slice(0, 10)) return time.slice(11)
  if (time.slice(0, 4) === today.slice(0, 4)) return time.slice(5, 10)
  return time.slice(0, 10)
}
const emptyLabel = computed(() => {
  if (filters.keyword) return '没有找到匹配的客户'
  if (scope.value === 'WAITING') return '当前没有排队的客户'
  if (filters.queue === 'AWAITING_REPLY') return '当前没有待回复的会话'
  if (filters.queue === 'UNREAD') return '当前没有未读会话'
  return scope.value === 'MINE' ? '暂无分配给你的会话' : '暂无客户会话'
})
</script>

<template>
  <section class="inbox" data-testid="desk-inbox" aria-labelledby="desk-title">
    <header class="desk-header">
      <div class="desk-heading">
        <span class="desk-mark"><Service aria-hidden="true" /></span>
        <h1 id="desk-title">客服工作台</h1>
      </div>
      <div class="desk-indicators">
        <template v-if="eligible">
          <button v-if="presenceError" type="button" class="presence-retry" role="status" @click="refreshPresence"
            :title="presenceError">接待状态待同步 · 重试</button>
          <button type="button" class="presence-toggle" data-testid="reception-toggle" :class="{ accepting: status?.accepting }"
            :title="status?.accepting ? '暂停后停止接入新客户，待回复会话将重新分配' : '开启后可自动接入排队中的客户'"
            :disabled="busy || !status" :aria-pressed="!!status?.accepting" @click="setAccepting(!status?.accepting)">
            {{ busy ? '正在切换…' : status?.accepting ? '暂停接待' : '开始接待' }}
          </button>
        </template>
        <span v-if="unread !== undefined && !loading" data-testid="inbox-unread" class="global-unread">
          {{ scope === 'MINE' ? '我的未读' : scope === 'ALL' ? '平台未读' : '待接入未读' }} <b>{{ unread }}</b> 条
        </span>
        <DeskConnectionStatus :state="state" />
      </div>
    </header>

    <div class="desk-layout" :class="{ 'with-thread': selected }">
      <aside ref="queuePane" class="queue-pane" aria-label="会话列表">
        <div class="queue-controls">
          <nav class="scope-tabs" aria-label="接待范围">
            <button v-for="option in scopes" :key="option.value" type="button" :data-scope="option.value"
              :aria-pressed="scope === option.value" @click="selectScope(option.value)">{{ option.label }}</button>
          </nav>
          <form class="queue-search" role="search" @submit.prevent="applySearch">
            <Search aria-hidden="true" />
            <input ref="searchBox" v-model="keyword" type="search" maxlength="80" placeholder="搜索客户名称" aria-label="搜索客户名称" data-testid="queue-search">
            <button v-if="keyword" type="button" aria-label="清除搜索" @click="keyword = ''; searchBox?.focus()"><Close /></button>
          </form>
          <nav v-if="scope !== 'WAITING'" class="queue-switches" aria-label="筛选会话">
            <button v-for="queue in queues" :key="queue.value" type="button" :data-queue="queue.value"
              :aria-pressed="queue.value === filters.queue" @click="selectQueue(queue.value)">
              {{ queue.label }}
            </button>
          </nav>
        </div>
        <div class="queue-meta">
          <span data-testid="queue-count">{{ last && !loading ? total + ' 个会话' : '会话' }}</span>
          <span v-if="scope === 'WAITING'">按排队时间</span>
          <select v-else :value="filters.sort" aria-label="会话排序" data-testid="queue-sort"
            @change="setOptions({ sort: ($event.target as HTMLSelectElement).value as DeskSort })">
            <option value="UNREAD_FIRST">未读优先</option>
            <option value="LATEST">最近消息优先</option>
          </select>
        </div>
        <div class="queue-entries" :aria-busy="loading">
          <div v-if="error" class="queue-error" role="alert">
            <span>{{ error }}</span><button type="button" @click="list.load()">重试</button>
          </div>
          <p v-if="loading" class="queue-empty" role="status">正在加载会话…</p>
          <ul v-else-if="items.length" class="rows">
            <li v-for="row in items" :key="row.conversationId">
              <button type="button" class="queue-row" :data-conversation-id="row.conversationId"
                :aria-current="selected === row.conversationId ? 'true' : undefined" @click="select(row.conversationId)">
                <span class="customer-avatar" aria-hidden="true">{{ Array.from(row.customer.name)[0] || '客' }}</span>
                <span class="row-body">
                  <span class="row-line">
                    <strong>{{ row.customer.name }}</strong>
                    <time :datetime="row.lastMessage?.sentAt || row.createdAt" :title="formatDateTime(row.lastMessage?.sentAt || row.createdAt)">
                      {{ rowTime(row.lastMessage?.sentAt || row.createdAt) }}
                    </time>
                  </span>
                  <span class="row-line">
                    <span class="row-preview">{{ row.lastMessage ? lastMessageLabel(row.lastMessage) : '暂无消息' }}</span>
                    <span v-if="row.unreadCount" class="row-badge" :aria-label="row.unreadCount + ' 条未读'">{{ row.unreadCount > 99 ? '99+' : row.unreadCount }}</span>
                  </span>
                  <span v-if="row.assignment?.state === 'WAITING'" class="awaiting">{{ waitingLabel(row) }}</span>
                  <span v-else-if="row.assignment?.state === 'ENDED'" class="row-owner">已结束</span>
                  <template v-else>
                    <span v-if="row.lastMessage?.senderSide === 'CUSTOMER'" class="awaiting">待回复</span>
                    <span v-if="scope === 'ALL' && row.assignment?.operatorName" class="row-owner">{{ row.assignment.operatorName }} 接待中</span>
                  </template>
                </span>
              </button>
            </li>
          </ul>
          <div v-else-if="!error" class="queue-empty" role="status">
            <ChatLineRound aria-hidden="true" /><span>{{ emptyLabel }}</span>
          </div>
        </div>
        <footer v-if="total > size" class="queue-pages">
          <el-pagination small background layout="prev, pager, next" :pager-count="5" :current-page="page"
            :page-size="size" :total="total" @current-change="list.changePage" />
        </footer>
      </aside>

      <section ref="conversationPane" class="conversation-pane" aria-label="当前会话" tabindex="-1">
        <div v-if="selected && queuePreviewOnly" class="selection-empty">
          <article class="first-preview">
            <h2>{{ queueSelection?.customer.name || '排队会话' }}</h2>
            <template v-if="queueSelection">
              <p>{{ queueSelection.lastMessage?.preview }}</p>
              <span class="awaiting" data-testid="reception-readonly">{{ waitingLabel(queueSelection) }}，等待系统分配</span>
            </template>
            <p v-else>此会话已移出当前列表。</p>
            <div><button type="button" class="open-first" data-testid="thread-back" @click="select()">返回列表</button></div>
          </article>
        </div>
        <ConversationThread v-else-if="selected" :key="selected" :api="api" :conversation-id="selected" embedded @back="select()" @read="list.refresh().catch(() => {})" @assignment-changed="list.refresh().catch(() => {})" />
        <div v-else class="selection-empty">
          <article v-if="first && !loading && !error" class="first-preview">
            <div class="preview-heading"><ChatLineRound aria-hidden="true" />{{ page === 1 ? '队列首个会话' : '本页首个会话' }}</div>
            <div class="preview-customer">
              <span class="customer-avatar" aria-hidden="true">{{ Array.from(first.customer.name)[0] || '客' }}</span>
              <div><h2>{{ first.customer.name }}</h2><time>{{ formatDateTime(first.lastMessage?.sentAt || first.createdAt) }}</time></div>
            </div>
            <p>{{ first.lastMessage ? lastMessageLabel(first.lastMessage) : '客户已建立会话，尚未发送消息。' }}</p>
            <button class="open-first" type="button" @click="select(first.conversationId)">{{ queuePreviewOnly ? '查看排队摘要' : '进入会话' }}</button>
          </article>
          <template v-else>
            <span class="selection-icon"><ChatDotRound aria-hidden="true" /></span>
            <h2>{{ error ? '暂时无法获取会话' : loading ? '正在加载会话…' : emptyLabel }}</h2>
          </template>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped src="./platform-inbox.css"></style>
