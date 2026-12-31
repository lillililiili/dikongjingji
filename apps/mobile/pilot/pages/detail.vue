<script setup lang="ts">
import CrewPanel from '../../src/features/circle/CrewPanel.vue'
import { CREW_PREVIEW_ENABLED } from '../../src/features/circle/application/circle-preview'
import { canProceed, type Crew } from '../../src/features/circle/crew'
import { onLoad, onShow, onHide, onUnload, onPullDownRefresh } from '@dcloudio/uni-app'
import { computed, nextTick, ref } from 'vue'
import LineIcon from '../../src/shared/ui/LineIcon.vue'
import {
  confirmPilotAction,
  detailUrl,
  formatPilotDate,
  formatPilotSchedule,
  getContact,
  getTask,
  handlePilotError,
  requirePilotLogin,
  parseTaskSource,
  startWaitReason,
  statusLabels,
  taskSourceLabel,
  taskCommands,
  PILOT_TASK_CHANGED,
} from '../../src/features/pilot/pilot-api'
import type { PilotTask, PilotTaskSource } from '../../src/features/pilot/pilot-api'
const id = ref(''),
  source = ref<PilotTaskSource | null>(null),
  task = ref<PilotTask | null>(null),
  error = ref(''),
  notice = ref('')
const loading = ref(false),
  submitting = ref(false),
  contactBusy = ref(false)
const form = ref<'' | 'start' | 'progress'>(''),
  device = ref(''),
  message = ref(''),
  mobile = ref(''),
  arrived = ref(false)
