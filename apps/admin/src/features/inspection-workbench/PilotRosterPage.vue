<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref, shallowRef } from 'vue'

import { http } from '@/core/http'
import { newIdempotencyKey } from '@/core/http/api-client'
import { errorMessage } from '@/core/http/api-error'
import { confirmAction, showError } from '@/core/ui/feedback'
import PageSection from '@/core/ui/PageSection.vue'
import { createPilotApi, type PilotProfile } from './pilot-api'

const api = createPilotApi(http)
const rows = shallowRef<PilotProfile[]>([])
const loading = ref(false)
const loadError = ref('')
const search = ref('')
const status = ref('')
const page = ref(1)
const pageSize = 20
const filtered = computed(() => rows.value.filter(row =>
  (!status.value || row.status === status.value) &&
  (!search.value.trim() || row.displayName.includes(search.value.trim()) || row.mobile.includes(search.value.trim()))))
const visible = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const blank = () => ({ displayName: '', mobile: '', licenseType: '', licenseNumber: '', licenseValidUntil: '' })
const draft = ref(blank())
const editing = shallowRef<PilotProfile | null>(null)
const editor = ref(false)
const saving = ref(false)
const formError = ref('')
const issued = ref<{ title: string, passwordLabel: string, mobile: string, password: string } | null>(null)
let lastPayload = ''
let key = ''

async function load() {
  loading.value = true
  try {
    rows.value = (await api.list()).items
    page.value = Math.max(1, Math.min(page.value, Math.ceil(filtered.value.length / pageSize)))
    loadError.value = ''
  } catch (failure) {
    loadError.value = errorMessage(failure)
  } finally { loading.value = false }
}

function edit(row: PilotProfile | null) {
  editing.value = row
  draft.value = row ? { displayName: row.displayName, mobile: row.mobile, licenseType: row.licenseType ?? '',
    licenseNumber: row.licenseNumber ?? '', licenseValidUntil: row.licenseValidUntil ?? '' } : blank()
  formError.value = ''
  lastPayload = ''
  editor.value = true
}

async function save() {
  if (saving.value) return
  const d = draft.value
  const details = { displayName: d.displayName.trim(), licenseType: d.licenseType.trim() || null,
    licenseNumber: d.licenseNumber.trim() || null, licenseValidUntil: d.licenseValidUntil || null }
  if (!details.displayName || (!editing.value && !/^1[3-9]\d{9}$/.test(d.mobile.trim()))) {
    formError.value = '请填写姓名和有效的 11 位手机号'
    return
  }
  const license = [details.licenseType, details.licenseNumber, details.licenseValidUntil]
  if (license.some(Boolean) && !license.every(Boolean)) {
    formError.value = '登记执照时，请同时填写类型、编号和有效期'
    return
  }
  const payload = JSON.stringify([editing.value?.id, details, d.mobile.trim()])
  if (lastPayload !== payload) {
    lastPayload = payload
    key = newIdempotencyKey()
  }
  saving.value = true
  formError.value = ''
  try {
    if (editing.value) {
      await api.edit(editing.value, details, key)
      ElMessage.success('飞手资料已更新')
    } else {
      const result = await api.create({ ...details, mobile: d.mobile.trim() }, key)
      if (result.initialPassword) issued.value = { title: '飞手账号已开通', passwordLabel: '初始密码', mobile: d.mobile.trim(), password: result.initialPassword }
      else ElMessage.warning('该账号已开通。初始密码只显示一次，如未保存，请在名册中重置密码。')
    }
    editor.value = false
    await load()
  } catch (failure) {
    formError.value = errorMessage(failure)
  } finally { saving.value = false }
}

async function changeStatus(row: PilotProfile) {
  if (saving.value) return
  const disabling = row.status === 'ACTIVE'
  const verb = disabling ? '停用' : '启用'
  saving.value = true
  try {
    if (!await confirmAction({ title: verb + '飞手账号', danger: disabling, confirmText: verb,
      message: disabling ? '停用' + row.displayName + '后，该飞手无法登录，尚未开工的任务将回到本机构任务大厅。'
        : '启用后，' + row.displayName + '可以登录并接取本机构的巡检任务。' })) return
    await api.status(row, disabling ? 'DISABLED' : 'ACTIVE', newIdempotencyKey())
    ElMessage.success('账号已' + verb)
  } catch (failure) { showError(failure) }
  finally { await load(); saving.value = false }
}
async function resetPassword(row: PilotProfile) {
  if (saving.value) return
  saving.value = true
  try {
    if (!await confirmAction({ title: '重置密码', danger: true, confirmText: '确认重置',
      message: '为' + row.displayName + '生成新密码并退出原有登录。请先核对飞手身份，新密码只显示一次。' })) return
    const result = await api.resetPassword(row, newIdempotencyKey())
    if (result.initialPassword) issued.value = { title: '密码已重置', passwordLabel: '新密码', mobile: row.mobile, password: result.initialPassword }
  } catch (failure) { showError(failure) }
  finally { await load(); saving.value = false }
}

