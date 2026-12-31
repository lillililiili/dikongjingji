<script setup lang="ts">
import { computed, ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import {
  getTaskList,
  unreadCount,
  getTask,
  getPilotProfile,
  goDetail,
  requirePilotLogin,
  taskCommands,
  PILOT_TASK_CHANGED,
  handlePilotError,
  formatPilotSchedule,
  detailUrl,
  taskSourceLabel,
  statusLabels,
} from './pilot-api'
import type { PilotTask, PilotStatus } from './pilot-api'
const props = defineProps<{ scope: 'HALL' | 'MINE' }>()
const rows = ref<PilotTask[]>([]),
  status = ref<PilotStatus>('PENDING'),
  hasMore = ref(false),
  page = ref(0)
const loading = ref(false),
  error = ref(''),
  commandError = ref(''),
  activeId = ref(''),
  org = ref('')
const unseen = ref<number | null>(null)
async function syncReminders() {
  const current = revision
  unseen.value = null
  try {
    const n = await unreadCount()
    if (current === revision) unseen.value = n
  } catch { /* 提醒暂不可用时仍允许接单，提醒页可重试。 */ }
}
const total = ref<number | null>(null)
const tickets = computed(() => rows.value.map(task => ({
  task,
  target: detailUrl(task.visitId, task.source),
  schedule: formatPilotSchedule(task),
})))
const goTasks = () => uni.switchTab({ url: '/pages/tasks' })
const goHall = () => uni.switchTab({ url: '/pages/hall' })
const openReminders = () => uni.navigateTo({ url: '/pages/reminders' })
const statuses: PilotStatus[] = ['PENDING', 'IN_PROGRESS', 'COMPLETED']
const command = taskCommands()
let revision = 0
let visibility = 0
const refreshChangedTask = () => { void load() }
function activate() {
  uni.$off(PILOT_TASK_CHANGED, refreshChangedTask)
  uni.$on(PILOT_TASK_CHANGED, refreshChangedTask)
  return load()
}
function deactivate() {
  uni.$off(PILOT_TASK_CHANGED, refreshChangedTask)
  ++visibility
  ++revision
  commandError.value = ''
}
async function load(more = false, claimMessage = '') {
  if (!requirePilotLogin() || (more && (loading.value || !hasMore.value))) return
  const stamp = ++revision,
    next = more ? page.value + 1 : 1
  loading.value = true
  error.value = ''
  commandError.value = claimMessage
  if (!more) {
    void syncReminders()
    rows.value = []
    hasMore.value = false
    page.value = 0
    org.value = ''
    total.value = null
  }
  try {
    const [result, profile] = await Promise.all([
      getTaskList(props.scope, status.value, next),
      props.scope === 'HALL' && !more ? getPilotProfile() : null,
    ])
    if (stamp !== revision) return
    if (profile) org.value = profile.organizationName
    total.value = result.total
    const unique = new Map((more ? rows.value : []).map((row) => [detailUrl(row.visitId, row.source), row]))
    for (const row of result.items) unique.set(detailUrl(row.visitId, row.source), row)
    rows.value = [...unique.values()]
    // Claimed tasks can disappear between requests; deduplication must not keep paging the last page.
    hasMore.value = result.items.length === result.pageSize && result.page * result.pageSize < result.total
    page.value = next
  } catch (e) {
    if (stamp === revision) error.value = handlePilotError(e)
  } finally {
    if (stamp === revision) {
      loading.value = false
      uni.stopPullDownRefresh()
    }
  }
}
function pick(s: PilotStatus) {
  if (status.value !== s) {
    status.value = s
    void load()
  }
}
async function claim(row: PilotTask) {
  if (activeId.value) return
  const target = detailUrl(row.visitId, row.source)
  activeId.value = target
  commandError.value = ''
  const current = visibility
  try {
    await command(row, 'claim')
    if (current === visibility) goDetail(row.visitId, row.source)
  } catch (e) {
    if (current !== visibility) return
    let message = handlePilotError(e)
    const status = e && typeof e === 'object' && 'status' in e ? Number(e.status) : undefined
    if (status !== undefined && (status === 0 || status >= 500)) {
      // Both the original reply and its retry can be lost after the assignment was committed.
      try {
        const fresh = await getTask(row.visitId, row.source)
        if (current !== visibility) return
        if (fresh.status !== 'AVAILABLE') {
          goDetail(row.visitId, row.source)
          return
        }
      } catch (checkError) {
        if (current !== visibility) return
        message = handlePilotError(checkError) + '，可在「我的任务」核对接单结果。'
      }
    }
    await load(false, message)
  } finally {
    activeId.value = ''
    if (current !== visibility) uni.$emit(PILOT_TASK_CHANGED, target)
  }
}
defineExpose({ load, activate, deactivate })
</script>
<template>
  <view class="work dispatch" :class="{ hall: scope === 'HALL' }">
    <view v-if="scope === 'HALL'" class="ops-header">
      <image class="airframe" src="/static/dispatch-route.svg" mode="aspectFill" aria-hidden="true" />
      <view class="small operator">
        <UniIcons v-if="org" type="home" size="17" color="currentColor" aria-hidden="true" />
        <text>{{ org }}</text>
      </view>
      <button role="button" tabindex="0" class="reminders" aria-label="任务提醒" @click="openReminders">
        <UniIcons type="notification" size="22" color="currentColor" aria-hidden="true" />
        <text v-if="unseen" class="pilot-unread">{{ unseen > 99 ? '99+' : unseen }}</text>
      </button>
      <view class="availability">
        <text class="availability-title">可接任务</text>
        <view v-if="total !== null" class="availability-value">
          <text class="availability-number">{{ total }}</text>
          <text class="availability-unit">项</text>
        </view>
      </view>
    </view>

    <view v-else class="tabs" role="group" aria-label="任务状态">
      <button
        v-for="s in statuses"
        :key="s"
        role="button"
        tabindex="0"
        class="status-tab"
        :class="{ selected: s === status }"
        :aria-pressed="s === status"
        @click="pick(s)"
      >
        {{ statusLabels[s] }}
      </button>
    </view>

    <view class="list-head">
      <button v-if="scope === 'MINE'" role="button" tabindex="0" class="refresh inbox" aria-label="任务提醒" @click="openReminders">
        <UniIcons type="notification" size="19" color="currentColor" aria-hidden="true" />
        <text>提醒</text>
        <text v-if="unseen" class="pilot-unread">{{ unseen > 99 ? '99+' : unseen }}</text>
      </button>
      <text class="list-title">{{ scope === 'MINE' && status === 'COMPLETED' ? '作业记录' : '作业安排' }}</text>
      <text v-if="scope === 'MINE' && total !== null" class="list-count">{{ total }} 项</text>
      <button
        role="button"
        tabindex="0"
        class="refresh"
        aria-label="刷新"
        :disabled="loading"
        :aria-disabled="loading"
        @click="load()"
      >
        <UniIcons type="reload" size="16" color="currentColor" aria-hidden="true" />
        刷新
      </button>
    </view>

    <view v-if="commandError" class="notice error" role="alert">{{ commandError }}</view>
    <view v-for="{ task, target, schedule } in tickets" :key="target"
      :data-visit-id="task.visitId" :data-task-source="task.source" class="ticket">
      <view class="ticket-top">
        <view class="schedule">
          <text class="schedule-time">{{ schedule.primary }}</text>
          <view v-if="schedule.secondary" class="schedule-date">
            <text>计划开工</text>
            <text>{{ schedule.secondary }}</text>
          </view>
        </view>
        <text class="task-status" :class="'tone-' + task.status">{{ statusLabels[task.status] }}</text>
      </view>
      <button role="button" tabindex="0" class="job-name" @click="goDetail(task.visitId, task.source)">
        {{ task.serviceName }}
      </button>
      <view class="job-meta">
        <view v-if="task.areaName" class="place">
          <UniIcons type="location" size="16" color="currentColor" aria-hidden="true" />
          <text>{{ task.areaName }}</text>
        </view>
        <text>{{ taskSourceLabel(task) }}</text>
      </view>
      <view v-if="task.inspectionItems?.length" class="items">
        <text v-for="item in task.inspectionItems.slice(0, 2)" :key="item" class="item">{{ item }}</text>
        <text v-if="task.inspectionItems.length > 2" class="item">+{{ task.inspectionItems.length - 2 }} 项</text>
      </view>
      <view class="ticket-actions" :class="{ archived: task.status === 'COMPLETED' }">
        <button role="button" tabindex="0" class="details" @click="goDetail(task.visitId, task.source)">
          {{ task.status === 'IN_PROGRESS' ? '查看作业进度' : '查看详情' }}
          <UniIcons type="right" size="14" color="currentColor" aria-hidden="true" />
        </button>
        <button
          v-if="scope === 'HALL'"
          role="button"
          tabindex="0"
          class="primary claim"
          :disabled="!!activeId"
          @click="claim(task)"
        >
          {{ activeId === target ? '接单中…' : '抢单' }}
        </button>
        <button v-else-if="task.status === 'IN_PROGRESS' || (task.status === 'PENDING' && task.canStart)"
          role="button" tabindex="0" class="primary claim"
          @click="goDetail(task.visitId, task.source, task.status === 'IN_PROGRESS' ? 'progress' : 'start')">
          {{ task.status === 'IN_PROGRESS' ? '记录进度' : '开工确认' }}
        </button>
      </view>
    </view>

    <view v-if="error" class="notice retry">
      <text class="error" role="alert">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load(page > 0)">重新加载</button>
    </view>
    <view v-else-if="loading || !page" class="loading" role="status">正在读取任务…</view>
    <view v-else-if="!rows.length" class="empty-list">
      <view class="empty-emblem" aria-hidden="true">
        <UniIcons type="navigate-filled" size="32" color="#006f68" />
      </view>
      <text class="empty-title">{{ scope === 'HALL' ? '暂无待抢任务' : '暂无此状态的任务' }}</text>
      <text class="empty-help" v-if="scope === 'HALL'">服务商发布作业后，可在这里接单。</text>
      <button v-if="scope === 'HALL'" role="button" tabindex="0" class="secondary existing" @click="goTasks">查看我的任务</button>
      <button v-else-if="status === 'PENDING'" role="button" tabindex="0" class="link" @click="goHall">
        去任务大厅
      </button>
    </view>
    <button v-else-if="hasMore" role="button" tabindex="0" class="secondary more" @click="load(true)">加载更多</button>
  </view>
</template>

<style scoped>
.dispatch { --gutter: 16px; }
.dispatch.hall { padding-top: 0; }
.ops-header {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px 12px;
  overflow: hidden;
  isolation: isolate;
  box-sizing: border-box;
  margin: 0 calc(-1 * var(--gutter));
  padding: 6px 20px 22px;
  min-height: 134px;
  background: var(--pilot-deep);
  color: #fff;
}
.airframe { position: absolute; pointer-events: none; bottom: 0; right: 0; width: 224px; height: 142px; z-index: -1; }
.operator { display: flex; align-items: center; gap: 7px; color: #e2f6f2; font-size: 14px; overflow-wrap: anywhere; }
.reminders {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  width: 44px;
  height: 44px;
  border: 1px solid #c6ebe578;
  border-radius: 50%;
  padding: 0;
  margin: 0;
  overflow: visible;
  background: #0b4648;
  color: #fff;
}
.reminders .pilot-unread { position: absolute; top: -3px; right: -6px; }
.reminders:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.availability { display: flex; grid-column: 1 / -1; align-items: baseline; column-gap: 14px; }
.availability-title { font-size: 18px; font-weight: 600; }
.availability-value { display: inline-flex; align-items: baseline; gap: 6px; }
.availability-number, .schedule-time { font-variant-numeric: tabular-nums; font-weight: 700; }
.availability-number { font-size: 42px; line-height: 1.1; letter-spacing: -1px; color: #a7f6e3; }
.availability-unit { color: #e2f6f2; font-size: 14px; }
.list-head .inbox { order: 1; }
.tabs {
  display: flex;
  margin: -16px calc(-1 * var(--gutter)) 0;
  background: #fff;
  border-bottom: 1px solid var(--pilot-line);
}
.status-tab, .refresh, .job-name, .details {
  box-sizing: border-box;
  background: transparent;
  margin: 0;
  line-height: 1.35;
  border: 0;
  color: var(--pilot-ink);
}
.dispatch button::after { border: 0; }
.status-tab {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-height: 50px;
  font-size: 15px;
  color: var(--pilot-muted);
  padding: 8px 2px;
}
.status-tab.selected { color: var(--pilot-brand); font-weight: 700; }
.status-tab.selected::before { content: ""; position: absolute; bottom: 0; width: 27px; height: 3px; background: currentColor; left: calc(50% - 13.5px); border-radius: 2px 2px 0 0; }
.list-head { display: flex; gap: 7px; align-items: center; margin: 10px 0 6px; }
.list-title { font-size: 18px; font-weight: 700; }
.list-count { color: var(--pilot-muted); font-size: 13px; }
.refresh, .details, .place { display: inline-flex; align-items: center; }
.refresh { gap: 5px; min-height: 44px; margin-left: auto; padding: 6px; color: var(--pilot-brand); font-size: 14px; font-weight: 600; }
.ticket { padding: 16px; margin-bottom: 12px; background: #fff; border: 1px solid var(--pilot-line); border-radius: 12px; }
.ticket-top, .ticket-actions { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.schedule { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 10px; }
.schedule-time { font-size: 27px; line-height: 1.12; letter-spacing: -.6px; color: var(--pilot-deep); }
.schedule-date, .job-meta { color: var(--pilot-muted); font-size: 14px; }
.schedule-date { display: flex; flex-direction: column; font-size: 13px; line-height: 1.4; }
.task-status { display: inline-flex; flex: none; border-radius: 6px; padding: 4px 8px; color: #45615e; background: #edf2f1; font-size: 13px; font-weight: 600; }
.tone-AVAILABLE { color: #04564c; background: #d5f4eb; }
.tone-PENDING { color: #754908; background: #fff2d1; }
.tone-IN_PROGRESS { color: #105979; background: #def4fe; }
.job-name { display: block; width: 100%; min-height: 44px; padding: 8px 0 5px; text-align: left; font-size: 18px; font-weight: 700; overflow-wrap: anywhere; }
.job-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; line-height: 1.5; }
.place { gap: 3px; font-weight: 600; }
.place text, .item { overflow-wrap: anywhere; }
.items { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 10px; }
.item { padding: 3px 7px; border-radius: 5px; color: #375451; background: #f1f6f5; font-size: 13px; line-height: 1.5; }
.ticket-actions { border-top: 1px solid var(--pilot-line); margin-top: 13px; padding-top: 8px; }
.ticket-actions.archived { justify-content: flex-end; padding: 0; margin-bottom: -12px; }
.details { min-height: 44px; gap: 3px; padding: 4px 0; font-size: 14px; color: var(--pilot-brand); font-weight: 600; }
.claim { min-width: 104px; }
.loading, .empty-list { text-align: center; color: var(--pilot-muted); font-size: 14px; }
.loading { padding: 26px 12px; }
.empty-list { display: flex; flex-direction: column; align-items: center; padding: clamp(24px,8vh,72px) 8px; }
.empty-emblem { width: 74px; height: 74px; display: flex; justify-content: center; align-items: center; border-radius: 50%; border: 1px dashed #a7c9c0; background: radial-gradient(circle, #cfebe4 46%, transparent 48%); }
.empty-title { display: block; font-size: 18px; font-weight: 650; color: var(--pilot-ink); margin: 17px 0 7px; }
.empty-help { line-height: 1.6; }
.existing { margin-top: 22px; color: var(--pilot-brand); min-width: 145px; }
.retry { text-align: center; }
.more { width: 100%; }
@media (max-width: 350px) {
  .dispatch { --gutter: 12px; }
  .ops-header { padding-inline: 16px; }
  .airframe { right: -18px; }
  .list-head { gap: 4px; }
  .list-title { font-size: 16px; }
  .ticket { padding: 14px; }
  .schedule { gap: 5px; }
  .schedule-date, .task-status { font-size: 12px; }
  .task-status { padding-inline: 6px; }
  .refresh { font-size: 13px; padding-inline: 4px; }
}
</style>
