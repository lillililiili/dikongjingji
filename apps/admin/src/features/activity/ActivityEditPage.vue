<script setup lang="ts">
import { newRequestUuid as requestId } from '@/core/http/request-id'
/**
 * 活动编辑页：新建（/activities/new）和已有活动（/activities/:activityId）共用。
 * 已有活动另外有状态操作（上线、下线、删除）和场次表格（新增、修改、停售 / 恢复售卖、删除）。
 * 上线前必填项后端会再校验一次（422 带缺的字段），这里先按详情的 publishMissing 提示。
 * 候补、团队报名两个开关（契约 1.1.0）：询价活动不能打开；关掉时已有的候补、团队报名照常，保存前提示。
 */
import type { FormInstance } from 'element-plus'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import MapPointPicker from '@/core/ops/MapPointPicker.vue'
import MediaField from '@/core/ops/MediaField.vue'
import MediaListField from '@/core/ops/MediaListField.vue'
import { describeMissing, type PickedPlace } from '@/core/ops/ops-common'
import { errorMessage } from '@/core/http/api-error'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import CityPicker from '@/features/content/components/CityPicker.vue'
import { createOrganizationApi } from '@/features/organization/organization-api'

import {
  ACTIVITY_STATUS_OPTIONS,
  ACTIVITY_TYPE_OPTIONS,
  activityFormOf,
  createActivityApi,
  emptyActivityForm,
  enrollmentSwitchesAvailable,
  labelOf,
  LIMITS,
  OPS_ACTIVITY_BASE,
  PRICE_MODE_OPTIONS,
  PROVIDER_ACTIVITY_BASE,
  PUBLISH_FIELD_LABELS,
  sessionState,
  statusTag,
  switchClosingNotes,
  type ActivityForm,
  type OpsActivity,
  type OpsActivitySession,
} from './activity-api'
import { activityRules } from './activity-rules'
import TournamentDesk from './TournamentDesk.vue'
import ContestSettings from './ContestSettings.vue'
import type { Cup,Config } from '../../../../shared/contest'
import SessionDialog from './SessionDialog.vue'

const props = defineProps<{
  merchant?: boolean
}>()

const route = useRoute()
const router = useRouter()
const api = createActivityApi(http, props.merchant ? PROVIDER_ACTIVITY_BASE : OPS_ACTIVITY_BASE)
const organizationApi = createOrganizationApi(http)

const activityId = computed(() => (typeof route.params.activityId === 'string' ? route.params.activityId : ''))
const activity = ref<OpsActivity | null>(null)
const rejectedMissing = ref('')
const loading = ref(false)
const loadError = ref('')
const busy = ref(false)
const formRef = ref<FormInstance>()
const form = reactive<ActivityForm>(emptyActivityForm())
const rules = computed(() => activityRules(() => form, () => activity.value?.coverUrl, Boolean(props.merchant)))
const organizerOptions = ref<Array<{ id: string, name: string }>>([])
const searchingOrganizers = ref(false)
const sessionDialog = reactive<{ open: boolean, session: OpsActivitySession | null }>({ open: false, session: null })

const creating = computed(() => activityId.value === '')
const panel=ref('basic')
const contest=computed(()=>form.type==='CONTEST'&&!props.merchant)
const standard=computed(()=>form.priceMode!=='FREE'||form.waitlistAllowed||form.minAge!==null||form.maxAge!==null)
const uploading=ref(false)
const event=ref<Cup>()
const original=ref('')
const summary=ref({records:0,unfinished:0})
const settingsDirty=computed(()=>contest.value&&!!event.value&&configSnapshot(event.value)!==original.value)
const basicDirty = computed(() => activity.value !== null && JSON.stringify(form) !== JSON.stringify(activityFormOf(activity.value)))
const dirty=computed(()=>basicDirty.value||settingsDirty.value||uploading.value)
const locked = computed(() => !!activity.value?.hasEnrollments||!!summary.value.unfinished)
const hostName=computed(()=>organizerOptions.value.find(o=>o.id===form.organizerId)?.name||'')
function clearPreviews(){
  for (const url of Object.values(event.value?.signed ?? {})) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  }
}
onBeforeUnmount(clearPreviews)
function keepConfig(next:Cup) {
  clearPreviews()
  event.value=next
  original.value=configSnapshot(next)
}
function configSnapshot(spec:Cup){
  const {signed: _signed, ...data} = spec
  return JSON.stringify(data)
}

