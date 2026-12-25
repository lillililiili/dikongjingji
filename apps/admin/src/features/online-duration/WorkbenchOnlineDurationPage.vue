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
  TEAM_MEMBER_KIND_LABELS,
  TEAM_MEMBER_STATUS_LABELS,
  createProviderOnlineDurationApi,
  type DurationSort,
  type ProviderOnlineDurationApi,
  type TeamMemberDuration,
  type TeamMemberKindFilter,
  type TeamMemberStatusFilter,
} from './online-duration-api'
import SubjectDurationDrawer, { type SubjectDrawerTarget } from './SubjectDurationDrawer.vue'

const props = defineProps<{
  api?: ProviderOnlineDurationApi
}>()

const api = props.api ?? createProviderOnlineDurationApi(http)

const preset = ref<DatePreset>('DAYS_7')
const dateRange = ref<[string, string]>(presetDateRange('DAYS_7'))
const hasPilotCapability = ref(false)
const organizationName = ref('')

const filters = reactive({
  q: '',
  memberKind: 'ALL' as TeamMemberKindFilter,
  memberStatus: 'ALL' as TeamMemberStatusFilter,
  sort: 'PERIOD_DESC' as DurationSort,
  page: 1,
  size: 20,
})

const items = shallowRef<TeamMemberDuration[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const subjectTarget = shallowRef<SubjectDrawerTarget | null>(null)

const SORT_OPTIONS: ReadonlyArray<{ value: DurationSort; label: string }> = [
  { value: 'PERIOD_DESC', label: '所选时段时长：高 → 低' },
  { value: 'PERIOD_ASC', label: '所选时段时长：低 → 高' },
  { value: 'TOTAL_DESC', label: '累计总时长：高 → 低' },
  { value: 'TOTAL_ASC', label: '累计总时长：低 → 高' },
  { value: 'LAST_ACTIVE_DESC', label: '最近活跃时间：近 → 远' },
]

function selectPreset(next: Exclude<DatePreset, 'CUSTOM'>): void {
  preset.value = next
  dateRange.value = presetDateRange(next)
  search()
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
  search()
}

function onEndDateChange(nextEnd: string | null): void {
  const updated = applyEndDateChange(dateRange.value, nextEnd)
  if (!updated) return
  preset.value = 'CUSTOM'
  dateRange.value = updated
  search()
}

function search(): void {
  filters.page = 1
  void load()
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const res = await api.members({
      from: dateRange.value[0],
      to: dateRange.value[1],
      q: filters.q,
      memberKind: filters.memberKind,
      memberStatus: filters.memberStatus,
      sort: filters.sort,
      page: filters.page,
      size: filters.size,
    })
    items.value = res.items
    total.value = res.total
    hasPilotCapability.value = res.hasPilotCapability
    organizationName.value = res.organizationName
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

function openMemberSubject(row: TeamMemberDuration): void {
  subjectTarget.value = {
    userId: row.userId,
    title: row.displayName,
    subtitle: `${organizationName.value || '本机构'} · ${TEAM_MEMBER_KIND_LABELS[row.memberKind].label}`,
    identityKind: row.identityKind,
    scopeOrganizationId: null,
    from: dateRange.value[0],
    to: dateRange.value[1],
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <PageSection
    title="团队在线时长"
    description="查看本机构员工（Web 工作台与客户 App）及飞手（飞手版 App）的前台活跃在线时长。连续无操作满 5 分钟判定离线且计入该 5 分钟；已停用或已移除人员的历史记录永久保留。"
  >
    <div class="date-bar" data-testid="wb-duration-date-bar">
      <el-button-group>
        <el-button :type="preset === 'TODAY' ? 'primary' : 'default'" @click="selectPreset('TODAY')">今日</el-button>
        <el-button :type="preset === 'DAYS_7' ? 'primary' : 'default'" @click="selectPreset('DAYS_7')">近 7 天</el-button>
        <el-button :type="preset === 'DAYS_30' ? 'primary' : 'default'" @click="selectPreset('DAYS_30')">近 30 天</el-button>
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

    <div class="toolbar">
      <el-input
        v-model="filters.q"
        clearable
        maxlength="60"
        placeholder="姓名 / 登录账号 / 手机号"
        style="width: 230px"
        data-testid="wb-duration-q"
        @keyup.enter="search"
        @clear="search"
      />
      <el-select
        v-if="hasPilotCapability"
        v-model="filters.memberKind"
        style="width: 135px"
        data-testid="wb-duration-kind"
        @change="search"
      >
        <el-option label="全部人员" value="ALL" />
        <el-option label="仅员工" value="STAFF" />
        <el-option label="仅飞手" value="PILOT" />
      </el-select>
      <el-select v-model="filters.memberStatus" style="width: 135px" @change="search">
        <el-option label="全部状态" value="ALL" />
        <el-option label="在职" value="ACTIVE" />
        <el-option label="已停用" value="DISABLED" />
        <el-option label="已移除" value="REMOVED" />
      </el-select>
      <el-select v-model="filters.sort" style="width: 210px" data-testid="wb-duration-sort" @change="search">
        <el-option v-for="opt in SORT_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
      </el-select>
      <el-button type="primary" data-testid="wb-duration-search" @click="search">查询</el-button>
    </div>

    <PagedTable
      :items="items"
      :total="total"
      :page="filters.page"
      :size="filters.size"
      :loading="loading"
      :error="error"
      row-key="userId"
      empty-text="暂无团队成员在线时长记录"
      @change-page="(p: number) => { filters.page = p; load() }"
      @change-size="(s: number) => { filters.size = s; filters.page = 1; load() }"
      @retry="load()"
    >
      <el-table-column label="姓名" min-width="165">
        <template #default="{ row }">
          <span class="name-cell">
            <span>{{ (row as TeamMemberDuration).displayName }}</span>
            <el-tag v-if="(row as TeamMemberDuration).online" type="success" size="small" effect="dark">在线中</el-tag>
          </span>
        </template>
      </el-table-column>
      <el-table-column label="登录账号 / 工作手机号" min-width="165" prop="loginLabel" />
      <el-table-column label="岗位" width="120">
        <template #default="{ row }">
          <el-tag :type="TEAM_MEMBER_KIND_LABELS[(row as TeamMemberDuration).memberKind].type" size="small" effect="plain">
            {{ TEAM_MEMBER_KIND_LABELS[(row as TeamMemberDuration).memberKind].label }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="105">
        <template #default="{ row }">
          <el-tag :type="TEAM_MEMBER_STATUS_LABELS[(row as TeamMemberDuration).memberStatus].type" size="small">
            {{ TEAM_MEMBER_STATUS_LABELS[(row as TeamMemberDuration).memberStatus].label }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="所选时段在线时长" min-width="155">
        <template #default="{ row }">
          <strong class="num">{{ formatDurationSeconds((row as TeamMemberDuration).periodSeconds) }}</strong>
        </template>
      </el-table-column>
      <el-table-column label="累计总时长" min-width="150">
        <template #default="{ row }">
          <span class="num">{{ formatDurationSeconds((row as TeamMemberDuration).totalSeconds) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="最近活跃时刻" width="175">
        <template #default="{ row }">
          <span class="num">{{ formatDateTimeSeconds((row as TeamMemberDuration).lastActiveAt) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="130" fixed="right">
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            data-testid="wb-duration-drill"
            @click="openMemberSubject(row as TeamMemberDuration)"
          >
            按日与流水
          </el-button>
        </template>
      </el-table-column>
    </PagedTable>

    <SubjectDurationDrawer
      :target="subjectTarget"
      :load-daily="(t, page, size) => api.memberDaily(t.userId, {
        identityKind: t.identityKind,
        from: t.from,
        to: t.to,
        page,
        size,
      })"
      :load-sessions="(t, page, size) => api.memberSessions(t.userId, {
        identityKind: t.identityKind,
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

.name-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.num {
  font-variant-numeric: tabular-nums;
}
</style>
