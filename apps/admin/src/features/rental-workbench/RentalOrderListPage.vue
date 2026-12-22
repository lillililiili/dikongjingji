<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'

import { http } from '@/core/http'
import { formatDateTime, formatMoney } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { usePagedList } from '@/core/ui/use-paged-list'

import {
  createRentalWorkbenchApi,
  lesseeLabel,
  ORDER_STATUS,
  RETURN_TASKS,
  RETURN_MODE_LABELS,
  ORDER_STATUS_OPTIONS,
  type OrderFilters,
  type RentalOrder,
} from './rental-api'

const api = createRentalWorkbenchApi(http)
const router = useRouter()

function parseStatus(raw: unknown): OrderFilters['status'] {
  return ORDER_STATUS_OPTIONS.find((item) => item.value === raw)?.value ?? ''
}

function filters(): OrderFilters {
  const query = router.currentRoute?.value?.query
  const returnTask = RETURN_TASKS.find(task => task.value === query?.returnTask)?.value ?? ''
  return { returnTask, status: returnTask ? 'IN_USE' : parseStatus(query?.status) }
}

const list = usePagedList<RentalOrder, OrderFilters>((values, page, size) => api.orders(values, page, size), filters())

if (router.currentRoute) {
  watch(() => router.currentRoute.value.query, () => {
    const next = filters()
    if (next.status !== list.filters.status || next.returnTask !== list.filters.returnTask) {
      Object.assign(list.filters, next)
      void list.search()
    }
  })
}

function chooseTask(value: unknown): void {
  const task = RETURN_TASKS.find(item => item.value === value)?.value
  void router.replace({ query: task ? { returnTask: task } : {} })
}

function chooseStatus(status: string | undefined): void {
  void router.replace({ query: status ? { status } : {} })
}

function dueLabel(row: RentalOrder): string {
  switch (row.returnPlan?.phase) {
    case 'TWO_DAYS': return '还有 2 天到期'
    case 'TOMORROW': return '明天到期'
    case 'TODAY': return '今天到期'
    case 'OVERDUE': return row.returnPlan.appointment?.requestedOnTime ? '已按时预约 · 待核实' : '已过归还日'
    default: return ''
  }
}

function open(row: RentalOrder): void {
  void router.push({ name: 'workbench-rental-order', params: { orderId: row.rentalOrderId }, query: router.currentRoute?.value?.query })
}

onMounted(() => {
  void list.load()
})
</script>

<template>
  <PageSection title="租赁订单" description="客户确认合同后生成。付清租金后录入交接；核对后按实际交接时间起租、实际归还时间停租。">
    <div class="toolbar">
      <el-select :model-value="list.filters.status" clearable placeholder="全部状态" style="width: 220px"
                 @change="chooseStatus">
        <el-option v-for="option in ORDER_STATUS_OPTIONS" :key="option.value" :label="option.label"
                   :value="option.value" />
      </el-select>
      <el-radio-group :model-value="list.filters.returnTask" aria-label="归还安排" @change="chooseTask">
        <el-radio-button value="">全部</el-radio-button>
        <el-radio-button v-for="task in RETURN_TASKS" :key="task.value" :value="task.value">{{ task.label }}</el-radio-button>
      </el-radio-group>
      <el-button @click="list.load()">刷新</el-button>
    </div>
    <PagedTable
      :items="list.items.value"
      :total="list.total.value"
      :page="list.page.value"
      :size="list.size.value"
      :loading="list.loading.value"
      :error="list.error.value"
      row-key="rentalOrderId"
      empty-text="还没有租赁订单"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <el-table-column v-if="!list.filters.returnTask" label="合同编号" width="180">
        <template #default="{ row }">{{ (row as RentalOrder).contract.contractNo }}</template>
      </el-table-column>
      <el-table-column label="设备" min-width="200">
        <template #default="{ row }">
          <div>{{ (row as RentalOrder).contract.productName }}</div>
          <div v-if="list.filters.returnTask" class="muted">{{ row.contract.contractNo }}</div>
          <div class="muted">{{ (row as RentalOrder).contract.direct ? '直接租赁' : '询价租赁' }} · {{ (row as RentalOrder).contract.skuName }} · {{ (row as RentalOrder).contract.quantity }} 台</div>
        </template>
      </el-table-column>
      <el-table-column label="承租方" min-width="170">
        <template #default="{ row }">{{ lesseeLabel((row as RentalOrder).contract.lessee) }}</template>
      </el-table-column>
      <el-table-column label="归还安排" min-width="205">
        <template #default="{ row }">
          <div>{{ RETURN_MODE_LABELS[(row as RentalOrder).contract.returnMode] }}</div>
          <template v-if="row.returnPlan?.appointment">
            <div>{{ formatDateTime(row.returnPlan.appointment.pickupAt) }}</div>
            <el-tag v-if="row.status === 'IN_USE' && Date.parse(row.returnPlan.appointment.pickupAt) <= Date.now()" size="small" type="warning">
              已过预约时间 · 待核实
            </el-tag>
            <el-tag v-else-if="row.status === 'IN_USE'" size="small" :type="row.returnPlan.appointment.confirmedAt ? 'success' : 'warning'">
              {{ row.returnPlan.appointment.confirmedAt ? '已确认上门' : '预约待确认' }}
            </el-tag>
          </template>
          <div v-else-if="row.status === 'IN_USE' && row.contract.returnMode === 'COLLECT'" class="muted">未预约，请联系客户</div>
        </template>
      </el-table-column>
      <el-table-column v-if="list.filters.returnTask" label="联系人" min-width="140">
        <template #default="{ row }">
          <div>{{ row.contract.place.recipientName }}</div>
          <div>{{ row.contract.place.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') }}</div>
        </template>
      </el-table-column>
      <el-table-column label="租期" width="190">
        <template #default="{ row }">
          <div v-if="list.filters.returnTask">应还 {{ row.contract.endDate }}</div>
          <div v-else>{{ row.contract.startDate }} 至 {{ row.contract.endDate }}</div>
          <el-tag v-if="dueLabel(row as RentalOrder)" size="small" :type="row.returnPlan.phase === 'OVERDUE' ? 'danger' : 'warning'">
            {{ dueLabel(row as RentalOrder) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column v-if="!list.filters.returnTask" label="合计" width="120">
        <template #default="{ row }">{{ formatMoney((row as RentalOrder).contract.totalMinor) }}</template>
      </el-table-column>
      <el-table-column v-if="!list.filters.returnTask" label="付款" width="150">
        <template #default="{ row }">
          <span v-if="(row as RentalOrder).payment.paidAt">{{ formatDateTime((row as RentalOrder).payment.paidAt) }}</span>
          <span v-else class="muted">未付款</span>
        </template>
      </el-table-column>
      <el-table-column v-if="!list.filters.returnTask" label="状态" width="180">
        <template #default="{ row }">
          <el-tag :type="ORDER_STATUS[(row as RentalOrder).status].tag" effect="plain">
            {{ ORDER_STATUS[(row as RentalOrder).status].label }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="90" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="open(row as RentalOrder)">查看</el-button>
        </template>
      </el-table-column>
    </PagedTable>
  </PageSection>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}

.muted {
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
