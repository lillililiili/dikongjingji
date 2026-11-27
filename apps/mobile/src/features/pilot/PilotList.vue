<script setup lang="ts">
import { ref } from 'vue'
import {
  getTaskList,
  getPilotProfile,
  goDetail,
  requirePilotLogin,
  taskCommands,
  handlePilotError,
  formatPilotDate,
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
const statuses: PilotStatus[] = ['PENDING', 'IN_PROGRESS', 'COMPLETED']
const command = taskCommands()
let revision = 0
async function load(more = false) {
  if (!requirePilotLogin() || (more && (loading.value || !hasMore.value))) return
  const stamp = ++revision,
    next = more ? page.value + 1 : 1
  loading.value = true
  error.value = ''
  if (!more) {
    rows.value = []
    hasMore.value = false
    page.value = 0
    org.value = ''
  }
  try {
    const [result, profile] = await Promise.all([
      getTaskList(props.scope, status.value, next),
      props.scope === 'HALL' && !more ? getPilotProfile() : null,
    ])
    if (stamp !== revision) return
    if (profile) org.value = profile.organizationName
    const unique = new Map((more ? rows.value : []).map((row) => [row.visitId, row]))
    for (const row of result.items) unique.set(row.visitId, row)
    rows.value = [...unique.values()]
    // Claimed tasks can disappear between requests; deduplication must not keep paging the last page.
    hasMore.value = result.items.length === result.pageSize && result.page * result.pageSize < result.total
    page.value = next
  } catch (e) {
    if (stamp === revision) error.value = handlePilotError(e)
  } finally {
    if (stamp === revision) loading.value = false
    uni.stopPullDownRefresh()
  }
}
function pick(s: PilotStatus) {
  if (status.value !== s) {
    status.value = s
    commandError.value = ''
    void load()
  }
}
async function claim(row: PilotTask) {
  if (activeId.value) return
  activeId.value = row.visitId
  commandError.value = ''
  try {
    await command(row, 'claim')
    goDetail(row.visitId)
  } catch (e) {
    commandError.value = handlePilotError(e)
    await load()
  } finally {
    activeId.value = ''
  }
}
defineExpose({ load })
</script>
<template>
  <view class="work">
    <view class="between">
      <text v-if="scope === 'HALL'" class="small">{{ org }}</text>
      <view v-else class="segs" role="group">
        <button
          role="button"
          tabindex="0"
          v-for="s in statuses"
          :key="s"
          class="tab"
          :class="{ active: s === status }"
          @click="pick(s)"
        >
          {{ statusLabels[s] }}
        </button>
      </view>
      <button role="button" tabindex="0" class="link" :disabled="loading" :aria-disabled="loading" @click="load()">刷新</button>
    </view>
    <view v-if="commandError" class="error" role="alert">{{ commandError }}</view>
    <view v-for="row in rows" :key="row.visitId" class="card">
      <view class="between">
        <text class="small">第 {{ row.visitNo }} 次巡检</text>
        <text v-if="row.areaName" class="chip">{{ row.areaName }}</text>
      </view>
      <button role="button" tabindex="0" class="title task-link" @click="goDetail(row.visitId)">
        {{ row.serviceName }}
      </button>
      <view class="time">{{ formatPilotDate(row.plannedStartAt) }}</view>
      <view v-if="row.inspectionItems?.length" class="chips">
        <text v-for="item in row.inspectionItems.slice(0, 2)" :key="item" class="chip">{{ item }}</text>
        <text v-if="row.inspectionItems.length > 2" class="chip">
          +{{ row.inspectionItems.length - 2 }} 项
        </text>
      </view>
      <view class="rule" />
      <view class="between">
        <button role="button" tabindex="0" class="link" @click="goDetail(row.visitId)">查看详情</button>
        <button
          role="button"
          tabindex="0"
          v-if="scope === 'HALL'"
          class="primary"
          :disabled="!!activeId"
          @click="claim(row)"
        >
          抢单
        </button>
        <text v-else class="small">{{ statusLabels[row.status] }}</text>
      </view>
    </view>
    <view v-if="error" class="notice">
      <text class="error">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load(page > 0)">重新加载</button>
    </view>
    <view v-else-if="loading" class="empty">正在读取任务…</view>
    <view v-else-if="!rows.length" class="empty">
      {{ scope === 'HALL' ? '暂无待抢任务' : '暂无此状态的任务' }}
    </view>
    <button
      role="button"
      tabindex="0"
      v-else-if="hasMore"
      class="secondary"
      @click="load(true)"
    >
      加载更多
    </button>
  </view>
</template>
<style scoped>
.segs {
  display: flex;
  align-items: center;
  gap: 3px;
  flex-wrap: wrap;
}
.tab {
  padding: 4px 10px;
  border-radius: 7px;
  color: #44576b;
  background: transparent;
  font-size: 14px;
}
.tab.active {
  color: white;
  background: #142033;
}
.task-link {
  background: none;
  text-align: left;
  padding: 0;
  line-height: 1.4;
  min-height: 44px;
  margin: 3px 0;
  width: 100%;
}
.work > .between {
  margin-bottom: 10px;
}
</style>
