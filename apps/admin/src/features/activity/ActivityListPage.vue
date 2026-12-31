<script setup lang="ts">
import { newRequestUuid as requestId } from '@/core/http/request-id'
import PromotionQr from '@/core/promotion/PromotionQr.vue'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { http } from '@/core/http'
import { formatYuan } from '@/core/ops/ops-common'
import { formatDateTime } from '@/core/ui/format'
import DeleteDraftButton from '@/core/ops/DeleteDraftButton.vue'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { usePagedList } from '@/core/ui/use-paged-list'
import CityPicker from '@/features/content/components/CityPicker.vue'

import {
  ACTIVITY_STATUS_OPTIONS,
  ACTIVITY_TYPE_OPTIONS,
  createActivityApi,
  labelOf,
  OPS_ACTIVITY_BASE,
  PRICE_MODE_OPTIONS,
  PROVIDER_ACTIVITY_BASE,
  statusTag,
  type ActivityFilters,
  type OpsActivitySummary,
} from './activity-api'

const props = defineProps<{
  merchant?: boolean
}>()

import { confirmAction,showError } from '@/core/ui/feedback'
import type { Cup } from '../../../../shared/contest'
const copying=ref('')
type Summary=Record<string,{records:number;pending:number;ended:boolean;issuer?:string}>
const overview=ref<Summary>({})
async function copyActivity(id:string){
  if(copying.value)return
  if(!await confirmAction({title:'复制赛事',message:'复制基本信息、报名规则、奖项和证书模板，生成新草稿。请核对名称、海报和规则附件，另加新场次。报名、成绩、领证记录和赛事回顾不会复制。',confirmText:'复制为草稿'}))return
  copying.value=id
  try{
    const {version,activityVersion}=await http.get<Cup>('/api/v1/ops/contests/settings',{activityId:id})
    const next=await http.post<{activityId:string}>('/api/v1/ops/contests/copy',{activityId:id,version,activityVersion,requestId:requestId()})
    open(next.activityId)
  }catch(e){showError(e)}finally{copying.value=''}
}
const router = useRouter()
const api = createActivityApi(http, props.merchant ? PROVIDER_ACTIVITY_BASE : OPS_ACTIVITY_BASE)
const list = usePagedList<OpsActivitySummary, ActivityFilters>(async (filters, page, size) => {
    if(!props.merchant) overview.value=await http.get<Summary>('/api/v1/ops/contests/summary')
    return api.list(filters,page,size)
  },
  { keyword: '', cityCode: '', type: '', status: '' })

function open(activityId: string): void {
  void router.push({ name: props.merchant ? 'workbench-activity-detail' : 'activity-detail', params: { activityId } })
}

function price(row: OpsActivitySummary): string {
  return row.priceMode === 'PER_PERSON' ? `${formatYuan(row.priceAmountMinor)}/人` : labelOf(PRICE_MODE_OPTIONS, row.priceMode)
}

onMounted(() => {
  void list.load()
})
</script>

