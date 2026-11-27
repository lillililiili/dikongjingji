<script setup lang="ts">
import { onLoad, onShow, onHide, onUnload, onPullDownRefresh } from '@dcloudio/uni-app'
import { ref } from 'vue'
import {
  confirmPilotAction,
  formatPilotDate,
  getContact,
  getTask,
  handlePilotError,
  requirePilotLogin,
  statusLabels,
  taskCommands,
} from '../../src/features/pilot/pilot-api'
import type { PilotTask } from '../../src/features/pilot/pilot-api'
const id = ref(''),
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
const goToMyTasks = () => uni.switchTab({ url: '/pages/tasks' })
let revision = 0
onLoad((q) => {
  id.value = String(q?.id ?? '')
})
onShow(() => {
  void load()
})
function hidePrivate() {
  ++revision
  mobile.value = ''
  task.value = null
  form.value = ''
  device.value = ''
  message.value = ''
  arrived.value = false
}
onHide(hidePrivate)
onUnload(hidePrivate)
onPullDownRefresh(() => void load())
async function load() {
  if (!requirePilotLogin()) return
  const current = ++revision
  task.value = null
  mobile.value = ''
  form.value = ''
  error.value = ''
  loading.value = true
  try {
    if (!id.value) throw new Error('缺少任务编号')
    const fresh = await getTask(id.value)
    if (current === revision) task.value = fresh
  } catch (e) {
    if (current === revision) error.value = handlePilotError(e)
  } finally {
    if (current === revision) loading.value = false
    uni.stopPullDownRefresh()
  }
}
async function reveal() {
  if (contactBusy.value || !task.value) return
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
  notice.value = ''
  form.value = mode
  arrived.value = false
  device.value = task.value?.deviceName || ''
  message.value = ''
}
async function act(action: 'claim' | 'release' | 'start' | 'progress' | 'finish') {
  const t = task.value
  if (!t || submitting.value) return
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
      !(await confirmPilotAction('确认放弃任务？', '任务将回到机构大厅，详细地址和联系方式将收起。'))
    )
      return
    if (
      action === 'finish' &&
      !(await confirmPilotAction('现场巡检已完成？', '提交后由服务商操作员交付报告。'))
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
      await send(t, 'progress-events', { eventCode: 'SERVICE_COMPLETED', message: '现场巡检已完成' })
    if (current !== revision) return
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
    }
  } finally {
    submitting.value = false
  }
}
</script>
<template>
  <view class="work">
    <view v-if="loading" class="empty">正在读取任务…</view>
    <view v-if="error" class="notice">
      <text class="error">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load">重新加载</button>
      <button role="button" tabindex="0" class="link" @click="goToMyTasks">我的任务</button>
    </view>
    <view v-if="task">
      <view class="card">
        <view class="between">
          <text class="small">第 {{ task.visitNo }} 次巡检</text>
          <text class="chip">{{ statusLabels[task.status] }}</text>
        </view>
        <text class="title">{{ task.serviceName }}</text>
        <view class="time">{{ formatPilotDate(task.plannedStartAt) }}</view>
        <text v-if="task.areaName" class="label">作业区域 · {{ task.areaName }}</text>
      </view>
      <view v-if="task.inspectionItems?.length" class="card">
        <text class="label">巡检项目</text>
        <view class="chips">
          <text v-for="item in task.inspectionItems" :key="item" class="chip">{{ item }}</text>
        </view>
      </view>
      <view v-if="task.status === 'AVAILABLE'" class="notice small">
        接单后可查看交付要求、详细地址和现场联系人。
      </view>
      <template v-else>
        <view class="card">
          <text class="label">作业地点</text>
          <view class="srmsg">{{ task.siteAddress || '尚未填写详细地址' }}</view>
          <template v-if="task.contactName || task.contactMobileMasked">
            <text class="label">现场联系人</text>
            <view class="between">
              <text>{{ task.contactName }} {{ mobile || task.contactMobileMasked }}</text>
              <button
                role="button"
                tabindex="0"
                v-if="task.contactMobileMasked && !mobile"
                :disabled="contactBusy"
                class="link"
                @click="reveal"
              >
                查看电话
              </button>
            </view>
          </template>
          <template v-if="task.deviceName">
            <text class="label">作业设备</text>
            <text>{{ task.deviceName }}</text>
          </template>
        </view>
        <view v-if="task.deliverables?.length" class="card">
          <text class="label">交付要求</text>
          <view v-for="item in task.deliverables" :key="item" class="srmsg">{{ item }}</view>
        </view>
        <view v-if="task.progress?.length" class="card">
          <text class="label">作业记录</text>
          <view
            v-for="(item, i) in task.progress"
            :key="item.occurredAt + item.eventCode + i"
            class="log"
          >
            <text class="small">{{ formatPilotDate(item.occurredAt) }}</text>
            <view class="srmsg">{{ item.message }}</view>
          </view>
        </view>
      </template>
      <view v-if="form === 'start'" class="card stack">
        <text class="title">开工确认</text>
        <label class="label" for="equipment">本次作业设备</label>
        <input
          id="equipment"
          v-model="device"
          class="field"
          maxlength="100"
          placeholder="填写设备型号或编号"
        />
        <checkbox-group @change="arrived = $event.detail.value.includes('arrived')">
          <label class="check">
            <checkbox value="arrived" :checked="arrived" color="#142033" />
            我已到达作业现场并核对设备
          </label>
        </checkbox-group>
        <button
          role="button"
          tabindex="0"
          class="primary"
          :disabled="submitting || !device.trim() || !arrived"
          @click="act('start')"
        >
          确认开工
        </button>
        <button role="button" tabindex="0" class="link" :disabled="submitting" @click="form = ''">
          返回详情
        </button>
      </view>
      <view v-else-if="form === 'progress'" class="card stack">
        <label class="label" for="progress">现场进展</label>
        <textarea
          id="progress"
          v-model="message"
          class="area"
          maxlength="300"
          placeholder="填写本次已完成的工作"
        />
        <button
          role="button"
          tabindex="0"
          class="primary"
          :disabled="submitting || !message.trim()"
          @click="act('progress')"
        >
          提交进度
        </button>
        <button role="button" tabindex="0" class="link" :disabled="submitting" @click="form = ''">
          返回详情
        </button>
      </view>
      <view v-else class="stack actionbar">
        <button
          role="button"
          tabindex="0"
          v-if="task.status === 'AVAILABLE'"
          class="primary"
          :disabled="submitting"
          @click="act('claim')"
        >
          抢单
        </button>
        <template v-if="task.status === 'PENDING'">
          <button
            role="button"
            tabindex="0"
            class="primary"
            :disabled="!task.canStart"
            @click="startForm('start')"
          >
            开工
          </button>
          <text v-if="!task.canStart" class="small">
            {{ task.plannedStartAt ? '请等待前一次现场巡检完成。' : '请等待操作员确认新的排期。' }}
          </text>
          <button
            role="button"
            tabindex="0"
            v-if="task.canRelease"
            class="secondary"
            :disabled="submitting"
            @click="act('release')"
          >
            放弃任务
          </button>
          <text v-else class="small">如需退回任务，请联系服务商操作员。</text>
        </template>
        <template v-if="task.status === 'IN_PROGRESS'">
          <button role="button" tabindex="0" class="primary" @click="startForm('progress')">
            记录进度
          </button>
          <button
            role="button"
            tabindex="0"
            class="secondary"
            :disabled="submitting"
            @click="act('finish')"
          >
            现场完成
          </button>
        </template>
        <view v-if="task.status === 'COMPLETED'" class="notice small">
          现场巡检已完成，报告由服务商操作员交付。
        </view>
      </view>
    </view>
    <view v-if="notice" class="error" role="alert">{{ notice }}</view>
  </view>
</template>
<style scoped>
.log {
  border-left: 2px solid #cdd8e2;
  padding: 6px 0 6px 12px;
}
.check {
  min-height: 44px;
  display: flex;
  align-items: center;
  font-size: 14px;
}
</style>
