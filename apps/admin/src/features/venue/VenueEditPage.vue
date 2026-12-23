<script setup lang="ts">
/**
 * 一个场馆：资料（运营机构、城市、封面、地址、电话、营业时间、检票与迟到规则、信息条目、排序）、上线与下线、项目与场次、
 * 新建时场馆资料、项目排期和设备一次提交，已有场馆按各自版本维护。
 */
import type { FormInstance } from 'element-plus'
import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import { newIdempotencyKey } from '@/core/http/api-client'
import { errorMessage } from '@/core/http/api-error'
import MediaField from '@/core/ops/MediaField.vue'
import MediaPreview from '@/core/ops/MediaPreview.vue'
import MapPointPicker from '@/core/ops/MapPointPicker.vue'
import { describeMissing, formatYuan } from '@/core/ops/ops-common'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import CityPicker from '@/features/content/components/CityPicker.vue'
import { createOrganizationApi } from '@/features/organization/organization-api'

import DeviceDialog from './DeviceDialog.vue'
import ProjectDialog from './ProjectDialog.vue'
import SessionsDrawer from './SessionsDrawer.vue'
import VenueCreateContents from './VenueCreateContents.vue'
import {
  createVenueApi,
  deviceCategoryLabel,
  OPS_VENUE_BASE,
  PROVIDER_VENUE_BASE,
  PUBLISH_FIELD_LABELS,
  trialModeLabel,
  venueStatus,
  type OpsVenueDetail,
  type OpsVenueDevice,
  type OpsVenueProject,
  type VenueContents,
} from './venue-api'
import {
  applyVenuePlace,
  changeVenueLocationField,
  emptyVenueDraft,
  entryRuleText,
  openingHoursProblem,
  openingNotePreview,
  projectSummaryPreview,
  VENUE_LIMITS,
  venueDraftOf,
  venueRulesFor,
} from './venue-rules'

const props = defineProps<{
  merchant?: boolean
}>()

const route = useRoute()
const router = useRouter()
const api = createVenueApi(http, props.merchant ? PROVIDER_VENUE_BASE : OPS_VENUE_BASE)
const organizationApi = createOrganizationApi(http)
const rules = computed(() => venueRulesFor(Boolean(props.merchant)))

const venueId = computed(() => (typeof route.params.venueId === 'string' ? route.params.venueId : ''))
const detail = shallowRef<OpsVenueDetail | null>(null)
const loading = ref(false)
const loadError = ref('')
const busy = ref(false)
const formRef = ref<FormInstance>()
const form = reactive(emptyVenueDraft())
const contents = ref<VenueContents>({ projects: [], devices: [] })
const lateEntryLimited = ref(false)
let createKey = newIdempotencyKey()

const operatorOptions = ref<Array<{ value: string, label: string }>>([])

const projectDialog = reactive({ open: false, project: null as OpsVenueProject | null })
const sessionsDrawer = reactive({ open: false, project: null as OpsVenueProject | null })
const deviceDialog = reactive({ open: false, device: null as OpsVenueDevice | null })

const dirty = computed(() => detail.value !== null && (lateEntryLimited.value !== (detail.value.lateEntryMinutes !== null)
  || JSON.stringify(form) !== JSON.stringify(venueDraftOf(detail.value))))
const hoursProblem = computed(() => openingHoursProblem(form.opensAt, form.closesAt))
const notePreview = computed(() => openingNotePreview(form.opensAt, form.closesAt, form.closedNote))
const summaryPreview = computed(() => projectSummaryPreview(form.projectSummary, detail.value?.projects ??
  contents.value.projects.map(({ project }) => ({ ...project, status: 'ACTIVE' as const }))))
const missingText = computed(() => (detail.value?.publishMissing ?? [])
  .map((key) => PUBLISH_FIELD_LABELS[key] ?? key).join('、'))

function fill(next: OpsVenueDetail): void {
  detail.value = next
  Object.assign(form, venueDraftOf(next))
  lateEntryLimited.value = next.lateEntryMinutes !== null
  operatorOptions.value = [{ value: next.operatorId, label: next.operatorName }]
  if (sessionsDrawer.project) {
    sessionsDrawer.project = next.projects.find((item) => item.projectId === sessionsDrawer.project?.projectId)
      ?? sessionsDrawer.project
  }
  formRef.value?.clearValidate()
}

