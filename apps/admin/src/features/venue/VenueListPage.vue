<script setup lang="ts">
import PromotionQr from '@/core/promotion/PromotionQr.vue'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { http } from '@/core/http'
import { describeMissing } from '@/core/ops/ops-common'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import { usePagedList } from '@/core/ui/use-paged-list'
import CityPicker from '@/features/content/components/CityPicker.vue'

import {
  createVenueApi,
  OPS_VENUE_BASE,
  PROVIDER_VENUE_BASE,
  PUBLISH_FIELD_LABELS,
  VENUE_STATUS_OPTIONS,
  venueStatus,
  type OpsVenueSummary,
  type VenueFilters,
} from './venue-api'

const props = defineProps<{
  merchant?: boolean
}>()

const router = useRouter()
const api = createVenueApi(http, props.merchant ? PROVIDER_VENUE_BASE : OPS_VENUE_BASE)
const { cityName } = useCityNames()
const list = usePagedList<OpsVenueSummary, VenueFilters>((filters, page, size) => api.list(filters, page, size),
  { keyword: '', cityCode: '', status: '' })
const busy = ref(false)

async function operate(row: OpsVenueSummary, action: 'publish' | 'offline' | 'remove'): Promise<void> {
  if (busy.value) return
  const settings = {
    publish: { label: '上线', message: '上线后，客户可在 App 查看场馆并预约开放的场次。' },
    offline: { label: '下线', message: '下线后将停止新预约，已有预约仍可履约。' },
    remove: { label: '删除', message: '删除后将从场馆列表移除，无法恢复。历史预约记录会保留。' },
  }[action]
  busy.value = true
  try {
    if (!(await confirmAction({
      title: `确认${settings.label}场馆`,
      message: `“${row.name}”${settings.message}`,
      confirmText: settings.label,
      danger: action !== 'publish',
    }))) return
    if (action === 'remove') await api.remove(row.venueId, row.version)
    else await api[action](row.venueId, row.version, '')
    notifyRecorded(`${settings.label}场馆`)
    await list.load()
  } catch (failure) {
    const missing = describeMissing(failure, PUBLISH_FIELD_LABELS)
    showError(missing ? new Error(`${missing}。请点击场馆名称进入详情，补齐后再上线。`) : failure)
    await list.load()
  } finally {
    busy.value = false
  }
}

function open(venueId: string): void {
  void router.push({ name: props.merchant ? 'workbench-venue-detail' : 'venue-detail', params: { venueId } })
}

onMounted(() => {
  void list.load()
})
</script>

<template>
  <PageSection
    title="体验场馆"
    :description="merchant ? '管理本机构名下的线下体验场馆、预约项目、场次排期与馆内展示设备。' : '管理线下体验场馆、预约项目、场次排期与馆内展示设备。'"
  >
    <template #actions>
      <el-button v-if="!merchant" @click="router.push({ name: 'online-experiences' })">线上体验项目</el-button>
      <el-button v-if="merchant" @click="router.push({ name: 'workbench-venue-bookings' })">预约与核销</el-button>
      <el-button type="primary" @click="router.push({ name: merchant ? 'workbench-venue-new' : 'venue-new' })">新建场馆</el-button>
    </template>

    <el-form inline @submit.prevent="list.search()">
      <el-form-item label="场馆">
        <el-input v-model="list.filters.keyword" clearable maxlength="20" placeholder="名称或地址" @clear="list.search()" />
      </el-form-item>
      <el-form-item label="所在城市">
        <CityPicker v-model="list.filters.cityCode" placeholder="全部城市" @update:model-value="list.search()" />
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="list.filters.status" clearable placeholder="全部" style="width: 120px" @change="list.search()">
          <el-option v-for="option in VENUE_STATUS_OPTIONS" :key="option.value" :label="option.label"
                     :value="option.value" />
        </el-select>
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
      row-key="venueId"
      :origin-resource="merchant ? undefined : 'VENUE'"
      empty-text="没有符合条件的场馆"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <el-table-column label="场馆" min-width="220">
        <template #default="{ row }">
          <el-button link type="primary" @click="open((row as OpsVenueSummary).venueId)">
            {{ (row as OpsVenueSummary).name }}
          </el-button>
        </template>
      </el-table-column>
      <el-table-column label="所在城市" width="120">
        <template #default="{ row }">{{ cityName((row as OpsVenueSummary).cityCode) }}</template>
      </el-table-column>
      <el-table-column v-if="!merchant" prop="operatorName" label="运营机构" min-width="180" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="venueStatus((row as OpsVenueSummary).status).tag">
            {{ venueStatus((row as OpsVenueSummary).status).label }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="projectCount" label="启用项目" width="90" />
      <el-table-column prop="upcomingSessionCount" label="未来场次" width="90" />
      <el-table-column v-if="!merchant" prop="sortOrder" label="排序" width="70" />
      <el-table-column label="最后修改" width="160">
        <template #default="{ row }">{{ formatDateTime((row as OpsVenueSummary).updatedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="205" fixed="right">
        <template #default="{ row }">
          <PromotionQr v-if="row.status === 'PUBLISHED'" link
                       :target="{ kind: 'VENUE', id: row.venueId, name: row.name, cityCode: row.cityCode, cityName: cityName(row.cityCode) }" />
          <el-button v-if="row.status === 'PUBLISHED'" link type="primary" :disabled="busy" @click="operate(row as OpsVenueSummary, 'offline')">下线</el-button>
          <el-button v-else link type="primary" :disabled="busy" @click="operate(row as OpsVenueSummary, 'publish')">上线</el-button>
          <el-button link type="danger" :disabled="busy" @click="operate(row as OpsVenueSummary, 'remove')">删除</el-button>
        </template>
      </el-table-column>
    </PagedTable>
  </PageSection>
</template>

<style scoped>
.paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link) {
  max-width: 100%;
}

.paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link > span) {
  display: block;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