const send = taskCommands()
const schedule = computed(() => formatPilotSchedule(task.value))
const isFlight = computed(() => task.value?.source === 'PRO_SERVICE')
const goToMyTasks = () => uni.switchTab({ url: '/pages/tasks' })
const firstAction = ref<'' | 'start' | 'progress'>('')
const assigned = ref<Crew[] | undefined>(CREW_PREVIEW_ENABLED ? undefined : [])
const waiting = computed(() => !assigned.value || !canProceed(assigned.value))
const assignmentRefresh = ref(0)
function applyCrew(rows: Crew[] | undefined) {
  assigned.value = rows
  if (rows && waiting.value && form.value === 'start') {
    form.value = ''
    notice.value = '请等待主飞手安排确认后再开工。'
  }
  if (rows && firstAction.value === 'start') {
    firstAction.value = ''
    if (!waiting.value && task.value?.canStart) startForm('start')
  }
}
const stages = ['待接单', '待开工', '进行中', '现场完成']
const phase = computed(() => task.value ? ['AVAILABLE', 'PENDING', 'IN_PROGRESS', 'COMPLETED'].indexOf(task.value.status) : -1)
let revision = 0
function refreshChangedTask(target: string) {
  if (source.value && target === detailUrl(id.value, source.value)) void load(true)
}
onLoad((q) => {
  id.value = String(q?.id ?? '')
  source.value = parseTaskSource(q?.source)
  if (q?.form === 'start' || q?.form === 'progress') firstAction.value = q.form
})
onShow(() => {
  uni.$off(PILOT_TASK_CHANGED, refreshChangedTask)
  uni.$on(PILOT_TASK_CHANGED, refreshChangedTask)
  void load()
})
function hidePrivate() {
  uni.$off(PILOT_TASK_CHANGED, refreshChangedTask)
  ++revision
  mobile.value = ''
  notice.value = ''
  task.value = null
  form.value = ''
  device.value = ''
  message.value = ''
  arrived.value = false
}
onHide(hidePrivate)
onUnload(hidePrivate)
onPullDownRefresh(() => {
  if (submitting.value || contactBusy.value) uni.stopPullDownRefresh()
  else void load(true)
})
async function load(keepForm = false) {
  if (!requirePilotLogin()) return
  const current = ++revision
  const draft = keepForm && form.value
  if (keepForm) notice.value = ''
  if (!draft) {
    task.value = null
    form.value = ''
  }
  mobile.value = ''
  error.value = ''
  loading.value = true
  try {
    if (!id.value) throw new Error('缺少任务编号')
    if (!source.value) throw new Error('无法识别任务来源')
    const fresh = await getTask(id.value, source.value)
    if (current !== revision) return
    task.value = fresh
    if (CREW_PREVIEW_ENABLED && fresh.status === 'PENDING') {
      assigned.value = undefined
      assignmentRefresh.value++
    }
    if (firstAction.value && !(firstAction.value === 'start' && fresh.status === 'PENDING' && waiting.value)) {
      const intent = firstAction.value
      firstAction.value = ''
      if (intent === 'start' ? fresh.canStart && fresh.status === 'PENDING' : fresh.status === 'IN_PROGRESS') startForm(intent)
      else notice.value = '任务安排已更新，请核对当前状态。'
    }
    if (draft) {
      const usable = draft === 'start' ? fresh.canStart && fresh.status === 'PENDING' : fresh.status === 'IN_PROGRESS'
      if (!usable) form.value = ''
      notice.value = usable ? '' : '任务状态已更新，请核对当前安排。'
    }
  } catch (e) {
    if (current !== revision) return
    const reason = handlePilotError(e)
    const status = e && typeof e === 'object' && 'status' in e ? Number(e.status) : 0
    if (draft && (!status || status >= 500)) notice.value = reason
    else {
      task.value = null
      form.value = ''
      error.value = reason
    }
  } finally {
    if (current === revision) {
      loading.value = false
      uni.stopPullDownRefresh()
    }
  }
}
async function reveal() {
  if (contactBusy.value || task.value?.source !== 'INSPECTION' || !task.value.contactMobileMasked) return
  contactBusy.value = true
  const current = revision
  try {
    if (
      !(await confirmPilotAction('查看现场电话', '此次查看会记录在服务单中。')) ||
      current !== revision
    )
      return
    const result = await getContact(id.value)
    if (current === revision) mobile.value = result.contactMobile
  } catch (e) {
    if (current === revision) {
      notice.value = handlePilotError(e)
      await load()
    }
  } finally {
    contactBusy.value = false
  }
}
function startForm(mode: 'start' | 'progress') {
  if (mode === 'start' && waiting.value) return
  notice.value = ''
  form.value = mode
  arrived.value = false
  device.value = task.value?.deviceName || ''
  message.value = ''
  void nextTick(() => uni.pageScrollTo({ scrollTop: 0, duration: 0 }))
}
async function act(action: 'claim' | 'release' | 'start' | 'progress' | 'finish') {
  const t = task.value
  if (!t || submitting.value || loading.value) return
  if (action === 'start' && waiting.value) return
  if (action === 'release' && assigned.value?.length !== 0) return
  if (action === 'start' && (!device.value.trim() || !arrived.value)) {
    notice.value = '请填写设备并确认已到场'
    return
  }
  if (action === 'progress' && !message.value.trim()) {
    notice.value = '请填写本次现场进展'
    return
  }
  submitting.value = true
  notice.value = ''
  let sent = false
  const current = revision
  try {
    if (
      action === 'release' &&
      !(await confirmPilotAction('确认放弃任务？', t.plannedStartAt
        ? '任务将回到机构大厅，详细地址和联系方式将收起。'
        : '任务将交回服务商，待确认具体开工时间后重新开放接单。详细地址和联系方式将收起。'))
    )
      return
    if (
      action === 'finish' &&
      !(await confirmPilotAction(isFlight.value ? '飞行作业已完成？' : '现场巡检已完成？',
        isFlight.value ? '提交后由服务商操作员交付服务成果。' : '提交后由服务商操作员交付报告。'))
    )
      return
    if (current !== revision) return
    sent = true
    if (action === 'claim' || action === 'release') await send(t, action)
    if (action === 'start')
      await send(t, 'progress-events', {
        eventCode: 'SERVICE_STARTED',
        message: '飞手已确认到场开工',
        deviceName: device.value.trim(),
      })
    if (action === 'progress')
      await send(t, 'progress-events', { eventCode: 'SERVICE_PROGRESS', message: message.value.trim() })
    if (action === 'finish')
      await send(t, 'progress-events', { eventCode: 'SERVICE_COMPLETED', message: isFlight.value ? '飞行作业已完成' : '现场巡检已完成' })
    if (current !== revision) {
      uni.$emit(PILOT_TASK_CHANGED, detailUrl(t.visitId, t.source))
      return
    }
    uni.showToast({
      title: {
        claim: '已接单',
        release: '任务已放弃',
        start: '已开工',
        progress: '进度已记录',
        finish: '现场已完成',
      }[action],
      icon: 'none',
    })
    if (action === 'release') {
      hidePrivate()
      uni.switchTab({ url: '/pages/hall' })
      return
    }
    await load()
  } catch (e) {
    if (current === revision) {
      notice.value = handlePilotError(e)
      if (
        sent &&
        e &&
        typeof e === 'object' &&
        'status' in e &&
        [403, 404, 409, 412].includes(Number(e.status))
      )
        await load()
    } else if (sent) uni.$emit(PILOT_TASK_CHANGED, detailUrl(t.visitId, t.source))
  } finally {
    submitting.value = false
  }
}
</script>
<template>
  <view class="work job" :class="{ 'has-dock': task && !form && task.status !== 'COMPLETED' }">
    <view v-if="loading && !task" class="empty" role="status">正在读取任务…</view>
    <view v-else-if="error" class="card state-panel">
      <LineIcon name="alert" :size="30" color="#A7482D" />
      <text class="error" role="alert">{{ error }}</text>
      <button role="button" tabindex="0" class="primary" @click="notice = ''; load()">重新加载</button>
      <button role="button" tabindex="0" class="link" @click="goToMyTasks">我的任务</button>
    </view>
    <template v-else-if="task">
      <view class="job-header">
        <view class="header-meta">
          <text class="visit">{{ taskSourceLabel(task) }}</text>
          <text class="state" :class="'state-' + task.status">{{ statusLabels[task.status] }}</text>
        </view>
        <text class="service">{{ task.serviceName }}</text>
        <view class="schedule">
          <view class="clock-icon"><LineIcon name="clock" :size="21" color="#a1fae7" /></view>
          <view>
            <text class="caption">计划开工</text>
            <view class="when">
              <text class="hour">{{ schedule.primary }}</text>
              <text v-if="schedule.secondary" class="date">{{ schedule.secondary }}</text>
            </view>
          </view>
        </view>
      </view>

      <view class="steps" aria-label="作业状态">
        <view v-for="(label, n) in stages" :key="label" class="step" :class="{ active:n === phase, done:n < phase }">
          <view class="track" /><text>{{ label }}</text>
        </view>
      </view>
      <CrewPanel v-if="CREW_PREVIEW_ENABLED && task.status === 'PENDING'"
        :task-id="id" :refresh="assignmentRefresh" @state="applyCrew" />
      <view v-if="form" class="card sheet form-sheet">
        <template v-if="form === 'start'">
          <text class="section-title">开工确认</text>
          <text class="small">核对现场地址和本次使用的无人机，再确认开工。</text>
          <view v-if="task.siteAddress" class="start-place">{{ task.siteAddress }}</view>
          <label class="label" for="equipment">本次作业设备</label>
          <input id="equipment" v-model="device" class="field" maxlength="100"
            placeholder="填写设备型号或编号" confirm-type="done" />
          <checkbox-group @change="arrived = $event.detail.value.includes('arrived')">
            <label class="arrival" role="checkbox" tabindex="0" :aria-checked="arrived">
              <checkbox value="arrived" :checked="arrived" color="#006f68" aria-hidden="true" tabindex="-1" />
              <text>我已到达作业现场并核对设备</text>
            </label>
          </checkbox-group>
        </template>
        <template v-else>
          <label for="progress" class="section-title">现场进展</label>
          <textarea id="progress" v-model="message" class="area" maxlength="300"
            placeholder="记录作业区域、已完成项目和需跟进的事项" />
          <text class="word-count">{{ message.length }} / 300</text>
        </template>
        <text v-if="notice" role="alert" class="error">{{ notice }}</text>
        <view class="form-actions">
          <button role="button" tabindex="0" class="secondary" :disabled="submitting || loading" @click="form = ''; notice = ''">
            返回详情
          </button>
          <button v-if="form === 'start'" role="button" tabindex="0" class="primary"
            :disabled="loading || submitting || !device.trim() || !arrived" @click="act('start')">确认开工</button>
          <button v-else role="button" tabindex="0" class="primary"
            :disabled="loading || submitting || !message.trim()" @click="act('progress')">提交进度</button>
        </view>
      </view>

      <template v-else>
        <view class="card sheet">
          <view class="site">
            <view class="pin-icon"><LineIcon name="pin" :size="22" color="#006f68" /></view>
            <view class="site-text">
              <text class="minor">{{ task.status === 'AVAILABLE' ? '作业区域' : '作业地点' }}</text>
              <text class="address">{{ task.status === 'AVAILABLE' ? (task.areaName || '待确认') : (task.siteAddress || '尚未填写详细地址') }}</text>
              <text v-if="task.status !== 'AVAILABLE' && task.areaName" class="minor">{{ task.areaName }}</text>
            </view>
          </view>
          <view v-if="task.status === 'AVAILABLE'" class="lock-note">
            <LineIcon name="lock" :size="15" color="#52696D" />
            <view>
              <text>接单后可查看详细地址、现场联系人和交付要求。</text>
              <view v-if="isFlight && task.orderStatus === 'AWAITING_START'">
                当前可接单，整张服务订单开工后即可开始作业。
              </view>
            </view>
          </view>
          <template v-else>
            <view v-if="task.contactName || task.contactMobileMasked" class="fact contact">
              <view class="site-text">
                <text class="minor">现场联系人</text>
                <view class="person">
                  <text v-if="task.contactName">{{ task.contactName }}</text>
                  <text v-if="!isFlight && (mobile || task.contactMobileMasked)" class="digits">{{ mobile || task.contactMobileMasked }}</text>
                </view>
              </view>
              <button v-if="!isFlight && task.contactMobileMasked && !mobile" role="button" tabindex="0"
                class="link contact-action" :disabled="contactBusy" @click="reveal">
                <LineIcon name="phone" :size="16" color="#006f68" /><text>查看电话</text>
              </button>
            </view>
            <view v-if="task.deviceName" class="fact">
              <text class="minor">作业设备</text>
              <text class="fact-value">{{ task.deviceName }}</text>
            </view>
          </template>
        </view>

        <view v-if="task.inspectionItems?.length || (task.status !== 'AVAILABLE' && task.deliverables?.length)" class="card sheet">
          <view v-if="task.inspectionItems?.length">
            <text class="section-title">{{ isFlight ? '作业项目' : '巡检项目' }}</text>
            <view class="items">
              <text v-for="item in task.inspectionItems" :key="item" class="item">{{ item }}</text>
            </view>
          </view>
          <view v-if="task.status !== 'AVAILABLE' && task.deliverables?.length" :class="{ fact: task.inspectionItems?.length }">
            <text class="section-title">交付要求</text>
            <view v-for="item in task.deliverables" :key="item" class="deliverable">
              <LineIcon name="doc" :size="16" color="#52696D" />
              <text>{{ item }}</text>
            </view>
          </view>
        </view>

        <view v-if="task.status !== 'AVAILABLE' && task.progress?.length" class="card sheet">
          <text class="section-title">作业记录</text>
          <view class="timeline">
            <view v-for="event in task.progress" :key="event.occurredAt + event.eventCode + event.message" class="log">
              <text class="minor digits">{{ formatPilotDate(event.occurredAt) }}</text>
              <view class="event-message">{{ event.message }}</view>
            </view>
          </view>
        </view>
        <view v-if="task.status === 'COMPLETED'" class="outcome">
          <LineIcon name="check" :size="18" color="#006f68" />
          <text>{{ isFlight ? '飞行作业已完成，服务成果由服务商操作员交付。' : '现场巡检已完成，报告由服务商操作员交付。' }}</text>
        </view>
        <view v-if="task.status === 'PENDING' && (!task.canStart || !task.canRelease)" class="instructions small">
          <text v-if="!task.canStart">{{ startWaitReason(task) }}</text>
          <text v-if="!task.canRelease && assigned?.length===0">如需退回任务，请联系服务商操作员。</text>
        </view>
        <view v-if="task.status !== 'COMPLETED'" class="job-dock">
          <view v-if="notice" class="error dock-error" role="alert">{{ notice }}</view>
          <button v-if="task.status === 'AVAILABLE'" role="button" tabindex="0" class="primary"
            :disabled="submitting" @click="act('claim')">抢单</button>
          <template v-else-if="task.status === 'PENDING'">
            <button v-if="task.canRelease && assigned?.length===0" role="button" tabindex="0" class="secondary"
              :disabled="submitting" @click="act('release')">放弃任务</button>
            <button role="button" tabindex="0" class="primary"
              :disabled="submitting || waiting || !task.canStart" :aria-disabled="submitting || waiting || !task.canStart"
              @click="startForm('start')">开工</button>
          </template>
          <template v-else-if="task.status === 'IN_PROGRESS'">
            <button role="button" tabindex="0" class="secondary"
              :disabled="submitting" @click="act('finish')">现场完成</button>
            <button role="button" tabindex="0" class="primary"
              :disabled="submitting" @click="startForm('progress')">记录进度</button>
          </template>
        </view>
        <view v-else-if="notice" class="error" role="alert">{{ notice }}</view>
      </template>
    </template>
    <view v-if="notice && !task" class="error" role="alert">{{ notice }}</view>
  </view>
