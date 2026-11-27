<script setup lang="ts">
import { onShow, onHide, onPullDownRefresh } from '@dcloudio/uni-app'
import { ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import {
  getReminders,
  goDetail,
  parseTaskSource,
  handlePilotError,
  requirePilotLogin,
  formatPilotDate,
} from '../../src/features/pilot/pilot-api'
import type { PilotReminder } from '../../src/features/pilot/pilot-api'
const items = ref<PilotReminder[]>([]),
  error = ref(''),
  loading = ref(false)
let revision = 0
function openReminder(reminder: PilotReminder) {
  const source = parseTaskSource(reminder.source)
  if (reminder.visitId && source) goDetail(reminder.visitId, source)
}
async function load() {
  if (!requirePilotLogin()) return
  const stamp = ++revision
  items.value = []
  error.value = ''
  loading.value = true
  try {
    const result = await getReminders()
    if (stamp === revision) items.value = result.items
  } catch (e) {
    if (stamp === revision) error.value = handlePilotError(e)
  } finally {
    if (stamp === revision) loading.value = false
    uni.stopPullDownRefresh()
  }
}
onShow(load)
onPullDownRefresh(load)
onHide(() => {
  revision++
  items.value = []
})
</script>
<template>
  <view class="work">
    <view class="feed-head">
      <text class="feed-title">任务动态</text>
      <button role="button" tabindex="0" class="refresh" :disabled="loading" aria-label="刷新" @click="load">
        <UniIcons type="refreshempty" :size="17" color="#00776b" aria-hidden="true" />
        <text>刷新</text>
      </button>
    </view>
    <view v-if="loading" class="empty" role="status">正在读取提醒…</view>
    <view v-else-if="error" class="notice">
      <text class="error" role="alert">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load">重新加载</button>
    </view>
    <view v-else-if="!items.length" class="feed-empty" role="status">
      <view class="signal-mark" aria-hidden="true">
        <UniIcons type="notification" :size="31" color="#00776b" />
      </view>
      <text class="empty-title">暂无任务提醒</text>
      <text class="empty-help">任务指派、改期或取消时，可在这里查看。</text>
    </view>
    <view v-else class="timeline">
      <view v-for="r in items" :key="r.id" class="event">
        <view class="event-dot" aria-hidden="true" />
        <text class="event-time">{{ formatPilotDate(r.occurredAt) }}</text>
        <view class="event-content">
          <text class="event-title">{{ r.title }}</text>
          <view v-if="r.body.trim() !== r.title.trim()" class="srmsg">{{ r.body }}</view>
          <button role="button" tabindex="0" v-if="r.visitId && parseTaskSource(r.source)" class="event-link" @click="openReminder(r)">
            <text>查看任务</text>
            <UniIcons type="right" :size="15" color="#00776b" aria-hidden="true" />
          </button>
        </view>
      </view>
    </view>
  </view>
</template>
<style scoped>
.feed-head, .refresh, .event-link, .signal-mark {
  display: flex;
  align-items: center;
}
.feed-head { justify-content: space-between; gap: 12px; margin-bottom: 14px; }
.feed-title { font-size: 20px; font-weight: 750; color: var(--pilot-ink); }
.refresh, .event-link {
  min-height: 44px;
  line-height: 1.35;
  background: transparent;
  color: var(--pilot-brand);
  font-weight: 650;
  font-size: 14px;
  gap: 5px;
  margin: 0;
}
.refresh { padding: 0 5px 0 10px; }
.feed-empty {
  background: #fff;
  border-radius: 18px;
  border: 1px solid var(--pilot-line);
  text-align: center;
  padding: 38px 18px;
}
.signal-mark {
  justify-content: center;
  width: 60px;
  height: 60px;
  border-radius: 20px;
  background: var(--pilot-soft);
  margin: 0 auto 16px;
  transform: rotate(-5deg);
}
.empty-title, .empty-help, .event-time, .event-title { display: block; }
.empty-title, .event-title { color: var(--pilot-ink); font-weight: 700; }
.empty-title { font-size: 18px; }
.empty-help { margin-top: 7px; font-size: 14px; color: var(--pilot-muted); line-height: 1.6; }
.timeline { padding-left: 4px; }
.event { position: relative; padding: 0 0 20px 21px; }
.event:not(:last-child)::before {
  content: '';
  position: absolute;
  left: 4px;
  top: 11px;
  bottom: -8px;
  width: 1px;
  background: #c3d7d1;
}
.event-dot {
  position: absolute;
  left: 0;
  top: 6px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--pilot-brand);
}
.event-time { color: var(--pilot-muted); font-size: 13px; line-height: 21px; font-variant-numeric: tabular-nums; }
.event-content {
  padding: 14px 16px;
  margin-top: 7px;
  border-radius: 4px 14px 14px;
  background: #fff;
  border: 1px solid var(--pilot-line);
  overflow-wrap: anywhere;
}
.event-title { font-size: 17px; margin-bottom: 5px; line-height: 1.45; }
.event-content .srmsg { color: var(--pilot-muted); font-size: 15px; }
.event-link { margin: 8px 0 -8px; padding: 0; }
</style>