async function getConfig(id:string){
  const current=rev
  if(props.merchant)return
  if(!id){
    const config=await http.get<Config>('/api/v1/ops/contests/defaults')
    if (current===rev && contest.value) keepConfig({...config,version:0,signed:{},date:''} as Cup)
    return
  }
  const [spec,all]=await Promise.all([http.get<Cup>('/api/v1/ops/contests/settings',{activityId:id}),http.get<Record<string,{records:number;unfinished:number}>>('/api/v1/ops/contests/summary')])
  if (current!==rev) return
  keepConfig(spec)
  summary.value=all[id]??{records:0,unfinished:0}
}
async function saveSpec(id:string){
  if(!contest.value||!event.value)return
  const {dedicated,size,review,fields,groups,regions,awards,text,rules,pictures,reports,issuer,certEnabled,background,layout,version}=event.value
  keepConfig(await http.post<Cup>('/api/v1/ops/contests/configure',{activityId:id,requestId:requestId(),activityVersion:activity.value?.version??event.value.activityVersion,dedicated:dedicated&&!standard.value,size,review,fields,groups,regions,awards,text,rules,pictures,reports,issuer,certEnabled,background,layout,version}))
}
watch(contest,enabled=>{
  panel.value='basic'
  if (enabled && !loading.value && !event.value) void getConfig('').catch(showError)
})
function goToDesk(){
  if(activity.value&&contest.value&&route.query.panel==='desk')panel.value='desk'
}
watch(()=>route.query.panel,v=>{if(!creating.value&&v==='desk')panel.value='desk'})
function canOpenPanel(value:string|number){
  if(uploading.value){showError(new Error('文件上传中，请稍候'));return false}
  if(value==='desk'&&dirty.value){showError(new Error('请先保存活动信息'));return false}
  return true
}
function choosePanel(value:string|number){
  panel.value=String(value)
}
const switchesAvailable = computed(() => enrollmentSwitchesAvailable(form.priceMode))
const missingText = computed(() => (activity.value?.publishMissing ?? [])
  .filter(key=>!(key==='sessions'&&activity.value?.status==='PUBLISHED'&&event.value?.ended))
  .map((key) => PUBLISH_FIELD_LABELS[key] ?? key).join('、'))
const draftReminder = computed(() => {
  if (!creating.value && activity.value?.status !== 'DRAFT') return ''
  const missing = (['coverUrl', 'enrollmentNotice'] as const)
    .filter(key => !form[key].trim()).map(key => PUBLISH_FIELD_LABELS[key])
  const required = missing.length ? `上线前请补充${missing.join('、')}。` : ''
  const gallery = form.galleryUrls.some(url => url.trim()) ? '' : '图集尚未添加（选填）。'
  return required + gallery + (form.meetingPoint ? '' : '上线前请在地图上确认集合点。')
})

function changeLocationField(field: 'cityCode' | 'venueName' | 'venueAddress', value: string) {
  if (form[field] === value) return
  form[field] = value
  form.meetingPoint = null
}

function applyMeetingPoint(selection: PickedPlace) {
  form.venueName = selection.name
  form.venueAddress = selection.address
  form.meetingPoint = selection.point
}

function remember(id: string, name: string | null): void {
  if (!id || organizerOptions.value.some((option) => option.id === id)) return
  organizerOptions.value = [...organizerOptions.value, { id, name: name ?? `已停用的机构（${id.slice(0, 8)}）` }]
}

