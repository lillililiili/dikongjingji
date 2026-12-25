<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue'

import { errorMessage } from '@/core/http/api-error'
import PagedTable from '@/core/ui/PagedTable.vue'

import {
  endReasonLabel,
  formatDateTimeSeconds,
  formatDurationSeconds,
  terminalLabel,
} from './duration-format'
import type {
  DurationIdentityKind,
  SubjectDailyDuration,
  SubjectDailyDurationPage,
  SubjectSessionPage,
  SubjectSessionRecord,
} from './online-duration-api'

export interface SubjectDrawerTarget {
  userId: string
  title: string
  subtitle: string
  identityKind: DurationIdentityKind
  scopeOrganizationId: string | null
  from: string
  to: string
}

const props = defineProps<{
  target: SubjectDrawerTarget | null
  loadDaily: (
    target: SubjectDrawerTarget,
    page: number,
    size: number,
  ) => Promise<SubjectDailyDurationPage>
  loadSessions: (
    target: SubjectDrawerTarget,
    page: number,
    size: number,
  ) => Promise<SubjectSessionPage>
}>()

const emit = defineEmits<{
  close: []
}>()

const activeTab = ref<'daily' | 'sessions'>('daily')

const dailyItems = shallowRef<SubjectDailyDuration[]>([])
const dailyTotal = ref(0)
const dailyPage = ref(1)
const dailySize = ref(20)
const dailyLoading = ref(false)
const dailyError = ref('')

const sessionItems = shallowRef<SubjectSessionRecord[]>([])
const sessionTotal = ref(0)
const sessionPage = ref(1)
const sessionSize = ref(20)
const sessionLoading = ref(false)
const sessionError = ref('')

let requestToken = 0

async function fetchDaily(): Promise<void> {
  if (!props.target) return
  const token = ++requestToken
  dailyLoading.value = true
  dailyError.value = ''
  try {
    const res = await props.loadDaily(props.target, dailyPage.value, dailySize.value)
    if (token !== requestToken) return
    dailyItems.value = res.items
    dailyTotal.value = res.total
  } catch (err) {
    if (token === requestToken) dailyError.value = errorMessage(err)
  } finally {
    if (token === requestToken) dailyLoading.value = false
  }
}

async function fetchSessions(): Promise<void> {
  if (!props.target) return
  const token = ++requestToken
  sessionLoading.value = true
  sessionError.value = ''
  try {
    const res = await props.loadSessions(props.target, sessionPage.value, sessionSize.value)
    if (token !== requestToken) return
    sessionItems.value = res.items
    sessionTotal.value = res.total
  } catch (err) {
    if (token === requestToken) sessionError.value = errorMessage(err)
  } finally {
    if (token === requestToken) sessionLoading.value = false
  }
}

function reloadCurrentTab(): void {
  if (activeTab.value === 'daily') {
    void fetchDaily()
  } else {
    void fetchSessions()
  }
}

watch(
  () => props.target,
  (next) => {
    requestToken++
    activeTab.value = 'daily'
    dailyPage.value = 1
    sessionPage.value = 1
    dailyItems.value = []
    sessionItems.value = []
    dailyTotal.value = 0
    sessionTotal.value = 0
    dailyError.value = ''
    sessionError.value = ''
    if (next) {
      void fetchDaily()
    }
  },
)

watch(activeTab, () => {
  if (props.target) reloadCurrentTab()
})
</script>

<template>
  <el-drawer
    :model-value="target !== null"
    :title="target ? `${target.title} · 在线时长明细` : '在线时长明细'"
    size="820px"
    destroy-on-close
    @close="emit('close')"
  >
    <template v-if="target">
      <div class="drawer-meta" data-testid="subject-duration-meta">
        <span>{{ target.subtitle }}</span>
        <span>统计日期：{{ target.from }} 至 {{ target.to }}</span>
      </div>

      <el-tabs v-model="activeTab" data-testid="subject-duration-tabs">
        <el-tab-pane label="单人按日汇总" name="daily">
          <p class="tab-hint">同一账号同一身份下多台设备同时在线的重叠时段已按自然时间轴去重，跨零点会话已按北京时间 00:00:00 切分。</p>
          <PagedTable
            :items="dailyItems"
            :total="dailyTotal"
            :page="dailyPage"
            :size="dailySize"
            :loading="dailyLoading"
            :error="dailyError"
            row-key="date"
            empty-text="所选日期范围内无在线活跃记录"
            @change-page="(p: number) => { dailyPage = p; fetchDaily() }"
            @change-size="(s: number) => { dailySize = s; dailyPage = 1; fetchDaily() }"
            @retry="fetchDaily()"
          >
            <el-table-column label="日期（北京时间）" width="160" prop="date" />
            <el-table-column label="当日活跃时长" min-width="160">
              <template #default="{ row }">
                <span class="num">{{ formatDurationSeconds((row as SubjectDailyDuration).activeSeconds) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="上下线场次数" width="130">
              <template #default="{ row }">{{ (row as SubjectDailyDuration).sessionCount }} 次</template>
            </el-table-column>
            <el-table-column label="当日最后活跃时刻" min-width="180">
              <template #default="{ row }">{{ formatDateTimeSeconds((row as SubjectDailyDuration).lastActiveAt) }}</template>
            </el-table-column>
          </PagedTable>
        </el-tab-pane>

        <el-tab-pane label="每次上下线流水" name="sessions">
          <p class="tab-hint">记录各终端每次前台进入与离开的具体秒级时间点（永久保留）。</p>
          <PagedTable
            :items="sessionItems"
            :total="sessionTotal"
            :page="sessionPage"
            :size="sessionSize"
            :loading="sessionLoading"
            :error="sessionError"
            row-key="sessionId"
            empty-text="所选日期范围内无上下线流水"
            @change-page="(p: number) => { sessionPage = p; fetchSessions() }"
            @change-size="(s: number) => { sessionSize = s; sessionPage = 1; fetchSessions() }"
            @retry="fetchSessions()"
          >
            <el-table-column label="上线时间" width="175">
              <template #default="{ row }">
                <span class="num">{{ formatDateTimeSeconds((row as SubjectSessionRecord).startedAt) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="离线 / 最新时间" width="175">
              <template #default="{ row }">
                <span class="num">{{ formatDateTimeSeconds((row as SubjectSessionRecord).endedAt) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="单次时长" width="135">
              <template #default="{ row }">
                <span class="num">{{ formatDurationSeconds((row as SubjectSessionRecord).durationSeconds) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="登录终端" width="150">
              <template #default="{ row }">{{ terminalLabel((row as SubjectSessionRecord).terminal) }}</template>
            </el-table-column>
            <el-table-column label="状态与离线原因" min-width="165">
              <template #default="{ row }">
                <el-tag
                  :type="(row as SubjectSessionRecord).status === 'OPEN' ? 'success' : 'info'"
                  size="small"
                >
                  {{ endReasonLabel((row as SubjectSessionRecord).status, (row as SubjectSessionRecord).endReason) }}
                </el-tag>
              </template>
            </el-table-column>
          </PagedTable>
        </el-tab-pane>
      </el-tabs>
    </template>
  </el-drawer>
</template>

<style scoped>
.drawer-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  padding: 10px 14px;
  margin-bottom: 12px;
  border-radius: 4px;
  background: #f7f9fc;
  font-size: 13px;
  color: #595959;
}

.tab-hint {
  margin: 0 0 12px;
  font-size: 12.5px;
  color: #8c8c8c;
}

.num {
  font-variant-numeric: tabular-nums;
}
</style>
