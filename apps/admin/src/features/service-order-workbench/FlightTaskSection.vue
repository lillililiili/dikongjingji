<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref, shallowRef, watch } from 'vue'

import { http } from '@/core/http'
import { newIdempotencyKey } from '@/core/http/api-client'
import { errorMessage } from '@/core/http/api-error'
import { confirmAction, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import FlightTaskDialog from './FlightTaskDialog.vue'
import CrewArrange from '../demand-quotes/CrewArrange.vue'
import { ready, type Crew } from '../demand-quotes/crew-api'
import { canDispatchFlightTasks, createFlightTaskApi, FLIGHT_TASK_STATUS, type FlightTask } from './flight-task-api'
import type { ServiceOrder } from './service-order-api'

const props = defineProps<{ order: ServiceOrder }>()
const emit = defineEmits<{ refresh: [] }>()
const api = createFlightTaskApi(http)
const rows = shallowRef<FlightTask[]>([])
const loading = ref(false)
const error = ref('')
const busy = ref(false)
const editing = ref(false)
const selected = shallowRef<FlightTask | null>(null)
const editable = computed(() => canDispatchFlightTasks(props.order))
const crew = shallowRef<Crew | null>(null)
let requestVersion = 0

async function load() {
  const request = ++requestVersion
  loading.value = true
  error.value = ''
  try {
    const result = await api.list(props.order.orderId)
    if (request === requestVersion) rows.value = result.items
  } catch (failure) {
    if (request === requestVersion) error.value = errorMessage(failure)
  } finally {
    if (request === requestVersion) loading.value = false
  }
}
watch(() => props.order, (order, previous) => {
  if (order.orderId !== previous?.orderId || !order.demandId) crew.value = null
  void load()
}, { immediate: true })

function open(task: FlightTask | null) {
  selected.value = task
  editing.value = true
}

function saved() {
  editing.value = false
  ElMessage.success(selected.value ? (selected.value.canTransfer ? '作业已移交' : '已指定飞手') : '已创建飞行作业')
  emit('refresh')
}

async function remove(task: FlightTask, action: 'recall' | 'cancel') {
  if (busy.value || !editable.value) return
  const recall = action === 'recall'
  busy.value = true
  try {
    const confirmed = await confirmAction({
      title: recall ? '收回飞手指派' : '撤销飞行作业',
      message: recall
        ? `收回“${task.title}”后，本机构飞手可以重新抢单。`
        : `撤销“${task.title}”后，该次作业将停止接单和执行。`,
      confirmText: recall ? '确认收回' : '确认撤销',
      danger: !recall,
    })
    if (!confirmed) return
    if (recall) await api.recall(task, newIdempotencyKey())
    else await api.cancel(task, newIdempotencyKey())
    ElMessage.success(recall ? '已收回，作业现已开放抢单' : '已撤销该次作业')
    emit('refresh')
  } catch (failure) {
    showError(failure)
    emit('refresh')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section aria-labelledby="flight-tasks-heading">
    <CrewArrange v-if="order.demandId" :order-id="order.orderId" :refresh="order" @state="crew = $event" @updated="emit('refresh')" />
    <div class="flight-head">
      <h3 id="flight-tasks-heading">飞行作业</h3>
      <el-button size="small" :loading="loading" :disabled="busy" @click="emit('refresh')">刷新作业</el-button>
      <el-button v-if="editable" size="small" type="primary" :disabled="busy || loading || !!error || !ready(crew)" @click="open(null)">
        添加飞行作业
      </el-button>
    </div>
    <el-alert v-if="error" type="error" :title="error" :closable="false">
      <el-button size="small" @click="load">重新加载作业</el-button>
    </el-alert>
    <el-table v-else v-loading="loading" :data="rows" size="small" border row-key="id" empty-text="暂无飞行作业">
      <el-table-column type="expand" label="进展">
        <template #default="{ row }">
          <div class="flight-events">
            <h4>作业进展</h4>
            <p v-if="!row.progress.length">暂无进展记录</p>
            <ol v-else>
              <li v-for="event in (row as FlightTask).progress" :key="`${event.occurredAt}-${event.eventCode}-${event.message}`">
                <time :datetime="event.occurredAt">{{ formatDateTime(event.occurredAt) }}</time> {{ event.message }}
              </li>
            </ol>
          </div>
        </template>
      </el-table-column>
      <el-table-column prop="title" label="作业名称" min-width="150" />
      <el-table-column label="计划开工" min-width="150">
        <template #default="{ row }">{{ formatDateTime(row.plannedStartAt) }}</template>
      </el-table-column>
      <el-table-column label="接单飞手" min-width="100">
        <template #default="{ row }">{{ row.pilotName || '—' }}</template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row }">{{ FLIGHT_TASK_STATUS[(row as FlightTask).status] }}</template>
      </el-table-column>
      <el-table-column v-if="editable" label="操作" min-width="150">
        <template #default="{ row }">
          <el-button v-if="!crew && row.status === 'AVAILABLE'" link type="primary" :disabled="busy" @click="open(row as FlightTask)">指定飞手</el-button>
          <el-button v-if="!crew && row.canTransfer" link type="primary" :disabled="busy" @click="open(row as FlightTask)">移交飞手</el-button>
          <el-button v-if="!crew && row.status === 'ASSIGNED'" link type="warning" :disabled="busy" @click="remove(row as FlightTask, 'recall')">收回</el-button>
          <el-button v-if="row.status === 'AVAILABLE' || row.status === 'ASSIGNED'" link type="danger"
                     :disabled="busy" @click="remove(row as FlightTask, 'cancel')">撤销</el-button>
        </template>
      </el-table-column>
    </el-table>
    <FlightTaskDialog v-if="editing && editable && ready(crew) && !(crew && selected)" :order-id="order.orderId" :task="selected"
                      :assigned-pilot="crew?.pilot"
                      @close="editing = false" @saved="saved" @refresh="editing = false; emit('refresh')" />
  </section>
</template>

<style scoped>
.flight-head { display: flex; align-items: center; gap: 8px; margin: 20px 0 10px; }
.flight-head h3 { margin: 0 auto 0 0; font-size: 15px; }
.flight-head .el-button { margin-left: 0; }
.flight-events { padding: 0 16px; }
.flight-events ol { padding-left: 20px; }
.flight-events time { color: var(--admin-text-secondary); }
</style>