async function load(): Promise<void> {
  const id = venueId.value
  loadError.value = ''
  if (!id) {
    detail.value = null
    Object.assign(form, emptyVenueDraft())
    contents.value = { projects: [], devices: [] }
    lateEntryLimited.value = false
    loading.value = false
    formRef.value?.clearValidate()
    createKey = newIdempotencyKey()
    return
  }
  loading.value = true
  try {
    const next = await api.get(id)
    if (venueId.value === id) fill(next)
  } catch (failure) {
    if (venueId.value === id) loadError.value = errorMessage(failure)
  } finally {
    if (venueId.value === id) loading.value = false
  }
}

async function searchOperators(keyword: string): Promise<void> {
  try {
    const page = await organizationApi.list({ keyword, type: 'VENUE_OPERATOR', qualificationStatus: '' }, 1, 20)
    operatorOptions.value = page.items.map((item) => ({ value: item.organizationId, label: item.name }))
  } catch (failure) {
    showError(failure)
  }
}

function addInfoItem(): void {
  if (form.infoItems.length < VENUE_LIMITS.infoItems) form.infoItems.push({ label: '', content: '' })
}

function moveInfoItem(index: number, offset: number): void {
  const target = index + offset
  if (target < 0 || target >= form.infoItems.length) return
  const items = [...form.infoItems]
  ;[items[index], items[target]] = [items[target]!, items[index]!]
  form.infoItems = items
}

async function save(): Promise<void> {
  if (!formRef.value || busy.value || (venueId.value && !detail.value)) return
  if (!(await formRef.value.validate().catch(() => false))) return
  if (hoursProblem.value) {
    showError(new Error(hoursProblem.value))
    return
  }
  if (form.infoItems.some((item) => item.label.trim() === '' || item.content.trim() === '')) {
    showError(new Error('信息条目的名称和内容都要填，不要的请删掉'))
    return
  }
  const draft = { ...form, lateEntryMinutes: lateEntryLimited.value ? form.lateEntryMinutes ?? 0 : null }
  const current = detail.value
  if (busy.value) return
  busy.value = true
  try {
    if (current) {
      if (!(await confirmAction({
        title: '确认保存场馆资料',
        message: current.status === 'PUBLISHED' ? '保存后，客户 App 将展示新的场馆资料。' : '保存后可在场馆列表上线。',
        confirmText: '保存',
      }))) return
      fill(await api.update(current.venueId, draft, current.version))
      notifyRecorded('保存场馆资料', '改动记录')
    } else {
      await api.create(draft, createKey, contents.value)
      notifyRecorded('新建场馆')
      await router.replace({ name: props.merchant ? 'workbench-venues' : 'venues' })
    }
  } catch (failure) {
    const missing = describeMissing(failure, PUBLISH_FIELD_LABELS)
    showError(missing ? new Error(`场馆已上线，${missing.replace('上线前还差：', '不能清掉：')}`) : failure)
  } finally {
    busy.value = false
  }
}

async function transition(kind: 'publish' | 'offline'): Promise<void> {
  const current = detail.value
  if (!current || busy.value) return
  const confirmed = await confirmAction({
    title: kind === 'publish' ? '确认上线' : '确认下线',
    message: kind === 'publish'
      ? '上线后 App 体验频道和场馆详情马上能看到、能预约。'
      : '下线后 App 不再显示这家场馆；已有预约照常到馆、核销、取消退款。',
    confirmText: kind === 'publish' ? '上线' : '下线',
    danger: kind === 'offline',
  })
  if (!confirmed) return
  busy.value = true
  try {
    fill(kind === 'publish'
      ? await api.publish(current.venueId, current.version, '')
      : await api.offline(current.venueId, current.version, ''))
    notifyRecorded(kind === 'publish' ? '上线' : '下线', '改动记录')
  } catch (failure) {
    const missing = describeMissing(failure, PUBLISH_FIELD_LABELS)
    showError(missing ? new Error(missing) : failure)
  } finally {
    busy.value = false
  }
}

