<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'

import { http } from '@/core/http'
import { newIdempotencyKey } from '@/core/http/api-client'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'
import { charCount } from '@/core/ui/format'
import { createPilotApi, type PilotProfile } from '@/features/inspection-workbench/pilot-api'
import { createFlightTaskApi, type FlightTask } from './flight-task-api'

const props = defineProps<{ orderId: string, task: FlightTask | null, assignedPilot?: { id: string; name: string } }>()
const emit = defineEmits<{ close: [], saved: [], refresh: [] }>()
const api = createFlightTaskApi(http)
const roster = createPilotApi(http)
const title = ref('')
const scheduled = ref('')
const mode = ref<'hall' | 'direct'>(props.task ? 'direct' : 'hall')
const pilotId = ref('')
const pilots = shallowRef<PilotProfile[]>([])
const loading = ref(false)
const rosterError = ref('')
const saving = ref(false)
const problem = ref('')
const stale = ref(false)
const direct = computed(() => mode.value === 'direct')
const assignmentLabel = computed(() => props.task?.canTransfer ? '移交' : '指定')
let lastInput = ''
let key = ''

async function loadPilots() {
  if (loading.value) return
  loading.value = true
  rosterError.value = ''
  try {
    pilots.value = (await roster.list()).items.filter((pilot) => pilot.status === 'ACTIVE')
  } catch (error) {
    rosterError.value = errorMessage(error)
  } finally {
    loading.value = false
  }
}
watch(direct, (needed) => { if (needed) void loadPilots() }, { immediate: true })

async function save() {
  if (saving.value || stale.value) return
  const name = title.value.trim()
  if (!props.task && (!name || charCount(name) > 80)) {
    problem.value = '请填写 1 至 80 字的作业名称'
    return
  }
  if (!props.task && !scheduled.value) {
    problem.value = '请选择计划开工时间'
    return
  }
  if (direct.value && !pilots.value.some((pilot) => pilot.id === pilotId.value)) {
    problem.value = '请选择本机构在职飞手'
    return
  }
  const assigned = props.assignedPilot?.id ?? (direct.value ? pilotId.value : '')
  const input = { title: name, plannedStartAt: scheduled.value + '+08:00', ...(assigned && { pilotId: assigned }) }
  const signature = JSON.stringify(input)
  if (signature !== lastInput) {
    lastInput = signature
    key = newIdempotencyKey()
  }
  saving.value = true
  problem.value = ''
  try {
    if (props.task) await api.assign(props.task, pilotId.value, key)
    else await api.create(props.orderId, input, key)
    emit('saved')
  } catch (error) {
    stale.value = error instanceof ApiRequestError && (error.status === 409 || error.status === 412)
    problem.value = errorMessage(error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog :model-value="true" :title="task ? assignmentLabel + '飞手' : '添加飞行作业'" width="min(480px, 95vw)"
             :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" @close="emit('close')">
    <el-form label-position="top" :disabled="saving" @submit.prevent="save">
      <template v-if="!task">
        <el-form-item label="作业名称" required>
          <el-input v-model="title" maxlength="80" show-word-limit placeholder="例如：园区东区航拍" />
        </el-form-item>
        <el-form-item label="计划开工时间（北京时间）" required>
          <el-date-picker v-model="scheduled" type="datetime" format="YYYY-MM-DD HH:mm"
                          value-format="YYYY-MM-DDTHH:mm:ss" placeholder="选择日期与时间" />
        </el-form-item>
        <el-form-item v-if="assignedPilot" label="主飞手">
          {{ assignedPilot.name }}　按客户确认的安排直接指派，不开放抢单。
        </el-form-item>
        <el-form-item v-else label="接单方式">
          <el-radio-group v-model="mode">
            <el-radio value="hall">开放抢单</el-radio>
            <el-radio value="direct">指定飞手</el-radio>
          </el-radio-group>
        </el-form-item>
      </template>
      <p v-else>{{ task.title }}</p>
      <el-form-item v-if="direct" label="本机构在职飞手" required>
        <el-select v-model="pilotId" filterable :loading="loading" placeholder="选择飞手" no-data-text="暂无在职飞手">
          <el-option v-for="pilot in pilots" :key="pilot.id" :value="pilot.id"
                     :label="pilot.displayName + ' · ' + pilot.mobile" />
        </el-select>
      </el-form-item>
    </el-form>
    <el-alert v-if="direct && rosterError" type="error" :title="rosterError" :closable="false">
      <el-button size="small" @click="loadPilots">重新加载飞手</el-button>
    </el-alert>
    <el-alert v-if="problem" type="error" :title="problem" :closable="false">
      <el-button v-if="stale" size="small" @click="emit('refresh')">查看最新安排</el-button>
    </el-alert>
    <template #footer>
      <el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="saving" :disabled="stale || (direct && (!pilotId || loading || !!rosterError))"
                 @click="save">{{ task ? '确认' + assignmentLabel : '创建作业' }}</el-button>
    </template>
  </el-dialog>
</template>
