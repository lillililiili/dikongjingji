<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { http } from '@/core/http'
import { newIdempotencyKey } from '@/core/http/api-client'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'
import { createPilotApi, type PilotProfile, type VisitPilot } from './pilot-api'

const props = defineProps<{ orderId: string, visitNo: number, assignment: VisitPilot }>()
const emit = defineEmits<{ close: [], saved: [], refresh: [] }>()
const api = createPilotApi(http)
const pilots = shallowRef<PilotProfile[]>([])
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const loadFailed = ref(false)
const stale = ref(false)
const selected = ref('')
const active = computed(() => pilots.value.filter(p => p.status === 'ACTIVE'))
let lastSelection = ''
let key = ''
async function load() {
  loading.value = true
  error.value = ''
  loadFailed.value = false
  try { pilots.value = (await api.list()).items }
  catch (failure) { error.value = errorMessage(failure); loadFailed.value = true }
  finally { loading.value = false }
}
async function assign() {
  if (!selected.value || saving.value || stale.value) return
  if (lastSelection !== selected.value) {
    lastSelection = selected.value
    key = newIdempotencyKey()
  }
  saving.value = true
  error.value = ''
  try {
    await api.assign(props.orderId, props.assignment, selected.value, key)
    ElMessage.success('已指定接单飞手')
    emit('saved')
  } catch (failure) {
    stale.value = failure instanceof ApiRequestError && (failure.status === 409 || failure.status === 412)
    error.value = errorMessage(failure)
  }
  finally { saving.value = false }
}
onMounted(load)
</script>
<template>
  <el-dialog :model-value="true" :title="`第 ${visitNo} 次巡检 · 指定飞手`" width="min(440px, 95vw)"
             :close-on-click-modal="false" :show-close="!saving" :close-on-press-escape="!saving" @close="emit('close')">
    <el-form label-position="top">
      <el-form-item label="本机构在职飞手">
        <el-select v-model="selected" filterable placeholder="选择接单人" :loading="loading" :disabled="saving">
          <el-option v-for="p in active" :key="p.id" :value="p.id"
                     :label="p.displayName + ' · ' + p.mobile + (p.certified ? '' : ' · 无有效执照')" />
        </el-select>
      </el-form-item>
    </el-form>
    <p v-if="!loading && !loadFailed && !active.length">当前没有在职飞手，请先在「飞手管理」开通账号。</p>
    <el-alert v-if="error" type="error" :title="error" :closable="false">
      <el-button v-if="loadFailed" @click="load">重试</el-button>
      <el-button v-if="stale" @click="emit('refresh')">查看最新安排</el-button></el-alert>
    <template #footer><el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <el-button type="primary" :disabled="!selected || stale" :loading="saving" @click="assign">确认指定</el-button></template>
  </el-dialog>
</template>
