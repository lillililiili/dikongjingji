<script setup lang="ts">
import { onMounted, reactive, ref, shallowRef } from 'vue'

import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import PageSection from '@/core/ui/PageSection.vue'
import PagedTable from '@/core/ui/PagedTable.vue'

import {
  applyEndDateChange,
  applyStartDateChange,
  formatBeijingDate,
  formatDateTimeSeconds,
  formatDurationSeconds,
  formatPickerCellDate,
  presetDateRange,
  type DatePreset,
} from './duration-format'
import {
  CUSTOMER_STATUS_LABELS,
  PLATFORM_ROLE_LABELS,
  PLATFORM_STAFF_STATUS_LABELS,
  TEAM_MEMBER_KIND_LABELS,
  TEAM_MEMBER_STATUS_LABELS,
  createOpsOnlineDurationApi,
  type DurationSort,
  type OpsCustomerAccountFilterStatus,
  type OpsEnterpriseDuration,
  type OpsEnterpriseMemberDuration,
  type OpsEnterpriseMemberFilterStatus,
  type OpsOnlineDurationApi,
  type OpsOrgFilterStatus,
  type OpsOrganizationDuration,
  type OpsPersonalCustomerDuration,
  type OpsPlatformStaffDuration,
  type OpsPlatformStaffRoleFilter,
  type OpsPlatformStaffStatusFilter,
  type TeamMemberDuration,
  type TeamMemberKindFilter,
  type TeamMemberStatusFilter,
} from './online-duration-api'
import SubjectDurationDrawer, { type SubjectDrawerTarget } from './SubjectDurationDrawer.vue'

const props = defineProps<{
  api?: OpsOnlineDurationApi
}>()

const api = props.api ?? createOpsOnlineDurationApi(http)

type BoardTab = 'personal' | 'enterprise' | 'organization' | 'platform'
const activeTab = ref<BoardTab>('personal')
const preset = ref<DatePreset>('DAYS_7')
const dateRange = ref<[string, string]>(presetDateRange('DAYS_7'))

const personalFilter = reactive({
  q: '',
  status: 'ALL' as OpsCustomerAccountFilterStatus,
  sort: 'PERIOD_DESC' as DurationSort,
  page: 1,
  size: 20,
})
const personalItems = shallowRef<OpsPersonalCustomerDuration[]>([])
const personalTotal = ref(0)
const personalLoading = ref(false)
const personalError = ref('')

const enterpriseFilter = reactive({
  q: '',
  status: 'ALL' as OpsOrgFilterStatus,
  sort: 'PERIOD_DESC' as DurationSort,
  page: 1,
  size: 20,
})
const enterpriseItems = shallowRef<OpsEnterpriseDuration[]>([])
const enterpriseTotal = ref(0)
const enterpriseLoading = ref(false)
const enterpriseError = ref('')

const orgFilter = reactive({
  q: '',
  status: 'ALL' as OpsOrgFilterStatus,
  sort: 'PERIOD_DESC' as DurationSort,
  page: 1,
  size: 20,
})
const orgItems = shallowRef<OpsOrganizationDuration[]>([])
const orgTotal = ref(0)
const orgLoading = ref(false)
const orgError = ref('')

const platformFilter = reactive({
  q: '',
  role: 'ALL' as OpsPlatformStaffRoleFilter,
  status: 'ALL' as OpsPlatformStaffStatusFilter,
  sort: 'PERIOD_DESC' as DurationSort,
  page: 1,
  size: 20,
})
const platformItems = shallowRef<OpsPlatformStaffDuration[]>([])
const platformTotal = ref(0)
const platformLoading = ref(false)
const platformError = ref('')

// 二级下钻抽屉：企业采购成员列表
const selectedEnterprise = shallowRef<OpsEnterpriseDuration | null>(null)
const entMemberFilter = reactive({
  q: '',
  memberStatus: 'ALL' as OpsEnterpriseMemberFilterStatus,
  sort: 'PERIOD_DESC' as DurationSort,
  page: 1,
  size: 20,
})
const entMemberItems = shallowRef<OpsEnterpriseMemberDuration[]>([])
const entMemberTotal = ref(0)
const entMemberLoading = ref(false)
const entMemberError = ref('')

// 二级下钻抽屉：入驻机构团队（员工 + 飞手）列表
const selectedOrg = shallowRef<OpsOrganizationDuration | null>(null)
const orgMemberFilter = reactive({
  q: '',
  memberKind: 'ALL' as TeamMemberKindFilter,
  memberStatus: 'ALL' as TeamMemberStatusFilter,
  sort: 'PERIOD_DESC' as DurationSort,
  page: 1,
  size: 20,
})
const orgMemberItems = shallowRef<TeamMemberDuration[]>([])
const orgMemberTotal = ref(0)
const orgMemberLoading = ref(false)
const orgMemberError = ref('')

// 三级下钻抽屉：单人按日汇总 + 每次上下线流水
const subjectTarget = shallowRef<SubjectDrawerTarget | null>(null)

