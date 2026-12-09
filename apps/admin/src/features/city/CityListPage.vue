<script setup lang="ts">
import { onMounted, ref } from 'vue'

import { http } from '@/core/http'
import { formatDateTime } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { usePagedList } from '@/core/ui/use-paged-list'

import {
  CITY_STATUS_OPTIONS,
  cityStatusLabel,
  cityStatusTag,
  createCityApi,
  type CityFilters,
  type OpsCity,
} from './city-api'
import CityStatusDialog from './CityStatusDialog.vue'

const api = createCityApi(http)
const list = usePagedList<OpsCity, CityFilters>((filters, page, size) => api.list(filters, page, size),
  { keyword: '', serviceStatus: '' })

const editing = ref<OpsCity | null>(null)

function changed(): void {
  editing.value = null
  void list.load()
}

onMounted(() => {
  void list.load()
})
</script>

<template>
  <PageSection
    title="开通城市"
    description="管理各城市在客户端的业务开通状态（已开通、筹备中、未开通）。"
  >
    <template #actions><el-button @click="$router.push('/cities/map-places')">地图地点</el-button></template>
    <el-form class="filters" inline @submit.prevent="list.search()">
      <el-form-item label="城市">
        <el-input
          v-model="list.filters.keyword"
          clearable
          maxlength="20"
          placeholder="名称、拼音或 6 位编码"
          @clear="list.search()"
        />
      </el-form-item>
      <el-form-item label="开通状态">
        <el-select v-model="list.filters.serviceStatus" clearable placeholder="全部" style="width: 140px"
                   @change="list.search()">
          <el-option v-for="option in CITY_STATUS_OPTIONS" :key="option.value" :label="option.label"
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
      row-key="cityCode"
      empty-text="没有符合条件的城市"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <el-table-column prop="cityName" label="城市" min-width="120" />
      <el-table-column prop="provinceName" label="省份" min-width="140" />
      <el-table-column prop="cityCode" label="编码" width="100" />
      <el-table-column label="开通状态" width="110">
        <template #default="{ row }">
          <el-tag :type="cityStatusTag((row as OpsCity).serviceStatus)" effect="light">
            {{ cityStatusLabel((row as OpsCity).serviceStatus) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="最后改动" width="160">
        <template #default="{ row }">{{ formatDateTime((row as OpsCity).serviceStatusChangedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="100" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="editing = row as OpsCity">改状态</el-button>
        </template>
      </el-table-column>
    </PagedTable>
  </PageSection>

  <CityStatusDialog :api="api" :city="editing" @close="editing = null" @changed="changed" />
</template>

<style scoped>
.filters {
  margin-bottom: 4px;
}
</style>
