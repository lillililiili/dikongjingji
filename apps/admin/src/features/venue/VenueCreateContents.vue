<script setup lang="ts">
import { computed, reactive } from 'vue'

import MediaPreview from '@/core/ops/MediaPreview.vue'
import { formatYuan } from '@/core/ops/ops-common'
import DeviceDialog from './DeviceDialog.vue'
import ProjectDialog from './ProjectDialog.vue'
import SessionGenerateDialog from './SessionGenerateDialog.vue'
import VenueSessionDialog from './VenueSessionDialog.vue'
import {
  deviceCategoryLabel,
  trialModeLabel,
  type DeviceDraft,
  type ProjectDraft,
  type SessionTemplate,
  type VenueContents,
  type VenueSessionDraft,
} from './venue-api'
import { WEEKDAY_OPTIONS } from './venue-rules'

const contents = defineModel<VenueContents>({ required: true })
const projectEditor = reactive({ open: false, index: -1 })
const deviceEditor = reactive({ open: false, index: -1 })
const planEditor = reactive({ open: false, projectIndex: -1, planIndex: -1 })
const singleEditor = reactive({ open: false, projectIndex: -1, sessionIndex: -1 })
const planProject = computed(() => contents.value.projects[planEditor.projectIndex])
const singleProject = computed(() => contents.value.projects[singleEditor.projectIndex])

function editProject(index = -1) {
  Object.assign(projectEditor, { open: true, index })
}

function saveProject(project: ProjectDraft) {
  const existing = contents.value.projects[projectEditor.index]
  if (existing) existing.project = project
  else contents.value.projects.push({ project, sessionPlans: [] })
  projectEditor.open = false
}

function editPlan(projectIndex: number, planIndex = -1) {
  Object.assign(planEditor, { open: true, projectIndex, planIndex })
}

function savePlan(plan: SessionTemplate) {
  const project = planProject.value
  if (!project) return
  if (planEditor.planIndex < 0) project.sessionPlans.push(plan)
  else project.sessionPlans[planEditor.planIndex] = plan
  planEditor.open = false
}

function editSingleSession(projectIndex: number, sessionIndex = -1) {
  Object.assign(singleEditor, { open: true, projectIndex, sessionIndex })
}

function saveSingleSession(draft: VenueSessionDraft) {
  const project = singleProject.value
  if (!project) return
  const list = project.sessions ?? (project.sessions = [])
  if (singleEditor.sessionIndex < 0) list.push(draft)
  else list[singleEditor.sessionIndex] = draft
  singleEditor.open = false
}

function planDays(plan: SessionTemplate) {
  return plan.weekdays.length === 7 ? '每天' : WEEKDAY_OPTIONS
    .filter((day) => plan.weekdays.includes(day.value)).map((day) => day.label).join('、')
}

function editDevice(index = -1) {
  Object.assign(deviceEditor, { open: true, index })
}

function saveDevice(device: DeviceDraft) {
  if (deviceEditor.index < 0) contents.value.devices.push(device)
  else contents.value.devices[deviceEditor.index] = device
  deviceEditor.open = false
}
</script>