const SORT_OPTIONS: ReadonlyArray<{ value: DurationSort; label: string }> = [
  { value: 'PERIOD_DESC', label: '所选时段时长：高 → 低' },
  { value: 'PERIOD_ASC', label: '所选时段时长：低 → 高' },
  { value: 'TOTAL_DESC', label: '累计总时长：高 → 低' },
  { value: 'TOTAL_ASC', label: '累计总时长：低 → 高' },
  { value: 'LAST_ACTIVE_DESC', label: '最近活跃时间：近 → 远' },
]

const ENTERPRISE_MEMBER_STATUS_LABELS: Record<string, string> = {
  ACTIVE: '在职',
  LEFT: '已退出',
  REMOVED: '已移除',
}

function selectPreset(next: Exclude<DatePreset, 'CUSTOM'>): void {
  preset.value = next
  dateRange.value = presetDateRange(next)
  searchCurrentTab()
}

function disableStartDate(cell: Date): boolean {
  return formatPickerCellDate(cell) > formatBeijingDate()
}

function disableEndDate(cell: Date): boolean {
  const day = formatPickerCellDate(cell)
  return day < dateRange.value[0] || day > formatBeijingDate()
}

function onStartDateChange(nextStart: string | null): void {
  const updated = applyStartDateChange(dateRange.value, nextStart)
  if (!updated) return
  preset.value = 'CUSTOM'
  dateRange.value = updated
  searchCurrentTab()
}

function onEndDateChange(nextEnd: string | null): void {
  const updated = applyEndDateChange(dateRange.value, nextEnd)
  if (!updated) return
  preset.value = 'CUSTOM'
  dateRange.value = updated
  searchCurrentTab()
}

async function loadPersonal(): Promise<void> {
  personalLoading.value = true
  personalError.value = ''
  try {
    const res = await api.personalCustomers({
      from: dateRange.value[0],
      to: dateRange.value[1],
      q: personalFilter.q,
      status: personalFilter.status,
      sort: personalFilter.sort,
      page: personalFilter.page,
      size: personalFilter.size,
    })
    personalItems.value = res.items
    personalTotal.value = res.total
  } catch (err) {
    personalError.value = errorMessage(err)
  } finally {
    personalLoading.value = false
  }
}

async function loadEnterprises(): Promise<void> {
  enterpriseLoading.value = true
  enterpriseError.value = ''
  try {
    const res = await api.enterprises({
      from: dateRange.value[0],
      to: dateRange.value[1],
      q: enterpriseFilter.q,
      status: enterpriseFilter.status,
      sort: enterpriseFilter.sort,
      page: enterpriseFilter.page,
      size: enterpriseFilter.size,
    })
    enterpriseItems.value = res.items
    enterpriseTotal.value = res.total
  } catch (err) {
    enterpriseError.value = errorMessage(err)
  } finally {
    enterpriseLoading.value = false
  }
}

async function loadOrganizations(): Promise<void> {
  orgLoading.value = true
  orgError.value = ''
  try {
    const res = await api.organizations({
      from: dateRange.value[0],
      to: dateRange.value[1],
      q: orgFilter.q,
      status: orgFilter.status,
      sort: orgFilter.sort,
      page: orgFilter.page,
      size: orgFilter.size,
    })
    orgItems.value = res.items
    orgTotal.value = res.total
  } catch (err) {
    orgError.value = errorMessage(err)
  } finally {
    orgLoading.value = false
  }
}

async function loadPlatformStaff(): Promise<void> {
  platformLoading.value = true
  platformError.value = ''
  try {
    const res = await api.platformStaff({
      from: dateRange.value[0],
      to: dateRange.value[1],
      q: platformFilter.q,
      role: platformFilter.role,
      status: platformFilter.status,
      sort: platformFilter.sort,
      page: platformFilter.page,
      size: platformFilter.size,
    })
    platformItems.value = res.items
    platformTotal.value = res.total
  } catch (err) {
    platformError.value = errorMessage(err)
  } finally {
    platformLoading.value = false
  }
}

function searchCurrentTab(): void {
  if (activeTab.value === 'personal') {
    personalFilter.page = 1
    void loadPersonal()
  } else if (activeTab.value === 'enterprise') {
    enterpriseFilter.page = 1
    void loadEnterprises()
  } else if (activeTab.value === 'organization') {
    orgFilter.page = 1
    void loadOrganizations()
  } else {
    platformFilter.page = 1
    void loadPlatformStaff()
  }
}

function onTabChange(): void {
  if (activeTab.value === 'personal') void loadPersonal()
  else if (activeTab.value === 'enterprise') void loadEnterprises()
  else if (activeTab.value === 'organization') void loadOrganizations()
  else void loadPlatformStaff()
}

function displayCustomerName(name: string, status: string, shortId: string): string {
  return status === 'CLOSED' ? `${name} (#${shortId})` : name
}