async function toggleProject(project: OpsVenueProject): Promise<void> {
  const current = detail.value
  if (!current) return
  const disabling = project.status === 'ACTIVE'
  const confirmed = await confirmAction({
    title: disabling ? '确认停用项目' : '确认启用项目',
    message: disabling ? `停用“${project.name}”会关闭新预约，已有预约照常。` : `启用“${project.name}”后，用户可在已上线的场馆查看项目。`,
    confirmText: disabling ? '停用' : '启用',
    danger: disabling,
  })
  if (!confirmed) return
  try {
    fill(await api.projectStatus(current.venueId, project.projectId, disabling ? 'DISABLED' : 'ACTIVE', project.version))
    notifyRecorded(disabling ? '停用项目' : '启用项目', '改动记录')
  } catch (failure) {
    const missing = describeMissing(failure, PUBLISH_FIELD_LABELS)
    showError(missing ? new Error('场馆已上线，不能停用最后一个启用的项目') : failure)
  }
}

async function toggleDevice(device: OpsVenueDevice): Promise<void> {
  const current = detail.value
  if (!current) return
  const disabling = device.status === 'ACTIVE'
  const confirmed = await confirmAction({
    title: disabling ? '确认停用设备' : '确认启用设备',
    message: disabling ? `停用后 App“馆内设备”不再显示“${device.name}”。` : `启用“${device.name}”后，用户可在已上线的场馆查看设备。`,
    confirmText: disabling ? '停用' : '启用',
    danger: disabling,
  })
  if (!confirmed) return
  try {
    fill(await api.deviceStatus(current.venueId, device.deviceId, disabling ? 'DISABLED' : 'ACTIVE', device.version))
    notifyRecorded(disabling ? '停用设备' : '启用设备', '改动记录')
  } catch (failure) {
    showError(failure)
  }
}

