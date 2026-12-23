<script setup lang="ts">
import type { BusinessKind } from '@/core/auth/business'
import BusinessPicker from './BusinessPicker.vue'
import type { FormInstance } from 'element-plus'
import { reactive, ref, watch } from 'vue'

import { newIdempotencyKey } from '@/core/http/api-client'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { useCityNames } from '@/core/ui/use-city-names'
import CityPicker from '@/features/content/components/CityPicker.vue'

import {
  ORGANIZATION_TYPE_OPTIONS,
  organizationTypeLabel,
  type OpsOrganization,
  type OpsOrganizationDetail,
  type OrganizationApi,
  type OrganizationType,
} from './organization-api'
import { createOrganizationRules, LIMITS } from './organization-rules'

const props = defineProps<{
  api: OrganizationApi
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  created: [detail: OpsOrganizationDetail]
  existing: [organizationId: string]
  search: [keyword: string]
}>()

const { cityName } = useCityNames()
const formRef = ref<FormInstance>()
const form = reactive<{ type: OrganizationType, name: string, cityCode: string, creditCode: string, businessIdentities: BusinessKind[] }>({
  type: 'PROVIDER',
  businessIdentities: [],
  name: '',
  cityCode: '',
  creditCode: '',
})
const submitting = ref(false)
const existing = ref<OpsOrganization[]>([])
const duplicate = ref('')
const searchTerm = ref('')
// 一次打开弹窗用一个幂等键：网络超时后再点提交不会建出两家。
let idempotencyKey = newIdempotencyKey()

watch(() => props.open, (open) => {
  if (!open) return
  idempotencyKey = newIdempotencyKey()
  form.type = 'PROVIDER'
  form.businessIdentities = []
  form.name = ''
  form.cityCode = ''
  form.creditCode = ''
  existing.value = []
  duplicate.value = ''
  searchTerm.value = ''
  formRef.value?.clearValidate()
})

watch([() => form.creditCode, () => form.name], () => {
  existing.value = []
  duplicate.value = ''
  searchTerm.value = ''
})

async function submit(): Promise<void> {
  if (!formRef.value || submitting.value) return
  if (!(await formRef.value.validate().catch(() => false))) return
  const confirmed = await confirmAction({
    title: '确认新建机构',
    message: `新建${organizationTypeLabel(form.type)}“${form.name.trim()}”，所在城市 ${cityName(form.cityCode)}？`
      + (form.type === 'PROVIDER' ? '建档后可开通经营账号并提交资质。' : '建档后可指定首位采购管理员。'),
    confirmText: '新建',
  })
  if (!confirmed) return
  submitting.value = true
  try {
    const detail = await props.api.create(idempotencyKey, form.type, form.name, form.cityCode, form.creditCode,
      form.type === 'PROVIDER' ? form.businessIdentities : undefined)
    notifyRecorded(`新建${detail.organization.name}`, '机构详情 · 操作记录')
    emit('created', detail)
  } catch (failure) {
    if (failure instanceof ApiRequestError && ['OPS_SUBJECT_EXISTS', 'OPS_SUBJECT_UNVERIFIED'].includes(failure.code)) {
      const needsVerification = failure.code === 'OPS_SUBJECT_UNVERIFIED'
      duplicate.value = needsVerification
        ? '同名历史档案尚未登记统一社会信用代码，请打开档案核实主体。'
        : '该统一社会信用代码已有机构档案，请核对后到原档案办理。'
      const keyword = needsVerification ? form.name.trim() : form.creditCode.trim().toUpperCase()
      try {
        const rows = await props.api.list({ keyword, type: '', qualificationStatus: '' }, 1, 20)
        existing.value = needsVerification ? rows.items.filter(org => !org.creditCode) : rows.items
        if (rows.hasMore || !existing.value.length) searchTerm.value = keyword
      } catch (lookupError) {
        duplicate.value += ' 查询原档案失败：' + errorMessage(lookupError)
        searchTerm.value = keyword
      }
    } else showError(failure)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-dialog :model-value="open" title="新建机构" width="520px" :close-on-click-modal="false" @close="emit('close')">
    <el-form ref="formRef" :model="form" :rules="createOrganizationRules" label-width="138px" :disabled="submitting">
      <el-form-item label="建档用途" prop="type">
        <el-radio-group v-model="form.type">
          <el-radio v-for="option in ORGANIZATION_TYPE_OPTIONS" :key="option.value" :value="option.value">
            {{ option.label }}
          </el-radio>
        </el-radio-group>
        <div class="field-hint">
          {{ ORGANIZATION_TYPE_OPTIONS.find((option) => option.value === form.type)?.hint }}
        </div>
      </el-form-item>
      <el-form-item v-if="form.type === 'PROVIDER'" label="申请经营身份" prop="businessIdentities"
                    :rules="[{ type: 'array', required: true, min: 1, message: '请至少选择一项经营身份', trigger: 'change' }]">
        <BusinessPicker v-model="form.businessIdentities" />
      </el-form-item>
      <el-form-item label="机构名称" prop="name">
        <el-input v-model="form.name" :maxlength="LIMITS.name" show-word-limit placeholder="与营业执照上的名称一致" />
      </el-form-item>
      <el-form-item label="统一社会信用代码" prop="creditCode">
        <el-input v-model="form.creditCode" maxlength="18" placeholder="营业执照上的 18 位代码" />
      </el-form-item>
      <el-form-item label="所在城市" prop="cityCode">
        <CityPicker
          v-model="form.cityCode"
          :clearable="false"
          placeholder="请选择省份 / 城市"
          width="100%"
        />
      </el-form-item>
    </el-form>
    <el-alert v-if="duplicate" :title="duplicate" type="warning" :closable="false">
      <el-button v-for="org in existing" :key="org.organizationId" link type="primary"
                 @click="emit('existing', org.organizationId)">查看 {{ org.name }}（{{ org.organizationCode }}）</el-button>
      <el-button v-if="searchTerm" link type="primary" @click="emit('search', searchTerm)">在机构列表查找</el-button>
    </el-alert>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submit">新建</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.field-hint {
  width: 100%;
  font-size: 12px;
  line-height: 1.6;
  color: var(--admin-text-secondary);
}
</style>