function openPersonalSubject(row: OpsPersonalCustomerDuration): void {
  subjectTarget.value = {
    userId: row.userId,
    title: displayCustomerName(row.displayName, row.status, row.shortId),
    subtitle: '身份：个人客户',
    identityKind: 'CUSTOMER_PERSONAL',
    scopeOrganizationId: null,
    from: dateRange.value[0],
    to: dateRange.value[1],
  }
}

function openPlatformStaffSubject(row: OpsPlatformStaffDuration): void {
  const roleNames = row.platformRoles.map((r) => PLATFORM_ROLE_LABELS[r].label).join('、') || '平台内部人员'
  subjectTarget.value = {
    userId: row.userId,
    title: row.displayName,
    subtitle: `身份：${roleNames}`,
    identityKind: 'PLATFORM_STAFF',
    scopeOrganizationId: null,
    from: dateRange.value[0],
    to: dateRange.value[1],
  }
}

function openEnterpriseMembers(row: OpsEnterpriseDuration): void {
  selectedEnterprise.value = row
  entMemberFilter.q = ''
  entMemberFilter.memberStatus = 'ALL'
  entMemberFilter.sort = 'PERIOD_DESC'
  entMemberFilter.page = 1
  void loadEnterpriseMembers()
}

async function loadEnterpriseMembers(): Promise<void> {
  if (!selectedEnterprise.value) return
  entMemberLoading.value = true
  entMemberError.value = ''
  try {
    const res = await api.enterpriseMembers(selectedEnterprise.value.enterpriseId, {
      from: dateRange.value[0],
      to: dateRange.value[1],
      q: entMemberFilter.q,
      memberStatus: entMemberFilter.memberStatus,
      sort: entMemberFilter.sort,
      page: entMemberFilter.page,
      size: entMemberFilter.size,
    })
    entMemberItems.value = res.items
    entMemberTotal.value = res.total
  } catch (err) {
    entMemberError.value = errorMessage(err)
  } finally {
    entMemberLoading.value = false
  }
}

function openEnterpriseMemberSubject(row: OpsEnterpriseMemberDuration): void {
  if (!selectedEnterprise.value) return
  subjectTarget.value = {
    userId: row.userId,
    title: displayCustomerName(row.displayName, row.accountStatus, row.shortId),
    subtitle: `企业采购身份：${selectedEnterprise.value.enterpriseName}`,
    identityKind: 'CUSTOMER_ENTERPRISE',
    scopeOrganizationId: selectedEnterprise.value.enterpriseId,
    from: dateRange.value[0],
    to: dateRange.value[1],
  }
}

function openOrganizationMembers(row: OpsOrganizationDuration): void {
  selectedOrg.value = row
  orgMemberFilter.q = ''
  orgMemberFilter.memberKind = 'ALL'
  orgMemberFilter.memberStatus = 'ALL'
  orgMemberFilter.sort = 'PERIOD_DESC'
  orgMemberFilter.page = 1
  void loadOrganizationMembers()
}

async function loadOrganizationMembers(): Promise<void> {
  if (!selectedOrg.value) return
  orgMemberLoading.value = true
  orgMemberError.value = ''
  try {
    const res = await api.organizationMembers(selectedOrg.value.organizationId, {
      from: dateRange.value[0],
      to: dateRange.value[1],
      q: orgMemberFilter.q,
      memberKind: orgMemberFilter.memberKind,
      memberStatus: orgMemberFilter.memberStatus,
      sort: orgMemberFilter.sort,
      page: orgMemberFilter.page,
      size: orgMemberFilter.size,
    })
    orgMemberItems.value = res.items
    orgMemberTotal.value = res.total
  } catch (err) {
    orgMemberError.value = errorMessage(err)
  } finally {
    orgMemberLoading.value = false
  }
}

function openOrganizationMemberSubject(row: TeamMemberDuration): void {
  if (!selectedOrg.value) return
  subjectTarget.value = {
    userId: row.userId,
    title: row.displayName,
    subtitle: `${selectedOrg.value.organizationName} · ${TEAM_MEMBER_KIND_LABELS[row.memberKind].label}`,
    identityKind: row.identityKind,
    scopeOrganizationId: selectedOrg.value.organizationId,
    from: dateRange.value[0],
    to: dateRange.value[1],
  }
}

onMounted(() => {
  void loadPersonal()
})
</script>