</template>
<style scoped>
.job { overflow-wrap: anywhere; }
.steps { display:flex; margin:15px 0 19px; }
.step { flex:1; text-align:center; font-size:12px; color:var(--pilot-muted); }
.track { position:relative; height:3px; background:#c7d6d4; margin-bottom:9px; }
.track::after { content:""; position:absolute; top:-3px; left:calc(50% - 5px); width:9px; height:9px; border-radius:50%; background:#9bb4b1; }
.step.active { color:var(--pilot-brand); font-weight:700; }
.step.done { color: var(--pilot-brand); }
.step.active .track::after { background:var(--pilot-brand); box-shadow:0 0 0 3px #9ee0d5; }
.step.active .track { background:linear-gradient(90deg,var(--pilot-brand) 50%,#c7d6d4 50%); }
.step.done .track, .step.done .track::after { background:var(--pilot-brand); }
.steps .step:first-child .track { clip-path:inset(-6px 0 -6px 41%); }
.steps .step:last-child .track { clip-path:inset(-6px 41% -6px 0); }
.start-place { font-size:14px; padding:10px; margin-top:10px; line-height:1.6; background:#f1f6f5; border-radius:6px; }
.has-dock { padding-bottom: calc(100px + env(safe-area-inset-bottom)); }
.job-header {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border-radius: 14px;
  background: var(--pilot-deep);
  color: white;
  padding: 18px 20px;
  margin-bottom: 22px;
}
.job-header::before, .job-header::after {
  content: '';
  position: absolute;
  z-index: -1;
  border: 1px solid #9ae7d825;
  border-radius: 50%;
  width: 200px;
  height: 200px;
  bottom: -151px;
  right: -24px;
  pointer-events: none;
}
.job-header::after { width: 250px; height: 250px; bottom: -177px; right: -49px; }
.header-meta, .schedule, .site, .person, .deliverable, .outcome, .lock-note, .form-actions, .job-dock {
  display: flex;
  align-items: center;
  gap: 8px;
}
.header-meta { justify-content: space-between; }
.visit { color: #e4f6f3; font-size: 14px; font-weight: 600; }
.state {
  background: #dfefed;
  color: #164845;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 700;
  padding: 4px 9px;
}
.state-AVAILABLE { background: #c2f4e4; color: #0a5a43; }
.state-PENDING { background: #ffecbf; color: #684309; }
.state-IN_PROGRESS { background: #abe9ff; color: #144764; }
.service { display: block; margin: 10px 0 16px; font-size: 24px; line-height: 1.35; font-weight: 750; text-wrap: balance; }
.schedule { align-items: center; gap: 11px; padding-top: 13px; border-top: 1px solid #ffffff30; }
.clock-icon, .pin-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 37px;
  height: 37px;
  border-radius: 12px;
}
.clock-icon { background: #135756; }
.caption { display: block; color: #c7e6e1; font-size: 12px; }
.when { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.hour { font-size: 28px; font-weight: 700; line-height: 1.25; font-variant-numeric: tabular-nums; }
.date { color: #ebf9f7; font-size: 14px; font-variant-numeric: tabular-nums; }
.sheet { padding: 16px; }
.site { align-items: flex-start; gap: 12px; }
.pin-icon { background: var(--pilot-soft); }
.site-text { min-width: 0; }
.minor { display: block; color: var(--pilot-muted); font-size: 13px; line-height: 1.5; }
.address, .fact-value { display: block; font-weight: 650; line-height: 1.5; }
.address { font-size: 18px; margin: 2px 0; }
.fact { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--pilot-line); }
.contact { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.person { flex-wrap: wrap; gap: 4px 9px; margin-top: 3px; font-weight: 600; }
.digits, .word-count { font-variant-numeric: tabular-nums; }
.contact-action { flex: none; gap: 4px; padding-inline: 5px; }
.lock-note, .outcome { align-items: flex-start; font-size: 13px; line-height: 1.6; color: var(--pilot-muted); }
.lock-note { padding-top: 12px; margin-top: 12px; border-top: 1px dashed var(--pilot-line); }
.lock-note .line-icon, .outcome .line-icon, .deliverable .line-icon { margin-top: 3px; }
.section-title { display: block; font-size: 17px; font-weight: 700; }
.items { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 12px; }
.item { padding: 5px 10px; border-radius: 6px; background: var(--pilot-soft); font-size: 14px; color: #11584f; }
.deliverable { align-items: flex-start; margin-top: 9px; font-size: 15px; line-height: 1.55; }
.timeline { margin-top: 16px; }
.log { position: relative; padding: 0 0 16px 20px; }
.log:last-child { padding-bottom: 0; }
.log::before, .log::after { content: ''; position: absolute; }
.log::before { top: 6px; left: 2px; width: 8px; height: 8px; border-radius: 50%; background: #86b7ac; }
.log:last-child::before { background: var(--pilot-brand); }
.log:not(:last-child)::after { top: 15px; left: 5px; bottom: -5px; border-left: 2px solid var(--pilot-line); }
.event-message { white-space: pre-line; font-size: 15px; line-height: 1.55; }
.outcome { color: #0e5849; padding: 13px 15px; background: var(--pilot-soft); border-radius: 12px; }
.instructions { display: flex; flex-direction: column; gap: 4px; margin: 10px 3px; }
.form-sheet .area { margin-top: 14px; }
.form-sheet .label { margin-top: 16px; }
.arrival { display: flex; align-items: center; gap: 6px; min-height: 50px; margin: 5px 0; font-size: 15px; }
.word-count { display: block; text-align: right; color: var(--pilot-muted); font-size: 13px; margin: 5px 0 14px; }
.form-actions { margin-top: 10px; }
.job-dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--window-bottom, 0px);
  z-index: 4;
  box-sizing: border-box;
  max-width: 620px;
  margin: auto;
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  background: white;
  border-top: 1px solid var(--pilot-line);
  flex-wrap: wrap;
}
.dock-error { flex-basis: 100%; margin: 0; }
.job-dock .primary, .form-actions .primary { flex: 2; min-height: 48px; }
.job-dock .secondary, .form-actions .secondary { flex: 1; min-width: 100px; min-height: 48px; white-space: nowrap; }
.arrival:focus-visible { outline: 2px solid var(--pilot-brand); outline-offset: 2px; border-radius: 6px; }
.contact-action::after, .job-dock button::after, .form-actions button::after { border: 0; }
@media (max-width: 350px) {
  .service { font-size: 21px; }
  .job-header { padding: 16px; }
  .state { font-size: 12px; padding-inline: 6px; }
  .job-dock { padding-inline: 12px; }
}
.state-panel { display: flex; flex-direction: column; align-items: center; gap: 8px; }
</style>