<template>
  <PageSection
    title="赛事研学"
     :description="merchant?'设置活动城市及报名场次，上线后客户可查看。':'首页 → 赛事研学 → 活动报名。选择「赛务管理」审核报名、签到、录入成绩和发证。'"
  >
    <template #actions>
      <el-button v-if="merchant" @click="router.push({ name: 'workbench-activity-enrollments' })">报名与核销</el-button>
      <el-button type="primary" @click="router.push({ name: merchant ? 'workbench-activity-new' : 'activity-new' })">新建活动</el-button>
    </template>

    <el-form inline @submit.prevent="list.search()">
      <el-form-item label="活动">
        <el-input v-model="list.filters.keyword" clearable maxlength="20" placeholder="名称或地点"
                  @clear="list.search()" />
      </el-form-item>
      <el-form-item label="城市">
        <CityPicker
          v-model="list.filters.cityCode"
          placeholder="全部城市"
          width="180px"
          @update:model-value="list.search()"
        />
      </el-form-item>
      <el-form-item label="类型">
        <el-select v-model="list.filters.type" clearable placeholder="全部" style="width: 110px" @change="list.search()">
          <el-option v-for="option in ACTIVITY_TYPE_OPTIONS" :key="option.value" :label="option.label"
                     :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="list.filters.status" clearable placeholder="全部" style="width: 110px" @change="list.search()">
          <el-option v-for="option in ACTIVITY_STATUS_OPTIONS" :key="option.value" :label="option.label"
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
      row-key="activityId"
      :origin-resource="merchant ? undefined : 'ACTIVITY'"
      empty-text="没有符合条件的活动"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <el-table-column label="活动" min-width="208">
        <template #default="{ row }">
          <el-button link type="primary" :title="row.title" @click="open((row as OpsActivitySummary).activityId)">
            {{ (row as OpsActivitySummary).title }}
          </el-button>
          <div v-if="!merchant" class="sub">{{ (row as OpsActivitySummary).organizer.name ?? '机构已停用' }}</div>
        </template>
      </el-table-column>
      <el-table-column label="类型 / 城市" width="100">
        <template #default="{ row }">
          {{ labelOf(ACTIVITY_TYPE_OPTIONS, row.type) }}
          <div class="sub">{{ row.cityName ?? row.cityCode }}</div>
        </template>
      </el-table-column>
      <el-table-column label="收费" width="92">
        <template #default="{ row }">{{ price(row as OpsActivitySummary) }}</template>
      </el-table-column>
      <el-table-column label="场次 / 已报名" width="151">
        <template #default="{ row }">
          {{ row.sessionCount }} 场 / {{ row.enrolledCount }} 人
          <div v-if="overview[row.activityId]?.ended" class="sub">已结束</div>
          <div v-else-if="row.nextStartsAt" class="sub" :title="'最近一场 '+formatDateTime(row.nextStartsAt)">
            下场 {{ formatDateTime(row.nextStartsAt).slice(5) }}
          </div>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="82">
        <template #default="{ row }">
          <el-tag :type="statusTag((row as OpsActivitySummary).status)">
            {{ labelOf(ACTIVITY_STATUS_OPTIONS, (row as OpsActivitySummary).status) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column v-if="merchant" label="最后修改" width="150">
        <template #default="{ row }">{{ formatDateTime((row as OpsActivitySummary).updatedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" :width="merchant?207:288" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="open(row.activityId)">编辑</el-button>
          <template v-if="!merchant&&row.type==='CONTEST'">
            <el-button type="primary" link @click="router.push({name:'activity-detail',params:{activityId:row.activityId},query:{panel:'desk'}})">赛务管理{{overview[row.activityId]?.pending?' ('+overview[row.activityId]?.pending+')':''}}</el-button>
            <el-button link :loading="copying===row.activityId" @click="copyActivity(row.activityId)">复制赛事</el-button>
          </template>
          <PromotionQr v-if="row.status === 'PUBLISHED'" link
                       :target="{ kind: 'ACTIVITY', id: row.activityId, name: row.title, cityCode: row.cityCode, cityName: row.cityName }" />
          <DeleteDraftButton v-if="row.deletable&&!overview[row.activityId]?.records" :name="row.title" :draft="row.status === 'DRAFT'"
                             :remove="() => api.remove(row.activityId, row.version)" @refresh="list.load()" />
          <el-tooltip v-if="row.status==='OFFLINE' && !row.deletable" content="请先处理未结束的报名、候补或相关资讯，再尝试删除。" placement="top">
            <span tabindex="0" style="margin-left:8px;color:var(--admin-text-secondary);font-size:13px;cursor:help">暂不可删</span>
          </el-tooltip>
        </template>
      </el-table-column>
    </PagedTable>
  </PageSection>
</template>

<style scoped>
.paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link) {
  min-width: 0;
  max-width: 100%;
  height: auto;
}

.paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link > span) {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  min-width: 0;
  text-align: left;
  white-space: normal;
  line-height: 1.45;
  overflow-wrap: anywhere;
  overflow: hidden;
  text-overflow: ellipsis;
}

.paged-table :deep(.el-table__body td.is-fixed-right .cell) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
}
.paged-table :deep(.el-table__body td.is-fixed-right .cell .el-button) {
  margin-left: 0;
}
.sub {
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
