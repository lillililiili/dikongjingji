<script setup lang="ts">
import { onShow, onHide, onPullDownRefresh } from '@dcloudio/uni-app'
import { computed, ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import {
  getReminders,
  goDetail,
  parseTaskSource,
  handlePilotError,
  requirePilotLogin,
  formatPilotDate,
  reminderKinds,
  reminderCommands,
} from '../../src/features/pilot/pilot-api'
import type { PilotReminder } from '../../src/features/pilot/pilot-api'

const items = ref<PilotReminder[]>([])
const error = ref('')
const actionError = ref('')
const loading = ref(false)
const marking = ref(false)
const onlyNew = ref(false)
const total = ref(0)
const unread = ref(0)
const page = ref(0)
const canLoadMore = ref(false)
const busy = computed(() => marking.value || loading.value)
let markRead = reminderCommands()
let revision = 0

function pick(unreadOnly: boolean) {
  if (busy.value || onlyNew.value === unreadOnly) return
  onlyNew.value = unreadOnly
  void load()
}

async function mark(reminder?: PilotReminder) {
  if (busy.value) return
  const stamp = revision
  actionError.value = ''
  marking.value = true
  try {
    if (!reminder || reminder.read === false) {
      await markRead(reminder?.id)
      if (stamp !== revision) return
      if (reminder) {
        reminder.read = true
        unread.value = Math.max(0, unread.value - 1)
      }
    }
    const source = parseTaskSource(reminder?.source)
    if (reminder?.visitId && source) {
      goDetail(reminder.visitId, source)
    } else if (onlyNew.value || !reminder) {
      // A read item leaves this filter and shifts the boundaries of subsequent pages.
      marking.value = false
      await load()
    }
  } catch (e) {
    if (stamp === revision) actionError.value = handlePilotError(e)
  } finally {
    if (stamp === revision) marking.value = false
  }
}

async function load(more = false) {
  if (!requirePilotLogin() || marking.value || (more && (loading.value || !canLoadMore.value))) {
    uni.stopPullDownRefresh()
    return
  }
  const stamp = ++revision
  const next = more ? page.value + 1 : 1
  if (!more) {
    items.value = []
    total.value = 0
    unread.value = 0
    canLoadMore.value = false
    page.value = 0
  }
  loading.value = true
  error.value = ''
  actionError.value = ''
  try {
    const result = await getReminders(onlyNew.value, next)
    if (stamp !== revision) return
    if (!more) markRead = reminderCommands()
    const merged = new Map(items.value.map(item => [item.id, item]))
    for (const item of result.items) merged.set(item.id, item)
    items.value = [...merged.values()]
    total.value = result.total ?? result.items.length
    unread.value = result.unreadCount ?? 0
    page.value = next
    canLoadMore.value = next * result.pageSize < total.value
  } catch (e) {
    if (stamp === revision) error.value = handlePilotError(e)
  } finally {
    if (stamp === revision) {
      loading.value = false
      uni.stopPullDownRefresh()
    }
  }
}
onShow(() => void load())
onPullDownRefresh(() => void load())
onHide(() => {
  ++revision
  items.value = []
  unread.value = 0
  marking.value = false
  actionError.value = ''
})
</script>

<template>
  <view class="work">
    <view class="feed-head">
      <button class="filter" role="button" tabindex="0" :aria-pressed="!onlyNew" :disabled="busy" @click="pick(false)">全部</button>
      <button class="filter" role="button" tabindex="0" :aria-pressed="onlyNew" :disabled="busy" @click="pick(true)">
        未读 {{ unread > 99 ? '99+' : unread }}
      </button>
      <button v-if="unread" class="link mark" role="button" tabindex="0" :disabled="busy" @click="mark()">全部已读</button>
      <button role="button" tabindex="0" class="refresh" :disabled="busy" aria-label="刷新" @click="load()">
        <UniIcons type="refreshempty" :size="17" color="#006f68" aria-hidden="true" />
        <text>刷新</text>
      </button>
    </view>
    <view v-if="actionError" role="alert" class="notice error">{{ actionError }}</view>
    <view v-if="!items.length && !busy && !error" class="feed-empty" role="status">
      <view class="signal-mark" aria-hidden="true">
        <UniIcons type="notification" :size="31" color="#006f68" />
      </view>
      <text class="empty-title">{{ onlyNew ? '提醒已全部读完' : '暂无任务提醒' }}</text>
      <button v-if="onlyNew" class="link" role="button" tabindex="0" @click="pick(false)">查看全部提醒</button>
      <text v-else class="empty-help">任务指派、改期或取消时，可在这里查看。</text>
    </view>
    <view v-else class="timeline">
      <button v-for="r in items" :key="r.id" class="event" :class="{ unread: r.read === false }" role="button" tabindex="0"
        :disabled="busy || (r.read !== false && !r.visitId)" @click="mark(r)">
        <view class="between">
          <view class="kind" :class="{ cancel: r.kind === 'CANCELLED' || r.kind === 'RECALLED' }">
            <view v-if="r.read === false" class="event-dot" aria-hidden="true" />{{ reminderKinds[r.kind] ?? '作业提醒' }}
          </view>
          <text class="event-time">{{ formatPilotDate(r.occurredAt) }}</text>
        </view>
        <text class="event-title">{{ r.title }}</text>
        <view v-if="r.body.trim() !== r.title.trim()" class="srmsg">{{ r.body }}</view>
        <view class="between action">
          <text class="small">{{ r.read == null ? '' : r.read ? '已读' : '未读' }}</text>
          <view v-if="r.visitId && parseTaskSource(r.source)" class="event-link">
            <text>查看任务</text><UniIcons type="right" :size="15" color="#006f68" aria-hidden="true" />
          </view>
          <text v-else-if="r.read === false" class="event-link">标为已读</text>
        </view>
      </button>
    </view>
    <view v-if="loading" class="empty" role="status">正在读取提醒…</view>
    <view v-else-if="error" class="notice">
      <text class="error" role="alert">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load(page > 0)">重新加载</button>
    </view>
    <button v-else-if="canLoadMore" role="button" tabindex="0" class="link" :disabled="busy" @click="load(true)">加载更多提醒</button>
  </view>
</template>
<style scoped>
.feed-head, .filter, .mark, .refresh, .event-link, .signal-mark, .kind {
  display: flex;
  align-items: center;
}
.feed-head { gap: 16px; margin: -16px -16px 16px; padding: 0 16px; background: #fff; border-bottom: 1px solid var(--pilot-line); }
.feed-head .filter:nth-child(2) { margin-right: auto; }
.filter, .refresh, .event-link {
  padding: 0;
  margin: 0;
  line-height: 1.35;
  background: transparent;
  color: var(--pilot-brand);
  font-weight: 650;
  font-size: 14px;
  gap: 5px;
}
.filter, .refresh, .mark { min-height: 48px; white-space: nowrap; }
.filter { color: var(--pilot-muted); font-size: 15px; font-weight: 500; border-radius: 0; }
.filter[aria-pressed="true"] { color: var(--pilot-brand); font-weight: 700; box-shadow: inset 0 -3px var(--pilot-brand); }
.feed-empty { text-align: center; padding: 56px 18px; }
.signal-mark {
  justify-content: center;
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: var(--pilot-soft);
  margin: 0 auto 16px;
}
.empty-title, .empty-help, .event-time, .event-title { display: block; }
.empty-title, .event-title { color: var(--pilot-ink); font-weight: 700; }
.empty-title { font-size: 18px; }
.empty-help { margin-top: 7px; font-size: 14px; color: var(--pilot-muted); line-height: 1.6; }
.event {
  text-align: left;
  background: #fff;
  padding: 15px 16px 12px;
  margin: 0 0 12px;
  border: 1px solid var(--pilot-line);
  border-radius: 12px;
  font-size: 14px;
  color: var(--pilot-ink);
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.event[disabled] { opacity: 1; background: #fff; color: var(--pilot-ink); }
.event.unread { border-color: #afd5cf; }
.event-dot { border-radius: 50%; width: 8px; height: 8px; background: currentColor; margin-right: 6px; }
.kind { color: var(--pilot-muted); font-size: 13px; font-weight: 650; }
.unread .kind, .unread .action .small { color: var(--pilot-brand); font-weight: 650; }
.event .kind.cancel { color: #ab3537; }
.event-time { color: var(--pilot-muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.event-title { font-size: 17px; margin: 9px 0 6px; }
.srmsg { color: var(--pilot-muted); }
.action { border-top: 1px solid var(--pilot-line); margin-top: 12px; padding-top: 9px; }
.event-link { min-height: 24px; }
@media (max-width: 350px) {
  .feed-head { gap: 8px; margin-inline: -12px; padding-inline: 12px; }
  .event { padding-inline: 13px; }
  .refresh, .mark { font-size: 13px; }
}
</style>
