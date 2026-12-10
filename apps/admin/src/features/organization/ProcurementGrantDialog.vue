<script setup lang="ts">
import type { AutocompleteFetchSuggestionsCallback, FormInstance, FormRules } from 'element-plus'
import { computed, reactive, ref } from 'vue'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { required } from '@/core/ui/form-rules'
import type { OpsOrganizationDetail } from './organization-api'
import { accountRules, createOrganizationRules } from './organization-rules'
import type { Procurement, ProcurementApi, ProcurementRole } from './procurement-api'

const props = defineProps<{ api: ProcurementApi, detail: OpsOrganizationDetail, procurement: Procurement }>()
const emit = defineEmits<{
  close: []
  granted: [result: Procurement, credential: { loginName: string, password: string } | null]
}>()
const firstAdmin = computed(() => !props.procurement.procurementEnabled)
const fixedCode = props.procurement.creditCode || props.detail.organization.creditCode
const formRef = ref<FormInstance>()
const busy = ref(false)
const form = reactive({
  creditCode: fixedCode || props.detail.qualification?.licenseNumber || '',
  createAccount: false,
  loginName: '',
  displayName: '',
  role: 'MEMBER' as ProcurementRole,
})
const rules = computed<FormRules>(() => ({
  creditCode: createOrganizationRules.creditCode,
  loginName: form.createAccount ? accountRules.loginName : [required('已有用户名')],
  displayName: accountRules.displayName,
}))
const existingAccounts = computed(() => props.detail.accounts.filter(a => a.status === 'ACTIVE'
  && !props.procurement.members.some(m => m.accountId === a.accountId)))
const action = computed(() => firstAdmin.value ? '开通企业采购' : '添加采购成员')

function suggestAccounts(query: string, done: AutocompleteFetchSuggestionsCallback) {
  const term = query.trim().toLowerCase()
  done(existingAccounts.value
    .filter(a => a.loginName.toLowerCase().includes(term) || a.displayName.toLowerCase().includes(term))
    .map(a => ({ value: a.loginName, displayName: a.displayName })))
}

function changeMode() {
  form.loginName = ''
  form.displayName = ''
  formRef.value?.clearValidate()
}

async function submit() {
  if (busy.value || !(await formRef.value?.validate().catch(() => false))) return
  const loginName = form.loginName.trim()
  const admin = firstAdmin.value || form.role === 'ADMIN'
  busy.value = true
  try {
    if (!await confirmAction({
      title: action.value,
      message: `将${form.createAccount ? '新建账号' : '已有账号'}「${loginName}」设为「${props.detail.organization.name}」的采购${admin ? '管理员' : '成员'}。该账号可以代表企业下单并查看企业订单摘要。`,
      confirmText: action.value,
    })) return
    const account = { loginName, createAccount: form.createAccount,
      ...(form.createAccount ? { displayName: form.displayName.trim() } : {}) }
    const result = firstAdmin.value
      ? await props.api.enable(form.creditCode.trim().toUpperCase(), account)
      : await props.api.add(account, form.role)
    notifyRecorded(action.value)
    emit('granted', result.procurement, result.initialPassword ? { loginName, password: result.initialPassword } : null)
  } catch (e) { showError(e) }
  finally { busy.value = false }
}
</script>

<template>
  <el-dialog :model-value="true" :title="action" width="520px"
             :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" @close="emit('close')">
    <el-form ref="formRef" :model="form" :rules="rules" :disabled="busy" label-width="136px" @submit.prevent="submit">
      <el-form-item v-if="firstAdmin" label="统一社会信用代码" prop="creditCode">
        <el-input v-model="form.creditCode" :disabled="!!fixedCode" maxlength="18" placeholder="营业执照上的 18 位代码" />
      </el-form-item>
      <el-form-item label="账号来源">
        <el-radio-group v-model="form.createAccount" @change="changeMode">
          <el-radio :value="false">使用已有账号</el-radio>
          <el-radio :value="true">新建账号</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item :label="form.createAccount ? '新用户名' : '已有用户名'" prop="loginName">
        <el-input v-if="form.createAccount" v-model="form.loginName" maxlength="32" placeholder="小写字母开头，4–32 位" />
        <el-autocomplete v-else v-model="form.loginName" :fetch-suggestions="suggestAccounts"
                         placeholder="选已有机构账号，或输入完整用户名" style="width:100%">
          <template #default="{ item }">{{ item.value }}（{{ item.displayName }}）</template>
        </el-autocomplete>
      </el-form-item>
      <el-form-item v-if="form.createAccount" label="显示名" prop="displayName">
        <el-input v-model="form.displayName" maxlength="40" />
      </el-form-item>
      <el-form-item label="采购角色">
        <strong v-if="firstAdmin">首位采购管理员</strong>
        <el-radio-group v-else v-model="form.role">
          <el-radio value="MEMBER">普通成员</el-radio>
          <el-radio value="ADMIN">采购管理员</el-radio>
        </el-radio-group>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="busy" @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="busy" @click="submit">{{ action }}</el-button>
    </template>
  </el-dialog>
</template>
