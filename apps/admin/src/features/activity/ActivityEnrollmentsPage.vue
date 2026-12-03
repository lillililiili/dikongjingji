<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, ref } from 'vue'

import { http } from '@/core/http'
import { createCheckinVerificationApi } from '@/core/ops/checkin-api'
import { formatYuan } from '@/core/ops/ops-common'
import { confirmAction, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { usePagedList } from '@/core/ui/use-paged-list'

import {
  ACTIVITY_TICKET_STATUS_OPTIONS,
  activityTicketStatusOption,
  createActivityApi,
  createProviderActivityEnrollmentApi,
  ENROLLMENT_STATUS_LABELS,
  PROVIDER_ACTIVITY_BASE,
  type ActivityEnrollmentFilters,
  type OpsActivitySummary,
  type ProviderActivityTicketItem,
} from './activity-api'

const enrollmentApi = createProviderActivityEnrollmentApi(http)
const activityApi = createActivityApi(http, PROVIDER_ACTIVITY_BASE)
const checkinApi = createCheckinVerificationApi(http)

const activities = ref<OpsActivitySummary[]>([])
let retryActivities = false
const manualCode = ref('')
const verifying = ref(false)

const list = usePagedList<ProviderActivityTicketItem, ActivityEnrollmentFilters>(
  (filters, page, size) => enrollmentApi.list(filters, page, size),
  { activityId: '', status: '', keyword: '' },
)

async function loadActivities(): Promise<void> {
  retryActivities = false
  try {
    const options = new Map<string, OpsActivitySummary>()
    for (let page = 1; ; page++) {
      const result = await activityApi.list({ keyword: '', cityCode: '', type: '', status: '' }, page, 50)
      const previousSize = options.size
      for (const activity of result.items) options.set(activity.activityId, activity)
      if (!result.hasMore) break
      if (options.size === previousSize) throw new Error('活动列表加载不完整，请重新打开筛选框重试')
    }
    activities.value = [...options.values()]
  } catch (failure) {
    retryActivities = true
    showError(failure)
  }
}

async function verifyCode(code: string, sessionId?: string): Promise<void> {
  const trimmed = code.trim()
  if (!trimmed || verifying.value) return
  verifying.value = true
  try {
    const record = await checkinApi.verify(trimmed, sessionId ? 'ACTIVITY' : undefined, sessionId)
    ElMessage.success(`签到核销成功（尾号 ${record.codeTail}）`)
    if (manualCode.value.trim() === trimmed) manualCode.value = ''
    await list.load()
  } catch (failure) {
    showError(failure)
  } finally {
    verifying.value = false
  }
}

async function verifyRow(row: ProviderActivityTicketItem): Promise<void> {
  if (verifying.value) return
  const confirmed = await confirmAction({
    title: '确认活动签到核销',
    message: `确认核销参与人“${row.participantName}”的报名凭证“${row.ticketCode}”（${row.activityTitle}）？`,
    confirmText: '确认签到',
  })
  if (!confirmed) return
  await verifyCode(row.ticketCode, row.sessionId)
}

function canCheckIn(row: ProviderActivityTicketItem): boolean {
  return row.status === 'ACTIVE' && row.enrollmentStatus === 'CONFIRMED'
}

onMounted(() => {
  void loadActivities()
  void list.load()
})
</script>

<template>
  <PageSection
    title="活动报名与核销"
    description="查看本机构主办或承办活动的报名参与人凭证，支持输入 ACT- 开头的凭证码或对已确认凭证执行网页签到核销。"
  >
    <div class="checkin-bar">
      <span class="checkin-bar__label">快速签到：</span>
      <el-input
        v-model="manualCode"
        clearable
        maxlength="40"
        placeholder="输入或扫码录入 ACT- 开头的报名凭证码"
        style="width: 300px"
        @keyup.enter="verifyCode(manualCode)"
      />
      <el-button type="success" :loading="verifying" :disabled="!manualCode.trim()" @click="verifyCode(manualCode)">
        立即签到
      </el-button>
    </div>

    <el-form inline @submit.prevent="list.search()">
      <el-form-item label="活动">
        <el-select v-model="list.filters.activityId" clearable placeholder="全部本机构活动" style="width: 220px"
          @change="list.search()" @visible-change="open => open && retryActivities && loadActivities()">
          <el-option v-for="activity in activities" :key="activity.activityId" :label="activity.title" :value="activity.activityId" />
        </el-select>
      </el-form-item>
      <el-form-item label="凭证状态">
        <el-select v-model="list.filters.status" clearable placeholder="全部" style="width: 120px" @change="list.search()">
          <el-option v-for="option in ACTIVITY_TICKET_STATUS_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="搜索">
        <el-input v-model="list.filters.keyword" clearable maxlength="40" placeholder="凭证码 / 姓名 / 活动名" @clear="list.search()" />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" native-type="submit">查询</el-button>
        <el-button @click="list.reset()">重置</el-button>
      </el-form-item>
    </el-form>

    <PagedTable
      :items="list.items.value"
      :total="list.total.value"
      :page="list.page.value"
      :size="list.size.value"
      :loading="list.loading.value"
      :error="list.error.value"
      row-key="ticketId"
      empty-text="暂无活动报名记录"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <el-table-column prop="ticketCode" label="报名凭证码" width="165" />
      <el-table-column label="参与人" width="140">
        <template #default="{ row }">
          <div>{{ (row as ProviderActivityTicketItem).participantName }}</div>
          <div v-if="(row as ProviderActivityTicketItem).participantAge !== null" class="sub">
            {{ (row as ProviderActivityTicketItem).participantAge }} 岁
          </div>
        </template>
      </el-table-column>
      <el-table-column label="活动与场次" min-width="220">
        <template #default="{ row }">
          <div>{{ (row as ProviderActivityTicketItem).activityTitle }}</div>
          <div class="sub">
            {{ formatDateTime((row as ProviderActivityTicketItem).startsAt) }}
            <template v-if="(row as ProviderActivityTicketItem).sessionLabel">
              · {{ (row as ProviderActivityTicketItem).sessionLabel }}
            </template>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="单价" width="95">
        <template #default="{ row }">
          {{ (row as ProviderActivityTicketItem).unitAmountMinor === null || (row as ProviderActivityTicketItem).unitAmountMinor === 0
            ? '免费'
            : formatYuan((row as ProviderActivityTicketItem).unitAmountMinor) }}
        </template>
      </el-table-column>
      <el-table-column label="报名单 / 凭证状态" width="145">
        <template #default="{ row }">
          <el-tag :type="activityTicketStatusOption((row as ProviderActivityTicketItem).status).tag">
            {{ activityTicketStatusOption((row as ProviderActivityTicketItem).status).label }}
          </el-tag>
          <span class="sub" style="margin-left: 6px">
            {{ ENROLLMENT_STATUS_LABELS[(row as ProviderActivityTicketItem).enrollmentStatus] ?? (row as ProviderActivityTicketItem).enrollmentStatus }}
          </span>
        </template>
      </el-table-column>
      <el-table-column label="签到 / 报名时间" width="165">
        <template #default="{ row }">
          <div v-if="(row as ProviderActivityTicketItem).checkedInAt">
            签到 {{ formatDateTime((row as ProviderActivityTicketItem).checkedInAt) }}
          </div>
          <div v-else class="sub">报名 {{ formatDateTime((row as ProviderActivityTicketItem).createdAt) }}</div>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="100" fixed="right">
        <template #default="{ row }">
          <el-button
            v-if="canCheckIn(row as ProviderActivityTicketItem)"
            link
            type="success"
            :disabled="verifying"
            @click="verifyRow(row as ProviderActivityTicketItem)"
          >
            签到核销
          </el-button>
        </template>
      </el-table-column>
    </PagedTable>
  </PageSection>
</template>

<style scoped>
.checkin-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.checkin-bar__label {
  font-size: 13px;
  font-weight: 600;
}

.sub {
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