<template>
  <div class="section-title">
    <h2>项目与场次</h2>
    <el-button type="primary" size="small" plain @click="editProject()">新建项目</el-button>
  </div>
  <el-table :data="contents.projects" size="small" border empty-text="还没有项目">
    <el-table-column label="项目" min-width="190">
      <template #default="{ row }">
        <div class="project-cell">
          <MediaPreview v-if="row.project.coverUrl" :url="row.project.coverUrl" :width="44" :height="32" />
          <div>
            <strong>{{ row.project.name }}</strong>
            <div class="secondary">{{ row.project.durationMinutes }} 分钟 · {{ formatYuan(row.project.priceAmountMinor) }}/人 · 每场 {{ row.project.capacity }} 人</div>
          </div>
        </div>
      </template>
    </el-table-column>
    <el-table-column label="场次排期" min-width="270">
      <template #default="{ row, $index: projectIndex }">
        <div v-if="!row.sessionPlans.length && !(row.sessions?.length)" class="secondary">尚未排期</div>
        <div v-for="(plan, planIndex) in (row.sessionPlans as SessionTemplate[])" :key="`plan-${planIndex}`" class="session-plan">
          <div>{{ plan.fromDate }} 至 {{ plan.toDate }}</div>
          <div class="secondary">{{ planDays(plan) }} · {{ plan.startTimes.join('、') }} · 每场 {{ plan.capacity ?? row.project.capacity }} 人</div>
          <el-button link type="primary" @click="editPlan(projectIndex, planIndex)">编辑排期</el-button>
          <el-button link type="danger" @click="row.sessionPlans.splice(planIndex, 1)">移除排期</el-button>
        </div>
        <div v-for="(single, sessionIndex) in ((row.sessions ?? []) as VenueSessionDraft[])" :key="`single-${sessionIndex}`" class="session-plan">
          <div>单场：{{ single.startsAt }} – {{ single.endsAt }}</div>
          <div class="secondary">本场 {{ single.capacity }} 人</div>
          <el-button link type="primary" @click="editSingleSession(projectIndex, sessionIndex)">编辑场次</el-button>
          <el-button link type="danger" @click="row.sessions?.splice(sessionIndex, 1)">移除场次</el-button>
        </div>
      </template>
    </el-table-column>
    <el-table-column label="操作" min-width="230">
      <template #default="{ $index }">
        <el-button type="primary" link @click="editSingleSession($index)">新增场次</el-button>
        <el-button type="primary" link @click="editPlan($index)">添加排期</el-button>
        <el-button type="primary" link @click="editProject($index)">编辑项目</el-button>
        <el-button type="danger" link @click="contents.projects.splice($index, 1)">移除项目</el-button>
      </template>
    </el-table-column>
  </el-table>

  <div class="section-title">
    <h2>馆内设备</h2>
    <el-button type="primary" size="small" plain @click="editDevice()">新增设备</el-button>
  </div>
  <el-table :data="contents.devices" size="small" border empty-text="还没有设备">
    <el-table-column prop="name" label="设备" min-width="150" />
    <el-table-column label="类别" width="90">
      <template #default="{ row }">{{ deviceCategoryLabel(row.category) }}</template>
    </el-table-column>
    <el-table-column label="体验方式" min-width="100">
      <template #default="{ row }">{{ trialModeLabel(row.trialMode) }}</template>
    </el-table-column>
    <el-table-column label="关联商品" min-width="130">
      <template #default="{ row }">{{ row.productId || '—' }}</template>
    </el-table-column>
    <el-table-column label="操作" width="110">
      <template #default="{ $index }">
        <el-button type="primary" link @click="editDevice($index)">编辑</el-button>
        <el-button type="danger" link @click="contents.devices.splice($index, 1)">移除</el-button>
      </template>
    </el-table-column>
  </el-table>

  <ProjectDialog :open="projectEditor.open" :project="null" :initial="contents.projects[projectEditor.index]?.project"
                 @close="projectEditor.open = false" @staged="saveProject" />
  <SessionGenerateDialog :open="planEditor.open" :project="planProject?.project ?? null" :initial="planProject?.sessionPlans[planEditor.planIndex]"
                         @close="planEditor.open = false" @staged="savePlan" />
  <VenueSessionDialog :open="singleEditor.open" :project="singleProject?.project ?? null" :initial="singleProject?.sessions?.[singleEditor.sessionIndex]"
                      @close="singleEditor.open = false" @staged="saveSingleSession" />
  <DeviceDialog :open="deviceEditor.open" :device="null" :initial="contents.devices[deviceEditor.index]"
                @close="deviceEditor.open = false" @staged="saveDevice" />
</template>

<style scoped>
.section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
}
.section-title h2 { margin: 0; font-size: 16px; }
.project-cell { display: flex; align-items: center; gap: 8px; }
.session-plan + .session-plan { margin-top: 6px; border-top: 1px solid var(--el-border-color-lighter); }
.secondary { color: var(--admin-text-secondary); font-size: 12px; }
</style>