function show(next: OpsActivity): void {
  rejectedMissing.value = ''
  activity.value = next
  Object.assign(form, activityFormOf(next))
  remember(next.organizer.organizationId, next.organizer.name)
  if (next.coOrganizer) remember(next.coOrganizer.organizationId, next.coOrganizer.name)
  formRef.value?.clearValidate()
}

let rev=0
async function load(): Promise<void> {
  const n=++rev, id=activityId.value
  busy.value=false;loading.value=true;loadError.value=''
  clearPreviews()
  panel.value='basic';summary.value={records:0,unfinished:0};event.value=undefined
  try {
    activity.value=null
    if (!id)Object.assign(form,emptyActivityForm())
    else {
      const data=await api.detail(id)
      if(n!==rev)return
      show(data)
    }
    if (contest.value) await getConfig(id)
    if(n===rev)goToDesk()
  }catch(failure){if(n===rev)loadError.value=errorMessage(failure)}
  finally{if(n===rev)loading.value=false}
}

async function searchOrganizers(keyword: string): Promise<void> {
  searchingOrganizers.value = true
  try {
    const page = await organizationApi.list({ keyword, type: 'ACTIVITY_ORGANIZER', qualificationStatus: '' }, 1, 20)
    const found = page.items.filter((item) => item.status === 'ACTIVE').map((item) => ({ id: item.organizationId, name: item.name }))
    const kept = organizerOptions.value.filter((option) => option.id === form.organizerId || option.id === form.coOrganizerId)
    organizerOptions.value = [...kept, ...found.filter((item) => !kept.some((option) => option.id === item.id))]
  } catch (failure) {
    showError(failure)
  } finally {
    searchingOrganizers.value = false
  }
}

/** 写操作执行；失败统一提示（上线前缺必填时说清楚缺什么）。 */
async function run(action: () => Promise<OpsActivity>, done: string): Promise<boolean> {
  busy.value = true
  try {
    const next=await action()
    show(next)
    if(contest.value)await refreshContest(next.activityId)
    notifyRecorded(done, '改动记录')
    return true
  } catch (failure) {
    const missing = describeMissing(failure, PUBLISH_FIELD_LABELS)
    rejectedMissing.value = missing ?? ''
    showError(missing ? new Error(missing) : failure)
    return false
  } finally {
    busy.value = false
  }
}

async function save(): Promise<void> {
  if (!formRef.value || busy.value || (!creating.value && !activity.value)) return
  if (uploading.value)return
  if ((creating.value||basicDirty.value) && !(await formRef.value.validate().catch(() => false))) {panel.value='basic';showError(new Error('请检查基本信息里的必填项'));return}
  if(contest.value){
    const e=event.value
    if(!e)return
    if(e.dedicated&&standard.value){showError(new Error('专用报名仅支持免费、无候补且不限年龄的赛事，请先核对报名方式'));return}
    if(!e.awards.length||e.awards.includes('未获奖')){panel.value='cert';showError(new Error('请填写奖项，未获奖为默认选项'));return}
    if(e.reports.some(([t,k,url])=>!k.trim()||(!['图片','视频'].includes(t)?!url.startsWith('https://'):!url))){panel.value='reports';showError(new Error('请补全赛事回顾的标题和内容'));return}
    if(!standard.value&&(!e.size||e.size<1)){panel.value='rules';showError(new Error('请填写参赛人数'));return}
  }
  const current = activity.value
  if (!current) {
    const confirmed = await confirmAction({
      title: '确认新建活动',
      message: `保存后可继续编辑草稿、添加场次。活动上线后才会在 App 展示。${draftReminder.value}`,
      confirmText: '保存草稿',
    })
    if (!confirmed) return
    busy.value = true
    try {
      const created = await api.create(form)
      if(contest.value){
        try{if(event.value)event.value.activityVersion=created.version;await saveSpec(created.activityId)}
        catch(err){
          const pending=event.value!
          await router.replace({name:'activity-detail',params:{activityId:created.activityId}})
          await load()
          event.value=pending
          showError(new Error('草稿已创建，请重新保存赛事配置。'+errorMessage(err)))
          return
        }
      }
      notifyRecorded('新建活动', '改动记录')
      await router.replace({
        name: props.merchant ? 'workbench-activity-detail' : 'activity-detail',
        params: { activityId: created.activityId },
      })
    } catch (failure) {
      showError(failure)
    } finally {
      busy.value = false
    }
    return
  }
  const closing = switchClosingNotes(current, form)
  const confirmed = await confirmAction({
    title: '确认保存活动信息',
    message: [
      current.status === 'PUBLISHED' ? '活动已上线，保存后 App 上立刻显示新的内容。' : '保存后可继续编辑，活动上线后才会在 App 展示。',
      draftReminder.value,
      ...closing,
    ].filter(Boolean).join(' '),
    confirmText: '保存',
  })
  if (!confirmed) return
  busy.value=true
  try{
    if(basicDirty.value)show(await api.update(current.activityId,form,current.version))
    if(settingsDirty.value || (contest.value&&!event.value?.version)) await saveSpec(current.activityId)
    notifyRecorded('保存活动信息','改动记录')
  }catch(err){showError(err)}finally{busy.value=false}
}

