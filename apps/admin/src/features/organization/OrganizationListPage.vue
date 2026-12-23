<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import { formatDateTime } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { usePagedList } from '@/core/ui/use-paged-list'

import {
  createOrganizationApi,

  QUALIFICATION_STATUS_OPTIONS,
  qualificationStatus,
  type OpsOrganization,
  type OpsOrganizationDetail,
  type OrganizationFilters,
} from './organization-api'
import BusinessTags from './BusinessTags.vue'
import { BUSINESS_TYPES } from '@/core/auth/business'
import OrganizationCreateDialog from './OrganizationCreateDialog.vue'

const route = useRoute()
const router = useRouter()
const api = createOrganizationApi(http)
const list = usePagedList<OpsOrganization, OrganizationFilters>((filters, page, size) => api.list(filters, page, size),
  { keyword: '', type: '', qualificationStatus: '' })
const queue = computed(() => route.name === 'organization-applications')
const creating = ref(false)

function pendingIdentity(org: OpsOrganization) {
  return !!org.qualificationReviewedAt && org.status === 'ACTIVE'
    && !!org.businessIdentities?.some(item => item.status === 'PENDING')
}
function resetQueue() {
  Object.assign(list.filters, { keyword: '', type: 'REVIEW_PENDING', qualificationStatus: '' })
  void list.search()
}

function open(organizationId: string, business = false): void {
  void router.push({ name: 'organization-detail', params: { organizationId }, query: business ? { tab: 'business' } : {} })
}

function created(detail: OpsOrganizationDetail): void {
  creating.value = false
  open(detail.organization.organizationId)
}

function searchExisting(keyword: string): void {
  creating.value = false
  Object.assign(list.filters, { keyword, type: '', qualificationStatus: '' })
  void list.search()
}

watch(() => route.fullPath, () => {
  if (route.name !== 'organizations' && !queue.value) return
  const query = route.query
  list.filters.keyword = ''
  list.filters.type = queue.value ? 'REVIEW_PENDING' : ''
  list.filters.qualificationStatus = QUALIFICATION_STATUS_OPTIONS
    .find((option) => option.value === query.qualificationStatus)?.value ?? ''
  void list.search()
}, { immediate: true })
</script>

<template>
  <PageSection
    :title="queue ? '入驻及身份审核' : '机构管理'"
    :description="queue ? '先审核企业资质，再逐项审核经营身份。店铺与服务商主页资料另行审核。' : '同一家企业可同时开通商家和服务商等经营身份，企业采购另行授权。'"
  >
    <template v-if="!queue" #actions>
      <el-button type="primary" @click="creating = true">新建机构</el-button>
    </template>

    <el-form inline @submit.prevent="list.search()">
      <el-form-item label="机构">
        <el-input v-model="list.filters.keyword" clearable maxlength="60" placeholder="名称、机构编码或信用代码"
                  @clear="list.search()" />
      </el-form-item>
      <el-form-item v-if="!queue" label="业务身份">
        <el-select v-model="list.filters.type" clearable placeholder="全部业务" style="width: 220px" @change="list.search()">
          <el-option v-for="item in BUSINESS_TYPES" :key="item.kind" :label="item.label + '（已开通）'" :value="item.kind" />
          <el-option label="经营身份待审核" value="IDENTITY_PENDING" />
          <el-option label="全部经营机构" value="PROVIDER" />
          <el-option label="企业客户（未申请经营）" value="CUSTOMER" />
          <el-option label="已开通采购（含经营机构）" value="PROCUREMENT" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="!queue" label="企业资质">
        <el-select v-model="list.filters.qualificationStatus" clearable placeholder="全部" style="width: 130px"
                   @change="list.search()">
          <el-option v-for="option in QUALIFICATION_STATUS_OPTIONS" :key="option.value" :label="option.label"
                     :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item v-else label="待审事项">
        <el-radio-group v-model="list.filters.type" @change="list.search()">
          <el-radio-button value="REVIEW_PENDING">全部待审</el-radio-button>
          <el-radio-button value="IDENTITY_PENDING">经营身份</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" native-type="submit">查询</el-button>
        <el-button @click="queue ? resetQueue() : list.reset()">重置</el-button>
      </el-form-item>
    </el-form>

    <PagedTable
      :items="list.items.value"
      :total="list.total.value"
      :page="list.page.value"
      :size="list.size.value"
      :loading="list.loading.value"
      :error="list.error.value"
      row-key="organizationId"
      empty-text="没有符合条件的机构"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <el-table-column label="机构" min-width="220">
        <template #default="{ row }">
          <el-button link type="primary" @click="open((row as OpsOrganization).organizationId)">
            {{ (row as OpsOrganization).name }}
          </el-button>
          <div class="code">{{ (row as OpsOrganization).organizationCode }}</div>
        </template>
      </el-table-column>
      <el-table-column label="业务身份" min-width="230">
        <template #default="{ row }"><BusinessTags :org="row as OpsOrganization" /></template>
      </el-table-column>
      <el-table-column label="城市" width="110">
        <template #default="{ row }">{{ (row as OpsOrganization).cityName ?? '—' }}</template>
      </el-table-column>
      <el-table-column label="企业资质" width="110">
        <template #default="{ row }">
          <el-tag :type="qualificationStatus((row as OpsOrganization).qualificationStatus).tag">
            {{ qualificationStatus((row as OpsOrganization).qualificationStatus).label }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="资质通过时间" width="160">
        <template #default="{ row }">{{ formatDateTime((row as OpsOrganization).qualificationReviewedAt) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="80">
        <template #default="{ row }">{{ (row as OpsOrganization).status === 'ACTIVE' ? '在用' : '停用' }}</template>
      </el-table-column>
      <el-table-column label="新建时间" width="160">
        <template #default="{ row }">{{ formatDateTime((row as OpsOrganization).createdAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="110">
        <template #default="{ row }">
          <el-button link :type="row.qualificationStatus === 'SUBMITTED' || pendingIdentity(row as OpsOrganization) ? 'primary' : undefined" @click="open(row.organizationId, pendingIdentity(row as OpsOrganization))">
            {{ row.qualificationStatus === 'SUBMITTED' ? '审核资料' : pendingIdentity(row as OpsOrganization) ? '审核身份' : '机构详情' }}
          </el-button>
        </template>
      </el-table-column>
    </PagedTable>
  </PageSection>

  <OrganizationCreateDialog :api="api" :open="creating" @close="creating = false" @created="created"
                            @existing="open" @search="searchExisting" />
</template>

<style scoped>
.paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link) {
  min-width: 0;
  max-width: 100%;
}

.paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link > span) {
  display: block;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.code {
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
