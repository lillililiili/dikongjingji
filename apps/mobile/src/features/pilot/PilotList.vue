<script setup lang="ts">
import { computed, ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import {
  getTaskList,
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
const total = ref<number | null>(null)
const tickets = computed(() => rows.value.map(task => ({
  task,
  target: detailUrl(task.visitId, task.source),
  schedule: formatPilotSchedule(task),
})))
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
  <view class="work dispatch">
    <view v-if="scope === 'HALL'" class="between ops-header">
      <view class="radar" aria-hidden="true">
        <view class="radar-sweep" />
        <view class="radar-track" />
      </view>
      <view class="small operator">
        <UniIcons v-if="org" type="shop" size="17" color="currentColor" aria-hidden="true" />
        <text>{{ org }}</text>
      </view>
      <button role="button" tabindex="0" class="reminders" aria-label="任务提醒" @click="openReminders">
        <UniIcons type="notification" size="21" color="currentColor" aria-hidden="true" />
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
      <view class="ticket-actions">
        <button role="button" tabindex="0" class="details" @click="goDetail(task.visitId, task.source)">
          查看详情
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
      </view>
    </view>

    <view v-if="error" class="notice retry">
      <text class="error" role="alert">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load(page > 0)">重新加载</button>
    </view>
    <view v-else-if="loading || !page" class="loading" role="status">正在读取任务…</view>
    <view v-else-if="!rows.length" class="empty-list">
      <view class="empty-emblem" aria-hidden="true">
        <UniIcons type="navigate-filled" size="32" color="#00776b" />
      </view>
      <text class="empty-title">{{ scope === 'HALL' ? '暂无待抢任务' : '暂无此状态的任务' }}</text>
      <text class="empty-help" v-if="scope === 'HALL'">服务商发布作业后，可在这里接单。</text>
      <button v-else-if="status === 'PENDING'" role="button" tabindex="0" class="link" @click="goHall">
        去任务大厅
      </button>
    </view>
    <button v-else-if="hasMore" role="button" tabindex="0" class="secondary more" @click="load(true)">加载更多</button>
  </view>
</template>

<style scoped>
.dispatch .ops-header {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 0 12px;
  overflow: hidden;
  isolation: isolate;
  padding: 12px 16px 18px 20px;
  border-radius: 18px;
  background: linear-gradient(108deg, #083f46 15%, #145c60 100%);
  color: #fff;
}
.operator {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  color: #dbf4eb;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.reminders {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  width: 44px;
  height: 44px;
  border: 1px solid rgba(225, 251, 240, .32);
  border-radius: 50%;
  padding: 0;
  margin: 0;
  background: #245e61;
  color: #fff;
}
.availability {
  position: relative;
  display: flex;
  grid-column: 1 / -1;
  align-items: baseline;
  column-gap: 12px;
  margin-top: 7px;
}
.availability-title { font-size: 18px; font-weight: 650; }
.availability-value { display: inline-flex; align-items: baseline; gap: 5px; }
.availability-number, .schedule-time {
  font-family: 'Barlow', 'Arial', sans-serif;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}
.availability-number { font-size: 34px; line-height: 1; letter-spacing: -1px; }
.availability-unit { color: #d1e9e2; font-size: 13px; }
.radar, .radar::before, .radar::after {
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
  border: 1px solid rgba(175, 231, 210, .23);
}
.radar {
  width: 168px;
  height: 168px;
  top: -3px;
  right: -46px;
  background: repeating-radial-gradient(circle, transparent 0 18px, rgba(175,231,210,.15) 19px 20px, transparent 21px 37px);
}
.radar::before, .radar::after { content: ''; width: 5px; height: 5px; background: #91d5bc; }
.radar::before { top: 46px; left: 48px; }
.radar::after { top: 70px; left: 102px; }
.radar-sweep {
  position: absolute;
  top: 0;
  left: 0;
  width: 50%;
  height: 50%;
  border-radius: 100% 0 0;
  background: linear-gradient(155deg, transparent 30%, rgba(131,215,187,.17));
  border-bottom: 1px solid rgba(175,231,210,.36);
  transform-origin: bottom right;
  transform: rotate(31deg);
}
.radar-track {
  position: absolute;
  top: 44%;
  left: 15%;
  width: 63%;
  border-top: 1px dashed rgba(175,231,210,.4);
  transform: rotate(-32deg);
}
.tabs {
  display: flex;
  padding: 4px;
  border-radius: 13px;
  background: #e2ece8;
}
.status-tab, .refresh, .job-name, .details {
  box-sizing: border-box;
  background: transparent;
  margin: 0;
  line-height: 1.35;
  border: 0;
  color: var(--pilot-ink, #142f35);
}
.dispatch button::after { border: 0; }
.status-tab {
  flex: 1;
  min-height: 44px;
  border-radius: 10px;
  font-size: 15px;
  color: var(--pilot-muted);
  padding: 8px 2px;
}
.status-tab.selected { background: #fff; color: var(--pilot-brand); font-weight: 700; box-shadow: 0 1px 4px #153c3714; }
.list-head { display: flex; gap: 7px; align-items: center; margin: 9px 0 3px; }
.list-title { font-size: 18px; font-weight: 700; }
.list-count { color: var(--pilot-muted); font-size: 13px; }
.refresh, .details, .place { display: inline-flex; align-items: center; }
.refresh { gap: 5px; min-height: 44px; margin-left: auto; padding: 6px; color: var(--pilot-muted); font-size: 14px; }
.ticket { padding: 16px; margin-bottom: 12px; background: #fff; border: 1px solid var(--pilot-line); border-radius: 16px; }
.ticket-top, .ticket-actions { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.schedule { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 8px; }
.schedule-time { font-size: 27px; line-height: 1.12; letter-spacing: -.6px; color: #104c50; }
.schedule-date, .job-meta { color: var(--pilot-muted); font-size: 13px; }
.schedule-date { display: flex; flex-direction: column; font-size: 12px; line-height: 1.4; }
.task-status { display: inline-flex; flex: none; border-radius: 6px; padding: 4px 8px; color: #364f4d; background: #eaf0ef; font-size: 12px; font-weight: 600; }
.tone-AVAILABLE, .tone-PENDING { color: #83500a; background: #fff1cf; }
.tone-IN_PROGRESS { color: #086453; background: #d9f4e8; }
.job-name { display: block; width: 100%; min-height: 44px; padding: 8px 0 5px; text-align: left; font-size: 19px; font-weight: 700; overflow-wrap: anywhere; }
.job-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; line-height: 1.5; }
.place { gap: 3px; font-weight: 600; }
.place text, .item { overflow-wrap: anywhere; }
.items { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 10px; }
.item { padding: 3px 7px; border-radius: 5px; color: #496260; background: #f0f5f2; font-size: 12px; line-height: 1.5; }
.ticket-actions { border-top: 1px dashed var(--pilot-line); margin-top: 13px; padding-top: 8px; }
.details { min-height: 44px; gap: 3px; padding: 4px 6px 4px 0; font-size: 14px; color: var(--pilot-brand); }
.claim { min-width: 98px; }
.loading, .empty-list { text-align: center; color: var(--pilot-muted); font-size: 14px; }
.loading { padding: 26px 12px; }
.empty-list { display: flex; flex-direction: column; align-items: center; padding: 36px 18px; border-radius: 16px; background: #fff; border: 1px solid var(--pilot-line); }
.empty-emblem { width: 74px; height: 74px; display: flex; justify-content: center; align-items: center; border-radius: 50%; border: 1px dashed #bedbcf; background: radial-gradient(circle, #d6ede3 41%, #f4fbf7 43%); }
.empty-title { display: block; font-size: 17px; font-weight: 650; color: var(--pilot-ink); margin: 15px 0 5px; }
.empty-help { line-height: 1.6; }
.retry { text-align: center; }
.more { width: 100%; }
</style>