async function publish(): Promise<void> {
  const current = activity.value
  if (!current || busy.value) return
  const confirmed = await confirmAction({ title: '确认上线', message: `上线后 App 的“赛事研学”频道能看到“${current.title}”，在售场次可以报名。`, confirmText: '上线' })
  if (confirmed) await run(() => api.publish(current.activityId, current.version), '上线')
}

async function offline(): Promise<void> {
  const current = activity.value
  if (!current || busy.value) return
  const confirmed = await confirmAction({
    title: '确认下线',
    message: '下线后 App 列表和详情都看不到这个活动，不能再报名；已有的报名照常（能取消、退款、核销）。',
    confirmText: '下线',
    danger: true,
  })
  if (confirmed) await run(() => api.offline(current.activityId, current.version), '下线')
}

async function remove(): Promise<void> {
  const current = activity.value
  if (!current || busy.value) return
  const isDraft = current.status === 'DRAFT'
  const confirmed = await confirmAction({
    title: isDraft ? '确认删除草稿' : '确认删除活动',
    message: `删除“${current.title}”后不能恢复。`,
    confirmText: '删除',
    danger: true,
  })
  if (!confirmed) return
  busy.value = true
  try {
    await api.remove(current.activityId, current.version)
    notifyRecorded(isDraft ? '删除草稿' : '删除活动', '改动记录')
    await router.replace({ name: props.merchant ? 'workbench-activities' : 'activities' })
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}

function editSession(session: OpsActivitySession | null): void {
  sessionDialog.session = session
  sessionDialog.open = true
}

async function refreshContest(id:string) {
  if (activityId.value!==id || settingsDirty.value) return
  try {
    const updated=await http.get<Cup>('/api/v1/ops/contests/settings',{activityId:id})
    if(activityId.value===id&&!settingsDirty.value)keepConfig(updated)
  }catch(e){showError(e)}
}
async function sessionSaved(next: OpsActivity): Promise<void> {
  sessionDialog.open = false
  show(next)
  if(contest.value)await refreshContest(next.activityId)
}
async function updateCounts(){
  const id=activityId.value
  const [row,all]=await Promise.all([api.detail(id),http.get<Record<string,{records:number;unfinished:number}>>('/api/v1/ops/contests/summary')])
  if(id===activityId.value){show(row);summary.value=all[id]??{records:0,unfinished:0}}
}

async function toggleSale(session: OpsActivitySession): Promise<void> {
  const current = activity.value
  if (!current || busy.value) return
  const stopping = session.saleStatus === 'ON_SALE'
  const confirmed = await confirmAction({
    title: stopping ? '确认停售' : '确认恢复售卖',
    message: stopping
      ? `停售后 App 上这一场显示“报名截止”，不能再报名；已报名的 ${session.enrolledCount} 人不受影响。`
      : '恢复后这一场又能在 App 上报名。',
    confirmText: stopping ? '停售' : '恢复售卖',
    danger: stopping,
  })
  if (!confirmed) return
  await run(() => stopping
    ? api.stopSale(current.activityId, session.sessionId, session.version)
    : api.resumeSale(current.activityId, session.sessionId, session.version), stopping ? '停售场次' : '恢复售卖')
}

async function removeSession(session: OpsActivitySession): Promise<void> {
  const current = activity.value
  if (!current || busy.value) return
  const confirmed = await confirmAction({ title: '确认删除场次', message: `删除 ${formatDateTime(session.startsAt)} 这一场（没有任何报名、候补或核销记录）。`, confirmText: '删除', danger: true })
  if (confirmed) await run(() => api.removeSession(current.activityId, session.sessionId, session.version), '删除场次')
}

watch(activityId, () => {
  void load()
})

onMounted(() => {
  void load()
  if (!props.merchant) void searchOrganizers('')
})
</script>

<template>
  <PageSection
    :title="creating ? '新建活动' : (activity?.title ?? '活动')"
    :description="creating ? '先存成草稿，再加场次、上线。' : undefined"
    traced
  >
    <template #actions>
      <el-button @click="router.push({ name: merchant ? 'workbench-activities' : 'activities' })">返回列表</el-button>
      <template v-if="activity">
        <el-button v-if="activity.status !== 'PUBLISHED'" type="success" :disabled="dirty" :loading="busy" @click="publish">上线</el-button>
        <el-button v-else type="warning" :disabled="dirty" :loading="busy" @click="offline">下线</el-button>
        <el-button v-if="activity.deletable&&!summary.records" type="danger" plain :disabled="dirty" :loading="busy" @click="remove">
          {{ activity.status === 'DRAFT' ? '删除草稿' : '删除活动' }}
        </el-button>
      </template>
    </template>

    <el-alert v-if="loadError" type="error" :title="loadError" :closable="false" show-icon>
      <el-button size="small" @click="load">重新加载</el-button>
    </el-alert>

    <div v-else v-loading="loading || busy" class="activity-edit">
      <el-alert v-if="dirty && !creating" type="info" title="活动信息有未保存的修改，请先保存再调整上线状态或场次。" :closable="false" />
      <div v-if="activity" class="activity-edit__status">
        <el-tag :type="statusTag(activity.status)">{{ labelOf(ACTIVITY_STATUS_OPTIONS, activity.status) }}</el-tag>
        <span>第一次上线：{{ formatDateTime(activity.firstPublishedAt) }}</span>
        <span>最后修改：{{ formatDateTime(activity.updatedAt) }}</span>
        <el-alert v-if="(rejectedMissing || missingText) && (activity.status !== 'DRAFT' || !dirty)" type="warning" :closable="false" show-icon
                  :title="rejectedMissing || `请补全活动资料：${missingText}`" />
        <el-alert v-if="locked" type="info" :closable="false" show-icon
                  title="已有报名：收费方式、主办机构、城市不能再改；单价改了只影响以后的报名。" />
      </div>

      <el-tabs v-if="contest" class="contest-tabs" :before-leave="canOpenPanel" :model-value="panel" @update:model-value="choosePanel">
        <el-tab-pane label="基本信息与场次" name="basic"/>
        <el-tab-pane label="报名与规则" name="rules"/>
        <el-tab-pane label="奖项与证书" name="cert"/>
        <el-tab-pane label="赛事回顾" name="reports"/>
        <el-tab-pane v-if="activity" label="赛务管理" name="desk"/>
      </el-tabs>
      <TournamentDesk v-if="contest&&activity&&panel==='desk'" :key="activity.activityId" :activity-id="activity.activityId" @changed="updateCounts"/>
      <template v-else-if="contest&&event&&panel!=='basic'">
        <ContestSettings :spec="event" :tab="panel" :standard="standard" :locked="!!summary.records||event.frozen"
           :title="form.title" :organizer="hostName" @uploading="uploading=$event"/>
        <div class="contest-footer"><el-button type="primary" :loading="busy" :disabled="uploading" @click="save">{{creating?'存为草稿':'保存活动信息'}}</el-button>
        <el-button :disabled="uploading" @click="panel='basic'">回到基本信息</el-button></div>
      </template>
      <div v-show="!contest||panel==='basic'">
      <h2 class="activity-edit__heading">活动信息</h2>
      <el-form ref="formRef" :disabled="loading || busy" :model="form" :rules="rules" label-width="110px" class="activity-edit__form">
        <el-form-item label="类型" prop="type">
          <el-radio-group v-model="form.type" :disabled="!!summary.records">
            <el-radio-button v-for="option in ACTIVITY_TYPE_OPTIONS" :key="option.value" :value="option.value">
              {{ option.label }}
            </el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="活动名称" prop="title">
          <el-input v-model="form.title" :maxlength="LIMITS.title" show-word-limit />
        </el-form-item>
        <el-form-item label="一句话介绍" prop="subtitle">
          <el-input v-model="form.subtitle" :maxlength="LIMITS.subtitle" show-word-limit />
        </el-form-item>
        <el-form-item v-if="!merchant" label="主办机构" prop="organizerId">
          <el-select v-model="form.organizerId" filterable remote :remote-method="searchOrganizers"
                     :loading="searchingOrganizers" :disabled="locked" placeholder="搜索活动主办方" style="width: 320px">
            <el-option v-for="option in organizerOptions" :key="option.id" :label="option.name" :value="option.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="!merchant" label="承办机构" prop="coOrganizerId">
          <el-select v-model="form.coOrganizerId" filterable remote clearable :remote-method="searchOrganizers"
                     :loading="searchingOrganizers" placeholder="可不填" style="width: 320px">
            <el-option v-for="option in organizerOptions" :key="option.id" :label="option.name" :value="option.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="城市" prop="cityCode">
          <CityPicker
            :model-value="form.cityCode" @update:model-value="changeLocationField('cityCode', $event)"
            :known-name="activity?.cityName"
            :disabled="locked"
            :clearable="false"
            placeholder="请选择省份 / 城市"
            width="240px"
          />
        </el-form-item>
        <el-form-item label="集合点">
          <MapPointPicker point-label="集合点" :city-code="form.cityCode" :name="form.venueName" :address="form.venueAddress"
                          :point="form.meetingPoint" :merchant="merchant" @confirm="applyMeetingPoint" />
        </el-form-item>
        <el-form-item label="地点名称" prop="venueName">
          <el-input :model-value="form.venueName" @update:model-value="changeLocationField('venueName', $event)" :maxlength="LIMITS.venueName" show-word-limit />
        </el-form-item>
        <el-form-item label="详细地址" prop="venueAddress">
          <el-input :model-value="form.venueAddress" @update:model-value="changeLocationField('venueAddress', $event)" :maxlength="LIMITS.venueAddress" show-word-limit />
        </el-form-item>
        <el-form-item label="到达说明">
          <el-input v-model="form.arrivalNote" maxlength="240" show-word-limit placeholder="选填，例如从南门进入，在一楼大厅集合" />
        </el-form-item>
        <el-form-item label="时间说明" prop="scheduleNote">
          <el-input v-model="form.scheduleNote" :maxlength="LIMITS.scheduleNote" show-word-limit
                    placeholder="比如“每周六上午”，可不填" />
        </el-form-item>
        <el-form-item label="收费方式" prop="priceMode">
          <el-radio-group v-model="form.priceMode" :disabled="locked">
            <el-radio v-for="option in PRICE_MODE_OPTIONS" :key="option.value" :value="option.value">
              {{ option.label }}
            </el-radio>
          </el-radio-group>
          <div class="activity-edit__hint">{{ PRICE_MODE_OPTIONS.find((option) => option.value === form.priceMode)?.hint }}</div>
        </el-form-item>
        <el-form-item v-if="form.priceMode === 'PER_PERSON'" label="单价（元/人）" prop="priceYuan">
          <el-input v-model="form.priceYuan" style="width: 160px" placeholder="比如 120" />
        </el-form-item>
        <el-form-item v-if="contest&&standard" label="参赛方式">
          <div>常规报名 · 由机构核销</div>
          <div class="activity-edit__hint">收费、询价、候补或限制年龄的赛事沿用活动原有流程，可在赛务管理中补录获奖名单。免费、无候补且不限年龄时，可使用赛事报名表和现场签到。</div>
        </el-form-item>
        <el-form-item v-if="contest&&!standard&&event" label="参赛方式">
          <el-switch v-model="event.dedicated" :disabled="!event.canChoose" active-text="启用赛事专用报名" />
          <span v-if="!event.dedicated" class="activity-edit__hint">沿用活动报名与机构核销，首次上线后锁定报名方式。</span>
          <template v-else>
          {{event?.size&&event.size>1?'每队 '+event.size+' 人':'个人报名'}}　
          <el-button link type="primary" @click="panel='rules'">设置报名与规则</el-button></template>
        </el-form-item>
        <el-form-item label="候补">
          <el-switch v-model="form.waitlistAllowed" :disabled="!switchesAvailable||!!summary.unfinished" active-text="允许候补" />
          <div class="activity-edit__hint">
            {{ switchesAvailable
              ? '场次满员后 App 上能排候补（一条 1–10 人）；有名额放回来时按排队顺序转正，转正后 15 分钟内确认或付款。'
              : '询价活动不能在线报名，不能候补。' }}
            <template v-if="activity && activity.activeWaitlistCount > 0">
              现在有 {{ activity.activeWaitlistCount }} 条候补在排队或待确认，关掉候补后它们照常转正。
            </template>
          </div>
        </el-form-item>
        <el-form-item v-if="!contest||standard||!event?.dedicated" label="团队报名">
          <el-switch v-model="form.teamEnrollmentAllowed" :disabled="!switchesAvailable" active-text="允许团队报名" />
          <div class="activity-edit__hint">
            {{ switchesAvailable
              ? '领队代报 2–20 人，一张团队报名单、一人一码；名额不够不能候补。关掉后已有的团队报名照常。'
              : '询价活动不能在线报名，不能团队报名。' }}
          </div>
        </el-form-item>
        <el-form-item label="年龄" prop="maxAge">
          <el-input-number v-model="form.minAge" :disabled="!!summary.unfinished" :min="0" :max="LIMITS.age" :value-on-clear="null" placeholder="不限" />
          <span class="activity-edit__to">至</span>
          <el-input-number v-model="form.maxAge" :disabled="!!summary.unfinished" :min="0" :max="LIMITS.age" :value-on-clear="null" placeholder="不限" />
          <span class="activity-edit__to">岁</span>
        </el-form-item>
        <el-form-item label="封面" prop="coverUrl">
          <MediaField v-model="form.coverUrl" />
        </el-form-item>
        <el-form-item label="图集">
          <MediaListField v-model="form.galleryUrls" :max="LIMITS.gallery" />
        </el-form-item>
        <el-form-item label="参与条件" prop="eligibilityNote">
          <el-input v-model="form.eligibilityNote" :maxlength="LIMITS.shortNote" show-word-limit />
        </el-form-item>
        <el-form-item label="名额说明" prop="seatNote">
          <el-input v-model="form.seatNote" :maxlength="LIMITS.shortNote" show-word-limit placeholder="比如“陪同家长不用报名”" />
        </el-form-item>
        <el-form-item label="退改说明" prop="refundNote">
          <el-input v-model="form.refundNote" type="textarea" :rows="3" :maxlength="LIMITS.refundNote" show-word-limit />
        </el-form-item>
        <el-form-item label="报名须知" prop="enrollmentNotice">
          <el-input v-model="form.enrollmentNotice" type="textarea" :rows="5" :maxlength="LIMITS.enrollmentNotice"
                    show-word-limit placeholder="App 报名页“报名须知”，一行一段" />
        </el-form-item>
        <el-form-item>
          <p v-if="draftReminder" class="activity-edit__hint" aria-live="polite">{{ draftReminder }}</p>
          <el-button type="primary" :loading="busy" @click="save">{{ creating ? '存为草稿' : '保存活动信息' }}</el-button>
        </el-form-item>
      </el-form>

      <template v-if="activity">
        <div class="activity-edit__row">
          <h2 class="activity-edit__heading">场次</h2>
          <el-button type="primary" plain size="small" :disabled="dirty" @click="editSession(null)">新增场次</el-button>
        </div>
        <el-table :data="activity.sessions" row-key="sessionId" border size="small" empty-text="还没有场次">
          <el-table-column label="开始" width="140">
            <template #default="{ row }">{{ formatDateTime((row as OpsActivitySession).startsAt) }}</template>
          </el-table-column>
          <el-table-column label="名称" min-width="100">
            <template #default="{ row }">{{ (row as OpsActivitySession).label ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="报名截止" width="140">
            <template #default="{ row }">{{ formatDateTime((row as OpsActivitySession).enrollmentClosesAt) }}</template>
          </el-table-column>
          <el-table-column label="已报名 / 名额" width="110">
            <template #default="{ row }">
              {{ (row as OpsActivitySession).enrolledCount }} / {{ (row as OpsActivitySession).capacity }}
            </template>
          </el-table-column>
          <el-table-column label="状态" width="90">
            <template #default="{ row }">
              <el-tag :type="sessionState(row as OpsActivitySession).tag">{{ sessionState(row as OpsActivitySession).label }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" min-width="220">
            <template #default="{ row }">
              <el-button link type="primary" :disabled="dirty || (row as OpsActivitySession).started || (row as OpsActivitySession).cancelled"
                         @click="editSession(row as OpsActivitySession)">修改</el-button>
              <el-button v-if="!(row as OpsActivitySession).cancelled" link
                         :type="(row as OpsActivitySession).saleStatus === 'ON_SALE' ? 'danger' : 'success'"
                         :disabled="dirty || (row as OpsActivitySession).saleStatus === 'STOPPED' && (row as OpsActivitySession).started"
                         @click="toggleSale(row as OpsActivitySession)">
                {{ (row as OpsActivitySession).saleStatus === 'ON_SALE' ? '停售' : '恢复售卖' }}
              </el-button>
              <el-tooltip :disabled="!(row as OpsActivitySession).hasEnrollments" content="有过报名单的场次不能删，只能停售">
                <span>
                  <el-button link type="danger" :disabled="dirty || !!row.enrolledCount || (row as OpsActivitySession).hasEnrollments"
                             @click="removeSession(row as OpsActivitySession)">删除</el-button>
                </span>
              </el-tooltip>
            </template>
          </el-table-column>
        </el-table>
      </template>
      </div>
    </div>
  </PageSection>

  <SessionDialog
    v-if="activity"
    :api="api"
    :activity-id="activity.activityId"
    :open="sessionDialog.open"
    :session="sessionDialog.session"
    @close="sessionDialog.open = false"
    @saved="sessionSaved"
  />
</template>

<style scoped>
.contest-tabs :deep(.el-tabs__header){margin:0}
.contest-footer{position:sticky;bottom:0;background:#fff;border-top:1px solid #edf0f6;padding:12px 0;z-index:4}

.activity-edit {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.activity-edit__status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  font-size: 13px;
  color: var(--admin-text-secondary);
}

.activity-edit__heading {
  margin: 12px 0 4px;
  font-size: 16px;
  font-weight: 700;
  color: var(--admin-text);
}

.activity-edit__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.activity-edit__form {
  max-width: 820px;
}

.activity-edit__hint {
  width: 100%;
  font-size: 12px;
  line-height: 18px;
  color: var(--admin-text-secondary);
}

.activity-edit__to {
  margin: 0 8px;
}
</style>