async function removeProject(project: OpsVenueProject): Promise<void> {
  const current = detail.value
  if (!current || project.status !== 'DISABLED' || busy.value) return
  const confirmed = await confirmAction({
    title: '确认删除项目',
    message: `删除已停用的项目“${project.name}”？该项目未来未预约的场次将一并取消，已有历史预约保留。`,
    confirmText: '删除',
    danger: true,
  })
  if (!confirmed) return
  busy.value = true
  try {
    const next = await api.removeProject(current.venueId, project.projectId, project.version)
    if (sessionsDrawer.project?.projectId === project.projectId) {
      sessionsDrawer.open = false
      sessionsDrawer.project = null
    }
    fill(next)
    notifyRecorded('删除项目', '改动记录')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}

async function removeDevice(device: OpsVenueDevice): Promise<void> {
  const current = detail.value
  if (!current || device.status !== 'DISABLED' || busy.value) return
  const confirmed = await confirmAction({
    title: '确认删除设备',
    message: `删除已停用的展示设备“${device.name}”？删除后不能恢复。`,
    confirmText: '删除',
    danger: true,
  })
  if (!confirmed) return
  busy.value = true
  try {
    fill(await api.removeDevice(current.venueId, device.deviceId, device.version))
    notifyRecorded('删除设备', '改动记录')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}

function saved(next: OpsVenueDetail): void {
  projectDialog.open = false
  deviceDialog.open = false
  fill(next)
}

watch(venueId, () => {
  void load()
})

onMounted(() => {
  void load()
  if (!props.merchant) void searchOperators('')
})
</script>

<template>
  <PageSection
    :title="detail?.name ?? (venueId ? '场馆详情' : '新建场馆')"
    :description="detail ? `${detail.operatorName} · ${detail.cityName ?? detail.cityCode}` : venueId ? '' : '填写场馆资料、项目排期和馆内设备。新建后为未上线，可在列表上线。'"
    traced
  >
    <template #actions>
      <el-button @click="router.push({ name: merchant ? 'workbench-venues' : 'venues' })">返回列表</el-button>
      <template v-if="detail">
        <el-button v-if="detail.status !== 'PUBLISHED'" type="primary" :disabled="busy || dirty" @click="transition('publish')">
          上线
        </el-button>
        <el-button v-else type="danger" plain :disabled="busy || dirty" @click="transition('offline')">下线</el-button>
      </template>
    </template>

    <el-alert v-if="loadError" type="error" :title="loadError" :closable="false" show-icon>
      <el-button size="small" @click="load">重新加载</el-button>
    </el-alert>

    <div v-else v-loading="loading || busy" class="venue">
      <el-alert v-if="dirty" type="info" title="场馆资料有未保存的修改，请先保存再调整上线状态、项目、设备或场次。" :closable="false" />
      <div v-if="detail" class="venue__status">
        <el-tag :type="venueStatus(detail.status).tag">{{ venueStatus(detail.status).label }}</el-tag>
        <span v-if="detail.publishedAt" class="hint">首次上线 {{ formatDateTime(detail.publishedAt) }}</span>
        <el-alert v-if="detail.publishMissing.length > 0" type="warning" :closable="false" show-icon
                  :title="`上线前还差：${missingText}`" />
        <el-alert v-else-if="detail.status !== 'PUBLISHED'" type="success" :closable="false" show-icon
                  title="必填项都齐了，可以上线" />
      </div>

      <h2 class="venue__heading">场馆资料</h2>
      <el-form ref="formRef" :disabled="loading || busy" :model="form" :rules="rules" label-width="120px" scroll-to-error class="venue__form">
        <el-form-item v-if="!merchant" label="运营机构" prop="operatorId">
          <el-select v-model="form.operatorId" filterable remote :remote-method="searchOperators" placeholder="搜索服务商机构"
                     style="width: 320px">
            <el-option v-for="option in operatorOptions" :key="option.value" :label="option.label" :value="option.value" />
          </el-select>
          <span class="hint">核销码只认这家机构的操作员；收款进这家机构的子商户号</span>
        </el-form-item>
        <el-form-item label="场馆名称" prop="name">
          <el-input v-model="form.name" :maxlength="VENUE_LIMITS.name" show-word-limit style="width: 420px" />
        </el-form-item>
        <el-form-item label="城市" prop="cityCode">
          <CityPicker
            :model-value="form.cityCode"
            @update:model-value="changeVenueLocationField(form, 'cityCode', $event)"
            :known-name="detail?.cityName"
            :clearable="false"
            placeholder="请选择省份 / 城市"
            width="320px"
          />
        </el-form-item>
        <el-form-item label="封面">
          <MediaField v-model="form.coverUrl" kind="IMAGE" />
        </el-form-item>
        <el-form-item label="导航地点">
          <MapPointPicker point-label="导航点" optional-name :city-code="form.cityCode" :name="form.locationName"
                          :address="form.address" :point="form.meetingPoint" :merchant="merchant"
                          @confirm="applyVenuePlace(form, $event)" />
        </el-form-item>
        <el-form-item label="详细地址" prop="address">
          <el-input :model-value="form.address" @update:model-value="changeVenueLocationField(form, 'address', $event)"
                    :maxlength="VENUE_LIMITS.address" show-word-limit style="width: 420px" />
        </el-form-item>
        <el-form-item label="地点名称" prop="locationName">
          <el-input :model-value="form.locationName" @update:model-value="changeVenueLocationField(form, 'locationName', $event)"
                    :maxlength="VENUE_LIMITS.locationName" placeholder="选填，例如园区南门；留空显示场馆名称"
                    show-word-limit style="width: 420px" />
        </el-form-item>
        <el-form-item label="到达说明" prop="arrivalNote">
          <el-input v-model="form.arrivalNote" :maxlength="VENUE_LIMITS.arrivalNote"
                    placeholder="选填，例如从南门进入，在一楼前台签到" show-word-limit style="width: 420px" />
        </el-form-item>
        <el-form-item label="服务电话" prop="phone">
          <el-input v-model="form.phone" :maxlength="VENUE_LIMITS.phone" style="width: 220px" />
        </el-form-item>
        <el-form-item label="项目摘要" prop="projectSummary">
          <el-input v-model="form.projectSummary" :maxlength="VENUE_LIMITS.projectSummary" show-word-limit
                    placeholder="如：模拟飞行 · 机器人编程 · 厂家展区（选填）" style="width: 420px"
                    data-testid="venue-project-summary" />
          <div class="hint block">
            <template v-if="summaryPreview">App 首页场馆卡显示：{{ summaryPreview }}</template>
            <template v-else>App 首页场馆卡第一行；不填时用启用的前三个项目名</template>
          </div>
        </el-form-item>
        <el-form-item label="营业时间">
          <el-time-select v-model="form.opensAt" start="06:00" end="23:30" step="00:30" placeholder="开门"
                          style="width: 120px" />
          <span class="sep">–</span>
          <el-time-select v-model="form.closesAt" start="06:30" end="23:59" step="00:30" placeholder="关门"
                          style="width: 120px" />
          <el-input v-model="form.closedNote" :maxlength="VENUE_LIMITS.closedNote" placeholder="休息日说明，如：周一闭馆"
                    style="width: 220px; margin-left: 12px" />
          <div class="hint block">
            <template v-if="hoursProblem">{{ hoursProblem }}</template>
            <template v-else-if="notePreview">App 显示：{{ notePreview }}</template>
            <template v-else-if="detail?.openingNote">App 现在显示：{{ detail.openingNote }}（填好开门、关门时间后按新的生成）</template>
            <template v-else>北京时间；上线前必填</template>
          </div>
        </el-form-item>
        <el-form-item label="检票与迟到">
          开场前
          <el-input-number v-model="form.checkinOpensMinutes" :min="0" :max="VENUE_LIMITS.checkinMinutes" size="small"
                           style="margin: 0 6px" />
          分钟开始检票；
          <el-checkbox v-model="lateEntryLimited" style="margin-left: 8px">限制迟到</el-checkbox>
          <template v-if="lateEntryLimited">
            开场
            <el-input-number v-model="form.lateEntryMinutes" :min="0" :max="VENUE_LIMITS.checkinMinutes" size="small"
                             style="margin: 0 6px" />
            分钟后停止入场
          </template>
          <div class="hint block">
            {{ entryRuleText(form.checkinOpensMinutes, lateEntryLimited ? form.lateEntryMinutes ?? 0 : null) }}；
            到馆核销按这条规则判断
          </div>
        </el-form-item>
        <el-form-item label="信息条目">
          <div class="info-items">
            <div v-for="(item, index) in form.infoItems" :key="index" class="info-items__row">
              <el-input v-model="item.label" :maxlength="VENUE_LIMITS.infoLabel" placeholder="名称，如：入口" style="width: 140px" />
              <el-input v-model="item.content" :maxlength="VENUE_LIMITS.infoContent" placeholder="内容"
                        style="width: 360px" />
              <el-button link :disabled="index === 0" @click="moveInfoItem(index, -1)">上移</el-button>
              <el-button link :disabled="index === form.infoItems.length - 1" @click="moveInfoItem(index, 1)">下移</el-button>
              <el-button link type="danger" @click="form.infoItems.splice(index, 1)">删除</el-button>
            </div>
            <el-button size="small" :disabled="form.infoItems.length >= VENUE_LIMITS.infoItems" @click="addInfoItem">
              添加一条（{{ form.infoItems.length }} / {{ VENUE_LIMITS.infoItems }}）
            </el-button>
          </div>
        </el-form-item>
        <el-form-item v-if="!merchant" label="排序">
          <el-input-number v-model="form.sortOrder" :min="0" :max="VENUE_LIMITS.sortOrder" />
          <span class="hint">同城场馆里小的在前</span>
        </el-form-item>
        <el-form-item v-if="detail">
          <el-button type="primary" :loading="busy" @click="save">保存资料</el-button>
        </el-form-item>
      </el-form>

      <template v-if="!venueId">
        <VenueCreateContents v-model="contents" />
        <div class="venue__submit">
          <el-button type="primary" :loading="busy" @click="save">新建场馆</el-button>
        </div>
      </template>

      <template v-if="detail">
        <div class="venue__bar">
          <h2 class="venue__heading">项目与场次</h2>
          <el-button size="small" type="primary" plain :disabled="dirty || busy" @click="projectDialog.project = null; projectDialog.open = true">
            新建项目
          </el-button>
        </div>
        <el-table :data="detail.projects" row-key="projectId" border size="small" empty-text="还没有项目">
          <el-table-column label="项目" min-width="200">
            <template #default="{ row }">
              <div class="venue__project-cell">
                <MediaPreview v-if="(row as OpsVenueProject).coverUrl" :url="(row as OpsVenueProject).coverUrl!" :width="44" :height="32" />
                <span>{{ (row as OpsVenueProject).name }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="时长" width="80">
            <template #default="{ row }">{{ (row as OpsVenueProject).durationMinutes }} 分钟</template>
          </el-table-column>
          <el-table-column label="每人" width="90">
            <template #default="{ row }">{{ formatYuan((row as OpsVenueProject).priceAmountMinor) }}</template>
          </el-table-column>
          <el-table-column label="年龄" width="80">
            <template #default="{ row }">{{ (row as OpsVenueProject).minAge === null ? '不限' : `${(row as OpsVenueProject).minAge} 岁+` }}</template>
          </el-table-column>
          <el-table-column prop="capacity" label="每场人数" width="80" />
          <el-table-column label="未来场次" width="150">
            <template #default="{ row }">
              {{ (row as OpsVenueProject).upcomingSessionCount }} 场
              <div class="hint">{{ (row as OpsVenueProject).nextSessionAt ? `最近 ${formatDateTime((row as OpsVenueProject).nextSessionAt)}` : '没有在售场次' }}</div>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="70">
            <template #default="{ row }">
              <el-tag size="small" :type="(row as OpsVenueProject).status === 'ACTIVE' ? 'success' : 'info'">
                {{ (row as OpsVenueProject).status === 'ACTIVE' ? '启用' : '停用' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" min-width="220">
            <template #default="{ row }">
              <el-button link type="primary" :disabled="dirty || busy" @click="projectDialog.project = row as OpsVenueProject; projectDialog.open = true">编辑</el-button>
              <el-button link type="primary" :disabled="dirty || busy" @click="sessionsDrawer.project = row as OpsVenueProject; sessionsDrawer.open = true">场次管理</el-button>
              <el-button link :type="(row as OpsVenueProject).status === 'ACTIVE' ? 'danger' : 'primary'"
                         :disabled="dirty || busy" @click="toggleProject(row as OpsVenueProject)">
                {{ (row as OpsVenueProject).status === 'ACTIVE' ? '停用' : '启用' }}
              </el-button>
              <el-button v-if="(row as OpsVenueProject).status === 'DISABLED'" link type="danger"
                         :disabled="dirty || busy" @click="removeProject(row as OpsVenueProject)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>

        <div class="venue__bar">
          <h2 class="venue__heading">馆内设备</h2>
          <el-button size="small" type="primary" plain :disabled="dirty || busy" @click="deviceDialog.device = null; deviceDialog.open = true">
            新增设备
          </el-button>
        </div>
        <el-table :data="detail.devices" row-key="deviceId" border size="small" empty-text="还没有设备">
          <el-table-column prop="name" label="设备" min-width="160" />
          <el-table-column label="类别" width="80">
            <template #default="{ row }">{{ deviceCategoryLabel((row as OpsVenueDevice).category) }}</template>
          </el-table-column>
          <el-table-column label="体验方式" width="140">
            <template #default="{ row }">{{ trialModeLabel((row as OpsVenueDevice).trialMode) }}</template>
          </el-table-column>
          <el-table-column label="关联商品" min-width="140">
            <template #default="{ row }">{{ (row as OpsVenueDevice).productId ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="状态" width="70">
            <template #default="{ row }">
              <el-tag size="small" :type="(row as OpsVenueDevice).status === 'ACTIVE' ? 'success' : 'info'">
                {{ (row as OpsVenueDevice).status === 'ACTIVE' ? '启用' : '停用' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="170">
            <template #default="{ row }">
              <el-button link type="primary" :disabled="dirty || busy" @click="deviceDialog.device = row as OpsVenueDevice; deviceDialog.open = true">编辑</el-button>
              <el-button link :type="(row as OpsVenueDevice).status === 'ACTIVE' ? 'danger' : 'primary'"
                         :disabled="dirty || busy" @click="toggleDevice(row as OpsVenueDevice)">
                {{ (row as OpsVenueDevice).status === 'ACTIVE' ? '停用' : '启用' }}
              </el-button>
              <el-button v-if="(row as OpsVenueDevice).status === 'DISABLED'" link type="danger"
                         :disabled="dirty || busy" @click="removeDevice(row as OpsVenueDevice)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </template>
    </div>
  </PageSection>

  <template v-if="detail">
    <ProjectDialog :api="api" :venue-id="detail.venueId" :open="projectDialog.open" :project="projectDialog.project"
                   @close="projectDialog.open = false" @saved="saved" />
    <SessionsDrawer :api="api" :venue-id="detail.venueId" :open="sessionsDrawer.open" :project="sessionsDrawer.project"
                    @close="sessionsDrawer.open = false" @changed="load" />
    <DeviceDialog :api="api" :venue-id="detail.venueId" :open="deviceDialog.open" :device="deviceDialog.device"
                  @close="deviceDialog.open = false" @saved="saved" />
  </template>
</template>

<style scoped>
.venue {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.venue__status {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.venue__heading {
  margin: 8px 0 0;
  font-size: 16px;
  font-weight: 700;
}

.venue__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.venue__project-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}

.venue__form {
  max-width: 960px;
}

.venue__submit {
  padding: 16px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}

.info-items {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.info-items__row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.sep {
  margin: 0 6px;
}

.hint {
  margin-left: 8px;
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.hint.block {
  display: block;
  width: 100%;
  margin-left: 0;
}
</style>