<template>
  <PageSection
    title="在线时长看板"
    description="按秒统计前台活跃时长（连续无操作满 5 分钟离线且计入该 5 分钟缓冲，前台播放视频与录播课持续保活）。同身份多设备同时在线按自然时间去重，不同身份分别统计；上下线流水永久保留。"
  >
    <div class="date-bar" data-testid="ops-duration-date-bar">
      <el-button-group>
        <el-button
          :type="preset === 'TODAY' ? 'primary' : 'default'"
          data-testid="preset-today"
          @click="selectPreset('TODAY')"
        >
          今日
        </el-button>
        <el-button
          :type="preset === 'DAYS_7' ? 'primary' : 'default'"
          data-testid="preset-7d"
          @click="selectPreset('DAYS_7')"
        >
          近 7 天
        </el-button>
        <el-button
          :type="preset === 'DAYS_30' ? 'primary' : 'default'"
          data-testid="preset-30d"
          @click="selectPreset('DAYS_30')"
        >
          近 30 天
        </el-button>
      </el-button-group>

      <div class="date-range-split">
        <el-date-picker
          :model-value="dateRange[0]"
          type="date"
          value-format="YYYY-MM-DD"
          placeholder="开始日期"
          :clearable="false"
          :disabled-date="disableStartDate"
          class="date-picker-single"
          data-testid="duration-date-start"
          @update:model-value="(val: string | null) => onStartDateChange(val)"
        />
        <span class="date-range-sep">至</span>
        <el-date-picker
          :model-value="dateRange[1]"
          type="date"
          value-format="YYYY-MM-DD"
          placeholder="结束日期"
          :clearable="false"
          :disabled-date="disableEndDate"
          class="date-picker-single"
          data-testid="duration-date-end"
          @update:model-value="(val: string | null) => onEndDateChange(val)"
        />
      </div>
    </div>

    <el-tabs v-model="activeTab" data-testid="ops-duration-tabs" @tab-change="onTabChange">
      <!-- 页签 1：个人客户 -->
      <el-tab-pane label="个人客户" name="personal">
        <div class="toolbar">
          <el-input
            v-model="personalFilter.q"
            clearable
            maxlength="60"
            placeholder="手机号 / 账号 ID / 用户名 / 显示名 / 短尾号"
            style="width: 290px"
            data-testid="ops-personal-q"
            @keyup.enter="searchCurrentTab"
            @clear="searchCurrentTab"
          />
          <el-select v-model="personalFilter.status" style="width: 145px" @change="searchCurrentTab">
            <el-option label="全部状态" value="ALL" />
            <el-option label="正常" value="ACTIVE" />
            <el-option label="注销冷静期" value="CLOSING" />
            <el-option label="已注销" value="CLOSED" />
            <el-option label="锁定 / 停用" value="ABNORMAL" />
          </el-select>
          <el-select v-model="personalFilter.sort" style="width: 210px" data-testid="ops-personal-sort" @change="searchCurrentTab">
            <el-option v-for="opt in SORT_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <el-button type="primary" data-testid="ops-personal-search" @click="searchCurrentTab">查询</el-button>
        </div>

        <PagedTable
          :items="personalItems"
          :total="personalTotal"
          :page="personalFilter.page"
          :size="personalFilter.size"
          :loading="personalLoading"
          :error="personalError"
          row-key="userId"
          empty-text="没有匹配的个人客户"
          @change-page="(p: number) => { personalFilter.page = p; loadPersonal() }"
          @change-size="(s: number) => { personalFilter.size = s; personalFilter.page = 1; loadPersonal() }"
          @retry="loadPersonal()"
        >
          <el-table-column label="客户显示名" min-width="180">
            <template #default="{ row }">
              <span class="name-cell">
                <span>{{ displayCustomerName((row as OpsPersonalCustomerDuration).displayName, (row as OpsPersonalCustomerDuration).status, (row as OpsPersonalCustomerDuration).shortId) }}</span>
                <el-tag v-if="(row as OpsPersonalCustomerDuration).online" type="success" size="small" effect="dark">在线中</el-tag>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="手机号" width="130">
            <template #default="{ row }">{{ (row as OpsPersonalCustomerDuration).maskedPhone ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="登录名" min-width="140" prop="loginName" />
          <el-table-column label="账号状态" width="115">
            <template #default="{ row }">
              <el-tag :type="CUSTOMER_STATUS_LABELS[(row as OpsPersonalCustomerDuration).status].type" size="small">
                {{ CUSTOMER_STATUS_LABELS[(row as OpsPersonalCustomerDuration).status].label }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="所选时段在线时长" min-width="155">
            <template #default="{ row }">
              <strong class="num">{{ formatDurationSeconds((row as OpsPersonalCustomerDuration).periodSeconds) }}</strong>
            </template>
          </el-table-column>
          <el-table-column label="累计总时长" min-width="150">
            <template #default="{ row }">
              <span class="num">{{ formatDurationSeconds((row as OpsPersonalCustomerDuration).totalSeconds) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="最近活跃时刻" width="175">
            <template #default="{ row }">
              <span class="num">{{ formatDateTimeSeconds((row as OpsPersonalCustomerDuration).lastActiveAt) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="135" fixed="right">
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                data-testid="ops-personal-drill"
                @click="openPersonalSubject(row as OpsPersonalCustomerDuration)"
              >
                按日与流水
              </el-button>
            </template>
          </el-table-column>
        </PagedTable>
      </el-tab-pane>

      <!-- 页签 2：企业采购客户 -->
      <el-tab-pane label="企业采购客户" name="enterprise">
        <div class="toolbar">
          <el-input
            v-model="enterpriseFilter.q"
            clearable
            maxlength="60"
            placeholder="企业名称 / 机构编码 / 统一社会信用代码"
            style="width: 290px"
            data-testid="ops-enterprise-q"
            @keyup.enter="searchCurrentTab"
            @clear="searchCurrentTab"
          />
          <el-select v-model="enterpriseFilter.status" style="width: 140px" @change="searchCurrentTab">
            <el-option label="全部状态" value="ALL" />
            <el-option label="正常" value="ACTIVE" />
            <el-option label="已停用 / 解散" value="DISABLED" />
          </el-select>
          <el-select v-model="enterpriseFilter.sort" style="width: 210px" @change="searchCurrentTab">
            <el-option v-for="opt in SORT_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <el-button type="primary" @click="searchCurrentTab">查询</el-button>
        </div>

        <PagedTable
          :items="enterpriseItems"
          :total="enterpriseTotal"
          :page="enterpriseFilter.page"
          :size="enterpriseFilter.size"
          :loading="enterpriseLoading"
          :error="enterpriseError"
          row-key="enterpriseId"
          empty-text="暂无企业采购客户记录"
          @change-page="(p: number) => { enterpriseFilter.page = p; loadEnterprises() }"
          @change-size="(s: number) => { enterpriseFilter.size = s; enterpriseFilter.page = 1; loadEnterprises() }"
          @retry="loadEnterprises()"
        >
          <el-table-column label="企业名称" min-width="200" prop="enterpriseName" />
          <el-table-column label="统一社会信用代码" width="185">
            <template #default="{ row }">{{ (row as OpsEnterpriseDuration).maskedCreditCode ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="城市" width="110">
            <template #default="{ row }">{{ (row as OpsEnterpriseDuration).cityName ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="(row as OpsEnterpriseDuration).status === 'ACTIVE' ? 'success' : 'info'" size="small">
                {{ (row as OpsEnterpriseDuration).status === 'ACTIVE' ? '正常' : '已停用' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="在职成员" width="100">
            <template #default="{ row }">{{ (row as OpsEnterpriseDuration).activeMemberCount }} 人</template>
          </el-table-column>
          <el-table-column label="所选时段企业总时长" min-width="165">
            <template #default="{ row }">
              <strong class="num">{{ formatDurationSeconds((row as OpsEnterpriseDuration).periodSeconds) }}</strong>
            </template>
          </el-table-column>
          <el-table-column label="企业累计总时长" min-width="155">
            <template #default="{ row }">
              <span class="num">{{ formatDurationSeconds((row as OpsEnterpriseDuration).totalSeconds) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="最近活跃时刻" width="175">
            <template #default="{ row }">
              <span class="num">{{ formatDateTimeSeconds((row as OpsEnterpriseDuration).lastActiveAt) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="130" fixed="right">
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                data-testid="ops-enterprise-drill"
                @click="openEnterpriseMembers(row as OpsEnterpriseDuration)"
              >
                各成员明细
              </el-button>
            </template>
          </el-table-column>
        </PagedTable>
      </el-tab-pane>

      <!-- 页签 3：入驻机构（员工与飞手） -->
      <el-tab-pane label="入驻机构（员工与飞手）" name="organization">
        <div class="toolbar">
          <el-input
            v-model="orgFilter.q"
            clearable
            maxlength="60"
            placeholder="机构名称 / 机构编码 / 统一社会信用代码"
            style="width: 290px"
            data-testid="ops-org-q"
            @keyup.enter="searchCurrentTab"
            @clear="searchCurrentTab"
          />
          <el-select v-model="orgFilter.status" style="width: 140px" @change="searchCurrentTab">
            <el-option label="全部状态" value="ALL" />
            <el-option label="在用" value="ACTIVE" />
            <el-option label="已停用" value="DISABLED" />
          </el-select>
          <el-select v-model="orgFilter.sort" style="width: 210px" @change="searchCurrentTab">
            <el-option v-for="opt in SORT_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <el-button type="primary" @click="searchCurrentTab">查询</el-button>
        </div>

        <PagedTable
          :items="orgItems"
          :total="orgTotal"
          :page="orgFilter.page"
          :size="orgFilter.size"
          :loading="orgLoading"
          :error="orgError"
          row-key="organizationId"
          empty-text="暂无入驻经营机构"
          @change-page="(p: number) => { orgFilter.page = p; loadOrganizations() }"
          @change-size="(s: number) => { orgFilter.size = s; orgFilter.page = 1; loadOrganizations() }"
          @retry="loadOrganizations()"
        >
          <el-table-column label="机构名称" min-width="190" prop="organizationName" />
          <el-table-column label="机构编码" width="165" prop="organizationCode" />
          <el-table-column label="城市" width="100">
            <template #default="{ row }">{{ (row as OpsOrganizationDuration).cityName ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="员工 / 飞手数" width="130">
            <template #default="{ row }">
              {{ (row as OpsOrganizationDuration).staffCount }} 员工
              <template v-if="(row as OpsOrganizationDuration).hasPilotCapability">
                / {{ (row as OpsOrganizationDuration).pilotCount }} 飞手
              </template>
            </template>
          </el-table-column>
          <el-table-column label="员工时段时长" min-width="140">
            <template #default="{ row }">
              <span class="num">{{ formatDurationSeconds((row as OpsOrganizationDuration).staffPeriodSeconds) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="飞手时段时长" min-width="140">
            <template #default="{ row }">
              <span class="num">
                {{ (row as OpsOrganizationDuration).hasPilotCapability
                  ? formatDurationSeconds((row as OpsOrganizationDuration).pilotPeriodSeconds)
                  : '—' }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="所选时段合计时长" min-width="155">
            <template #default="{ row }">
              <strong class="num">{{ formatDurationSeconds((row as OpsOrganizationDuration).periodSeconds) }}</strong>
            </template>
          </el-table-column>
          <el-table-column label="累计总时长" min-width="150">
            <template #default="{ row }">
              <span class="num">{{ formatDurationSeconds((row as OpsOrganizationDuration).totalSeconds) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="最近活跃时刻" width="175">
            <template #default="{ row }">
              <span class="num">{{ formatDateTimeSeconds((row as OpsOrganizationDuration).lastActiveAt) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="130" fixed="right">
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                data-testid="ops-org-drill"
                @click="openOrganizationMembers(row as OpsOrganizationDuration)"
              >
                员工与飞手
              </el-button>
            </template>
          </el-table-column>
        </PagedTable>
      </el-tab-pane>

      <!-- 页签 4：平台内部人员（平台运营与平台客服） -->
      <el-tab-pane label="平台内部人员" name="platform">
        <div class="toolbar">
          <el-input
            v-model="platformFilter.q"
            clearable
            maxlength="60"
            placeholder="姓名 / 登录账号 / 手机号 / 账号 ID / 短尾号"
            style="width: 290px"
            data-testid="ops-platform-q"
            @keyup.enter="searchCurrentTab"
            @clear="searchCurrentTab"
          />
          <el-select
            v-model="platformFilter.role"
            style="width: 145px"
            data-testid="ops-platform-role"
            @change="searchCurrentTab"
          >
            <el-option label="全部角色" value="ALL" />
            <el-option label="平台运营" value="PLATFORM_OPERATOR" />
            <el-option label="平台客服" value="PLATFORM_SUPPORT" />
          </el-select>
          <el-select v-model="platformFilter.status" style="width: 140px" @change="searchCurrentTab">
            <el-option label="全部状态" value="ALL" />
            <el-option label="在用" value="ACTIVE" />
            <el-option label="已停用" value="DISABLED" />
          </el-select>
          <el-select v-model="platformFilter.sort" style="width: 210px" @change="searchCurrentTab">
            <el-option v-for="opt in SORT_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <el-button type="primary" data-testid="ops-platform-search" @click="searchCurrentTab">查询</el-button>
        </div>

        <PagedTable
          :items="platformItems"
          :total="platformTotal"
          :page="platformFilter.page"
          :size="platformFilter.size"
          :loading="platformLoading"
          :error="platformError"
          row-key="userId"
          empty-text="暂无平台内部人员记录"
          @change-page="(p: number) => { platformFilter.page = p; loadPlatformStaff() }"
          @change-size="(s: number) => { platformFilter.size = s; platformFilter.page = 1; loadPlatformStaff() }"
          @retry="loadPlatformStaff()"
        >
          <el-table-column label="姓名 / 显示名" min-width="175">
            <template #default="{ row }">
              <span class="name-cell">
                <span>{{ (row as OpsPlatformStaffDuration).displayName }}</span>
                <el-tag v-if="(row as OpsPlatformStaffDuration).online" type="success" size="small" effect="dark">在线中</el-tag>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="登录账号" min-width="150" prop="loginName" />
          <el-table-column label="手机号" width="130">
            <template #default="{ row }">{{ (row as OpsPlatformStaffDuration).maskedPhone ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="平台角色" min-width="150">
            <template #default="{ row }">
              <span class="role-tags">
                <el-tag
                  v-for="r in (row as OpsPlatformStaffDuration).platformRoles"
                  :key="r"
                  :type="PLATFORM_ROLE_LABELS[r].type"
                  size="small"
                  effect="plain"
                >
                  {{ PLATFORM_ROLE_LABELS[r].label }}
                </el-tag>
                <span v-if="(row as OpsPlatformStaffDuration).platformRoles.length === 0">—</span>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="账号状态" width="105">
            <template #default="{ row }">
              <el-tag :type="PLATFORM_STAFF_STATUS_LABELS[(row as OpsPlatformStaffDuration).status].type" size="small">
                {{ PLATFORM_STAFF_STATUS_LABELS[(row as OpsPlatformStaffDuration).status].label }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="所选时段在线时长" min-width="155">
            <template #default="{ row }">
              <strong class="num">{{ formatDurationSeconds((row as OpsPlatformStaffDuration).periodSeconds) }}</strong>
            </template>
          </el-table-column>
          <el-table-column label="累计总时长" min-width="150">
            <template #default="{ row }">
              <span class="num">{{ formatDurationSeconds((row as OpsPlatformStaffDuration).totalSeconds) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="最近活跃时刻" width="175">
            <template #default="{ row }">
              <span class="num">{{ formatDateTimeSeconds((row as OpsPlatformStaffDuration).lastActiveAt) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="135" fixed="right">
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                data-testid="ops-platform-drill"
                @click="openPlatformStaffSubject(row as OpsPlatformStaffDuration)"
              >
                按日与流水
              </el-button>
            </template>
          </el-table-column>
        </PagedTable>
      </el-tab-pane>
    </el-tabs>

    <!-- 二级抽屉 1：某采购企业下各成员贡献时长 -->
    <el-drawer
      :model-value="selectedEnterprise !== null"
      :title="selectedEnterprise ? `${selectedEnterprise.enterpriseName} · 采购成员在线时长` : '采购成员在线时长'"
      size="920px"
      destroy-on-close
      @close="selectedEnterprise = null"
    >
      <template v-if="selectedEnterprise">
        <div class="toolbar">
          <el-input
            v-model="entMemberFilter.q"
            clearable
            maxlength="60"
            placeholder="成员姓名 / 手机号 / 登录名"
            style="width: 220px"
            @keyup.enter="entMemberFilter.page = 1; loadEnterpriseMembers()"
            @clear="entMemberFilter.page = 1; loadEnterpriseMembers()"
          />
          <el-select
            v-model="entMemberFilter.memberStatus"
            style="width: 150px"
            @change="entMemberFilter.page = 1; loadEnterpriseMembers()"
          >
            <el-option label="全部成员" value="ALL" />
            <el-option label="当前在职" value="ACTIVE" />
            <el-option label="已退出 / 已移除" value="ENDED" />
            <el-option label="已注销账号" value="CLOSED" />
          </el-select>
          <el-select
            v-model="entMemberFilter.sort"
            style="width: 205px"
            @change="entMemberFilter.page = 1; loadEnterpriseMembers()"
          >
            <el-option v-for="opt in SORT_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <el-button type="primary" @click="entMemberFilter.page = 1; loadEnterpriseMembers()">查询</el-button>
        </div>

        <PagedTable
          :items="entMemberItems"
          :total="entMemberTotal"
          :page="entMemberFilter.page"
          :size="entMemberFilter.size"
          :loading="entMemberLoading"
          :error="entMemberError"
          row-key="userId"
          empty-text="暂无成员记录"
          @change-page="(p: number) => { entMemberFilter.page = p; loadEnterpriseMembers() }"
          @change-size="(s: number) => { entMemberFilter.size = s; entMemberFilter.page = 1; loadEnterpriseMembers() }"
          @retry="loadEnterpriseMembers()"
        >
          <el-table-column label="成员" min-width="175">
            <template #default="{ row }">
              <span class="name-cell">
                <span>{{ displayCustomerName((row as OpsEnterpriseMemberDuration).displayName, (row as OpsEnterpriseMemberDuration).accountStatus, (row as OpsEnterpriseMemberDuration).shortId) }}</span>
                <el-tag v-if="(row as OpsEnterpriseMemberDuration).online" type="success" size="small" effect="dark">在线中</el-tag>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="手机号" width="125">
            <template #default="{ row }">{{ (row as OpsEnterpriseMemberDuration).maskedPhone ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="采购角色" width="100">
            <template #default="{ row }">
              {{ (row as OpsEnterpriseMemberDuration).memberRole === 'ADMIN' ? '采购管理员' : '采购成员' }}
            </template>
          </el-table-column>
          <el-table-column label="成员状态" width="135">
            <template #default="{ row }">
              <el-tag v-if="(row as OpsEnterpriseMemberDuration).accountStatus === 'CLOSED'" type="info" size="small">
                已注销
              </el-tag>
              <el-tag
                v-else
                :type="(row as OpsEnterpriseMemberDuration).memberStatus === 'ACTIVE' ? 'success' : 'info'"
                size="small"
              >
                {{ ENTERPRISE_MEMBER_STATUS_LABELS[(row as OpsEnterpriseMemberDuration).memberStatus] ?? (row as OpsEnterpriseMemberDuration).memberStatus }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="所选时段贡献时长" min-width="150">
            <template #default="{ row }">
              <strong class="num">{{ formatDurationSeconds((row as OpsEnterpriseMemberDuration).periodSeconds) }}</strong>
            </template>
          </el-table-column>
          <el-table-column label="累计贡献时长" min-width="145">
            <template #default="{ row }">
              <span class="num">{{ formatDurationSeconds((row as OpsEnterpriseMemberDuration).totalSeconds) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="120" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openEnterpriseMemberSubject(row as OpsEnterpriseMemberDuration)">
                按日与流水
              </el-button>
            </template>
          </el-table-column>
        </PagedTable>
      </template>
    </el-drawer>

    <!-- 二级抽屉 2：某入驻机构下各员工与飞手时长 -->
    <el-drawer
      :model-value="selectedOrg !== null"
      :title="selectedOrg ? `${selectedOrg.organizationName} · 员工与飞手在线时长` : '员工与飞手在线时长'"
      size="920px"
      destroy-on-close
      @close="selectedOrg = null"
    >
      <template v-if="selectedOrg">
        <div class="toolbar">
          <el-input
            v-model="orgMemberFilter.q"
            clearable
            maxlength="60"
            placeholder="姓名 / 登录账号 / 手机号"
            style="width: 210px"
            @keyup.enter="orgMemberFilter.page = 1; loadOrganizationMembers()"
            @clear="orgMemberFilter.page = 1; loadOrganizationMembers()"
          />
          <el-select
            v-if="selectedOrg.hasPilotCapability"
            v-model="orgMemberFilter.memberKind"
            style="width: 130px"
            @change="orgMemberFilter.page = 1; loadOrganizationMembers()"
          >
            <el-option label="全部人员" value="ALL" />
            <el-option label="仅员工" value="STAFF" />
            <el-option label="仅飞手" value="PILOT" />
          </el-select>
          <el-select
            v-model="orgMemberFilter.memberStatus"
            style="width: 130px"
            @change="orgMemberFilter.page = 1; loadOrganizationMembers()"
          >
            <el-option label="全部状态" value="ALL" />
            <el-option label="在职" value="ACTIVE" />
            <el-option label="已停用" value="DISABLED" />
            <el-option label="已移除" value="REMOVED" />
          </el-select>
          <el-select
            v-model="orgMemberFilter.sort"
            style="width: 205px"
            @change="orgMemberFilter.page = 1; loadOrganizationMembers()"
          >
            <el-option v-for="opt in SORT_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <el-button type="primary" @click="orgMemberFilter.page = 1; loadOrganizationMembers()">查询</el-button>
        </div>

        <PagedTable
          :items="orgMemberItems"
          :total="orgMemberTotal"
          :page="orgMemberFilter.page"
          :size="orgMemberFilter.size"
          :loading="orgMemberLoading"
          :error="orgMemberError"
          row-key="userId"
          empty-text="暂无员工或飞手记录"
          @change-page="(p: number) => { orgMemberFilter.page = p; loadOrganizationMembers() }"
          @change-size="(s: number) => { orgMemberFilter.size = s; orgMemberFilter.page = 1; loadOrganizationMembers() }"
          @retry="loadOrganizationMembers()"
        >
          <el-table-column label="姓名" min-width="160">
            <template #default="{ row }">
              <span class="name-cell">
                <span>{{ (row as TeamMemberDuration).displayName }}</span>
                <el-tag v-if="(row as TeamMemberDuration).online" type="success" size="small" effect="dark">在线中</el-tag>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="账号 / 手机号" min-width="145" prop="loginLabel" />
          <el-table-column label="岗位" width="115">
            <template #default="{ row }">
              <el-tag :type="TEAM_MEMBER_KIND_LABELS[(row as TeamMemberDuration).memberKind].type" size="small" effect="plain">
                {{ TEAM_MEMBER_KIND_LABELS[(row as TeamMemberDuration).memberKind].label }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="TEAM_MEMBER_STATUS_LABELS[(row as TeamMemberDuration).memberStatus].type" size="small">
                {{ TEAM_MEMBER_STATUS_LABELS[(row as TeamMemberDuration).memberStatus].label }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="所选时段在线时长" min-width="150">
            <template #default="{ row }">
              <strong class="num">{{ formatDurationSeconds((row as TeamMemberDuration).periodSeconds) }}</strong>
            </template>
          </el-table-column>
          <el-table-column label="累计总时长" min-width="145">
            <template #default="{ row }">
              <span class="num">{{ formatDurationSeconds((row as TeamMemberDuration).totalSeconds) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="120" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openOrganizationMemberSubject(row as TeamMemberDuration)">
                按日与流水
              </el-button>
            </template>
          </el-table-column>
        </PagedTable>
      </template>
    </el-drawer>

    <!-- 三级抽屉：单人按日汇总 + 每次上下线流水 -->
    <SubjectDurationDrawer
      :target="subjectTarget"
      :load-daily="(t, page, size) => api.subjectDaily(t.userId, {
        identityKind: t.identityKind,
        scopeOrganizationId: t.scopeOrganizationId,
        from: t.from,
        to: t.to,
        page,
        size,
      })"
      :load-sessions="(t, page, size) => api.subjectSessions(t.userId, {
        identityKind: t.identityKind,
        scopeOrganizationId: t.scopeOrganizationId,
        from: t.from,
        to: t.to,
        page,
        size,
      })"
      @close="subjectTarget = null"
    />
  </PageSection>
</template>

<style scoped>
.date-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}

.date-range-split {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.date-range-sep {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  user-select: none;
}

.date-bar :deep(.el-date-editor.date-picker-single) {
  --el-date-editor-width: 156px;
  width: 156px;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}

.name-cell,
.role-tags {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.num {
  font-variant-numeric: tabular-nums;
}
</style>
