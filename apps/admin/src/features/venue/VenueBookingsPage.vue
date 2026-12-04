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
  createProviderVenueBookingApi,
  createVenueApi,
  PROVIDER_VENUE_BASE,
  VENUE_BOOKING_STATUS_OPTIONS,
  venueBookingStatusOption,
  type OpsVenueSummary,
  type ProviderVenueBookingItem,
  type VenueBookingFilters,
} from './venue-api'

const bookingApi = createProviderVenueBookingApi(http)
const venueApi = createVenueApi(http, PROVIDER_VENUE_BASE)
const checkinApi = createCheckinVerificationApi(http)

const venues = ref<OpsVenueSummary[]>([])
let retryVenues = false
const manualCode = ref('')
const verifying = ref(false)

const list = usePagedList<ProviderVenueBookingItem, VenueBookingFilters>(
  (filters, page, size) => bookingApi.list(filters, page, size),
  { venueId: '', status: '', keyword: '' },
)

async function loadVenues(): Promise<void> {
  retryVenues = false
  try {
    const options = new Map<string, OpsVenueSummary>()
    for (let page = 1; ; page++) {
      const result = await venueApi.list({ keyword: '', cityCode: '', status: '' }, page, 50)
      const previousSize = options.size
      for (const venue of result.items) options.set(venue.venueId, venue)
      if (!result.hasMore) break
      if (options.size === previousSize) throw new Error('场馆列表加载不完整，请重新打开筛选框重试')
    }
    venues.value = [...options.values()]
  } catch (failure) {
    retryVenues = true
    showError(failure)
  }
}

async function verifyCode(code: string, sessionId?: string): Promise<void> {
  const trimmed = code.trim()
  if (!trimmed || verifying.value) return
  verifying.value = true
  try {
    const record = await checkinApi.verify(trimmed, sessionId ? 'VENUE' : undefined, sessionId)
    ElMessage.success(`核销成功（尾号 ${record.codeTail}）`)
    if (manualCode.value.trim() === trimmed) manualCode.value = ''
    await list.load()
  } catch (failure) {
    showError(failure)
  } finally {
    verifying.value = false
  }
}

async function verifyRow(row: ProviderVenueBookingItem): Promise<void> {
  if (verifying.value) return
  const confirmed = await confirmAction({
    title: '确认到馆核销',
    message: `确认核销预约单“${row.code}”（${row.venueName} · ${row.projectName}，共 ${row.people} 人）？`,
    confirmText: '确认核销',
  })
  if (!confirmed) return
  await verifyCode(row.code, row.sessionId)
}

onMounted(() => {
  void loadVenues()
  void list.load()
})
</script>

<template>
  <PageSection
    title="场馆预约与核销"
    description="查看本机构场馆的客户预约单，支持输入到馆核销码（VEN-...）或直接对预约单执行网页核销。"
  >
    <div class="checkin-bar">
      <span class="checkin-bar__label">快速核销：</span>
      <el-input
        v-model="manualCode"
        clearable
        maxlength="40"
        placeholder="输入或扫码录入 VEN- 开头的预约核销码"
        style="width: 300px"
        @keyup.enter="verifyCode(manualCode)"
      />
      <el-button type="success" :loading="verifying" :disabled="!manualCode.trim()" @click="verifyCode(manualCode)">
        立即核销
      </el-button>
    </div>

    <el-form inline @submit.prevent="list.search()">
      <el-form-item label="场馆">
        <el-select v-model="list.filters.venueId" clearable placeholder="全部场馆" style="width: 200px"
          @change="list.search()" @visible-change="open => open && retryVenues && loadVenues()">
          <el-option v-for="venue in venues" :key="venue.venueId" :label="venue.name" :value="venue.venueId" />
        </el-select>
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="list.filters.status" clearable placeholder="全部" style="width: 120px" @change="list.search()">
          <el-option v-for="option in VENUE_BOOKING_STATUS_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="搜索">
        <el-input v-model="list.filters.keyword" clearable maxlength="40" placeholder="核销码 / 项目名" @clear="list.search()" />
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
      row-key="bookingId"
      empty-text="暂无场馆预约记录"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <el-table-column prop="code" label="核销码" width="165" />
      <el-table-column label="场馆与项目" min-width="200">
        <template #default="{ row }">
          <div>{{ (row as ProviderVenueBookingItem).projectName }}</div>
          <div class="sub">{{ (row as ProviderVenueBookingItem).venueName }}</div>
        </template>
      </el-table-column>
      <el-table-column label="预约场次" width="165">
        <template #default="{ row }">{{ formatDateTime((row as ProviderVenueBookingItem).startsAt) }}</template>
      </el-table-column>
      <el-table-column label="人数 / 参与人" min-width="160">
        <template #default="{ row }">
          <div>{{ (row as ProviderVenueBookingItem).people }} 人</div>
          <div v-if="(row as ProviderVenueBookingItem).participants.length" class="sub">
            {{ (row as ProviderVenueBookingItem).participants.join('、') }}
          </div>
        </template>
      </el-table-column>
      <el-table-column label="实付金额" width="100">
        <template #default="{ row }">{{ formatYuan((row as ProviderVenueBookingItem).amountMinor) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="95">
        <template #default="{ row }">
          <el-tag :type="venueBookingStatusOption((row as ProviderVenueBookingItem).status).tag">
            {{ venueBookingStatusOption((row as ProviderVenueBookingItem).status).label }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="核销 / 下单时间" width="165">
        <template #default="{ row }">
          <div v-if="(row as ProviderVenueBookingItem).checkedInAt">
            核销 {{ formatDateTime((row as ProviderVenueBookingItem).checkedInAt) }}
          </div>
          <div v-else class="sub">下单 {{ formatDateTime((row as ProviderVenueBookingItem).createdAt) }}</div>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="100" fixed="right">
        <template #default="{ row }">
          <el-button
            v-if="(row as ProviderVenueBookingItem).status === 'CONFIRMED'"
            link
            type="success"
            :disabled="verifying"
            @click="verifyRow(row as ProviderVenueBookingItem)"
          >
            到馆核销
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