async function removePilot(row: PilotProfile) {
  if (saving.value || row.status !== 'DISABLED') return
  saving.value = true
  try {
    if (!await confirmAction({
      title: '确认删除飞手账号',
      danger: true,
      confirmText: '删除',
      message: `确认从飞手名册移除已停用的“${row.displayName}”？移除后将释放手机号 ${row.mobile} 供重新开通，历史完工任务仍保留姓名记录。`,
    })) return
    await api.remove(row, newIdempotencyKey())
    ElMessage.success('飞手账号已删除')
  } catch (failure) {
    showError(failure)
  } finally {
    await load()
    saving.value = false
  }
}
onMounted(load)
</script>

<template>
  <PageSection title="飞手管理" description="为本机构飞手开通登录账号，维护执照和在职状态。">
    <template #actions><el-button :loading="loading" @click="load">刷新</el-button>
      <el-button type="primary" @click="edit(null)">开通飞手账号</el-button></template>
    <div class="filters">
      <el-input v-model="search" aria-label="按姓名或手机号搜索" placeholder="姓名或手机号" clearable @input="page = 1" />
      <el-select v-model="status" aria-label="账号状态" placeholder="全部状态" clearable @change="page = 1">
        <el-option label="在职" value="ACTIVE" /><el-option label="已停用" value="DISABLED" />
      </el-select>
    </div>
    <el-alert v-if="loadError" type="error" :title="loadError" :closable="false" show-icon>
      <el-button @click="load">重新加载</el-button></el-alert>
    <el-table v-else v-loading="loading" :data="visible" row-key="id" border
              :empty-text="search || status ? '没有符合条件的飞手' : '暂无飞手，开通账号后即可指定巡检任务'">
      <el-table-column label="姓名" prop="displayName" min-width="100" />
      <el-table-column label="登录手机号" prop="mobile" min-width="135" />
      <el-table-column label="执照类型" prop="licenseType" min-width="110" />
      <el-table-column label="执照有效期" min-width="155"><template #default="{ row }">{{ row.licenseValidUntil }}
        <el-tag v-if="!row.licenseValidUntil" size="small" type="info">未登记</el-tag>
        <el-tag v-else-if="!row.certified" size="small" type="warning">未生效或已过期</el-tag></template></el-table-column>
      <el-table-column label="账号状态" min-width="90"><template #default="{ row }">
        <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'info'">{{ row.status === 'ACTIVE' ? '在职' : '已停用' }}</el-tag>
      </template></el-table-column>
      <el-table-column label="操作" width="210"><template #default="{ row }">
        <el-button link type="primary" :disabled="saving" @click="edit(row as PilotProfile)">编辑</el-button>
        <el-button v-if="row.status === 'ACTIVE'" link type="primary" :disabled="saving" @click="resetPassword(row as PilotProfile)">重置密码</el-button>
        <el-button link :type="row.status === 'ACTIVE' ? 'danger' : 'primary'" :disabled="saving" @click="changeStatus(row as PilotProfile)">
          {{ row.status === 'ACTIVE' ? '停用' : '启用' }}</el-button>
        <el-button v-if="row.status === 'DISABLED'" link type="danger" :disabled="saving" @click="removePilot(row as PilotProfile)">删除</el-button>
      </template></el-table-column>
    </el-table>
    <el-pagination v-if="filtered.length > pageSize" v-model:current-page="page" :page-size="pageSize" layout="total, prev, pager, next" :total="filtered.length" />
  </PageSection>
  <el-dialog v-model="editor" :title="editing ? '编辑飞手资料' : '开通飞手账号'" width="min(480px, 95vw)" :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving">
    <el-form label-position="top" @submit.prevent="save">
      <el-form-item label="姓名" required><el-input v-model="draft.displayName" maxlength="80" /></el-form-item>
      <el-form-item label="登录手机号" required><el-input v-model="draft.mobile" :disabled="!!editing" maxlength="11" inputmode="tel" /></el-form-item>
      <p>执照可稍后登记。登记时请填全以下三项。</p>
      <el-form-item label="执照类型"><el-input v-model="draft.licenseType" maxlength="80" /></el-form-item>
      <el-form-item label="执照编号"><el-input v-model="draft.licenseNumber" maxlength="120" /></el-form-item>
      <el-form-item label="执照有效期至"><el-date-picker v-model="draft.licenseValidUntil" type="date" value-format="YYYY-MM-DD" /></el-form-item>
      <el-alert v-if="formError" type="error" :title="formError" :closable="false" />
    </el-form>
    <template #footer><el-button :disabled="saving" @click="editor=false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">{{ editing ? '保存资料' : '确认开通' }}</el-button></template>
  </el-dialog>
  <el-dialog :model-value="!!issued" :title="issued?.title" width="min(440px, 95vw)" :close-on-click-modal="false" @close="issued=null">
    <template v-if="issued"><p>请将登录信息交给飞手本人，密码只在此处显示一次。</p>
      <p>登录手机号　<strong>{{ issued.mobile }}</strong></p><p>{{ issued.passwordLabel }}　<code>{{ issued.password }}</code></p></template>
    <template #footer><el-button type="primary" @click="issued=null">已保存登录信息</el-button></template>
  </el-dialog>
</template>

<style scoped>
.filters { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
.filters .el-input { width: 215px; }
.filters .el-select { width: 140px; }
.el-pagination { margin-top: 16px; }
code { user-select: all; overflow-wrap: anywhere; }
</style>
