<script setup lang="ts">
import BusinessPanel from './BusinessPanel.vue'
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type UploadRawFile } from 'element-plus'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { formatDateTime, formatBytes } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import { refreshPendingNotices } from '@/features/ops-notices/refresh'
import type { OwnOrganization } from '../organization-self/organization-self-api'
import { qualificationStatus, type OpsAttachment, type OpsOrganizationDetail, type QualificationDraft, type ReviewDecision } from './organization-api'
import { attachmentProblem, qualificationRules } from './organization-rules'
import { qualificationWorkflow, type QualificationReviewPage } from './qualification-workflow-api'

const props = defineProps<{ review?: QualificationReviewPage }>()
const emit = defineEmits<{ reviewed: [detail: OpsOrganizationDetail]; reload: [] }>()
const route = useRoute()
const router = useRouter()
const reviewPage = computed(() => Boolean(props.review))
const assisting = computed(() => route.name === 'organization-assist')
const id = computed(() => props.review?.detail.organization.organizationId
  ?? (typeof route.params.organizationId === 'string' ? route.params.organizationId : undefined))
const api = computed(() => qualificationWorkflow(http, id.value))
const filing = shallowRef<OwnOrganization | null>(null)
const data = computed(() => props.review?.detail ?? filing.value)
const q = computed(() => data.value?.qualification)
const state = computed(() => data.value?.organization.qualificationStatus ?? 'NOT_SUBMITTED')
const editable = computed(() => !reviewPage.value && state.value === 'NOT_SUBMITTED')
const license = computed(() => data.value?.attachments.some(f => f.purpose === 'BUSINESS_LICENSE') ?? false)
const canReview = computed(() => props.review?.canReview === true)
const sectionProps = computed(() => reviewPage.value ? {} : {
  title: assisting.value ? '代企业填报' : '主体与资质', description: data.value?.organization.name, traced: true,
})
const form = reactive<QualificationDraft>({ subjectName: '', licenseNumber: '', businessScope: '', qualificationNote: '' })
const formRef = ref<FormInstance>()
const licenseField = ref<HTMLElement>()
const error = ref('')
const fileError = ref('')
const loading = ref(false)
const busy = ref(false)
const decision = ref<ReviewDecision | null>(null)
const reason = ref('')
const historicLicense = ref('')
const decisionError = ref('')
let generation = 0
const statuses: Record<string,string> = { SUBMITTED:'提交审核', APPROVED:'审核通过', REJECTED:'退回补正', WITHDRAWN:'撤回申请' }

function apply(next: OwnOrganization, keepFields = false) {
  filing.value = next
  if (!keepFields) {
    form.subjectName = next.qualification ? next.qualification.subjectName ?? '' : next.organization.name
    form.licenseNumber = next.qualification?.licenseNumber ?? next.organization.creditCode ?? ''
    form.businessScope = next.qualification?.businessScope ?? ''
    form.qualificationNote = next.qualification?.qualificationNote ?? ''
  }
  if (license.value) fileError.value = ''
}

async function load() {
  if (reviewPage.value) {
    emit('reload')
    return
  }
  const run = ++generation
  filing.value = null
  decision.value = null
  loading.value = true
  busy.value = false
  error.value = ''
  fileError.value = ''
  try {
    const result = await api.value.read()
    if (run === generation) apply(result)
  } catch (e) { if (run === generation) error.value = errorMessage(e) }
  finally { if (run === generation) loading.value = false }
}

async function act<T extends OwnOrganization>(action: () => Promise<T>, success: string, keepFields = false) {
  if (busy.value) return
  const run = generation
  busy.value = true
  error.value = ''
  try {
    const next = await action()
    if (run !== generation) return
    if ((reviewPage.value || assisting.value) && next.organization.qualificationStatus !== state.value) {
      refreshPendingNotices()
    }
    if (!reviewPage.value) apply(next, keepFields)
    decision.value = null
    ElMessage.success(success)
    return next
  } catch (e) { if (run === generation) error.value = errorMessage(e) }
  finally { if (run === generation) busy.value = false }
}

async function save(submit: boolean) {
  if (submit) {
    fileError.value = license.value ? '' : '请上传营业执照后再提交'
    const valid = await formRef.value?.validate().catch(() => false)
    if (!valid || fileError.value) {
      if (valid && fileError.value) { await nextTick(); licenseField.value?.focus() }
      return
    }
  }
  await act(() => api.value.save(form, q.value?.version ?? null, submit), submit ? '已提交，等待平台审核' : '草稿已保存')
}

async function upload(file: UploadRawFile, purpose: 'BUSINESS_LICENSE' | 'SUPPORTING') {
  const issue = attachmentProblem(file, data.value?.attachments.length ?? 0)
  if (issue) fileError.value = issue
  else await act(() => api.value.upload(file, purpose), '附件已上传', true)
  return false
}

async function download(file: OpsAttachment) {
  try {
    const response = await api.value.download(file.attachmentId)
    const url = URL.createObjectURL(response.blob)
    const link = document.createElement('a')
    link.href = url
    link.download = response.fileName ?? file.fileName
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  } catch (e) { error.value = errorMessage(e) }
}

function reopen(action: 'withdraw' | 'change') {
  const version = q.value?.version ?? null
  void act(() => api.value.reopen(action, version), action === 'withdraw' ? '已撤回，可修改材料' : '已打开资质草稿')
}
function beginDecision(value: ReviewDecision) {
  if (!canReview.value || state.value !== 'SUBMITTED') return
  historicLicense.value = ''; decision.value = value; reason.value = ''; decisionError.value = ''
}
async function decide() {
  const version = q.value?.version
  const choice = decision.value
  if (!canReview.value || state.value !== 'SUBMITTED' || version == null || !choice) return
  if (choice === 'REJECT' && !reason.value.trim()) { decisionError.value = '请填写企业可以据此补正的原因'; return }
  if (choice === 'APPROVE' && !license.value && !historicLicense.value) { decisionError.value = '请确认已核对的历史营业执照'; return }
  const next = await act(() => api.value.review(choice, reason.value.trim(), version, historicLicense.value || undefined), choice === 'APPROVE' ? '审核通过' : '已退回企业补正')
  if (next) emit('reviewed', next)
}
watch(() => route.fullPath, () => { if (!reviewPage.value) void load() }, { immediate: true })
watch(() => props.review?.detail.qualification?.version, () => { decision.value = null; error.value = '' })
onBeforeUnmount(() => { generation++ })
</script>

<template>
  <component :is="reviewPage ? 'div' : PageSection" v-bind="sectionProps">
    <template v-if="assisting" #actions><el-button @click="router.push({ name: 'organization-detail', params: { organizationId: id } })">返回机构详情</el-button></template>
    <div v-loading="loading" class="qualification" data-testid="organization-qualification">
      <el-alert v-if="error" type="error" :closable="false" role="alert">
        {{ error }} <el-button link @click="load">重新加载</el-button>
      </el-alert>
      <template v-if="data">
        <BusinessPanel v-if="!reviewPage && !assisting && data.organization.type === 'PROVIDER'"
                       self :org="data.organization" @applied="apply($event, true)" />
        <div v-if="!reviewPage || q?.submittedAt || data.organization.qualificationReviewedAt" class="summary">
          <el-tag v-if="!reviewPage" :type="qualificationStatus(state).tag" data-testid="qualification-status">{{ qualificationStatus(state).label }}</el-tag>
          <span v-if="q?.submittedAt">提交人 {{ q.submittedByName || '—' }} · {{ formatDateTime(q.submittedAt) }}</span>
          <span v-if="data.organization.qualificationReviewedAt">资质审核通过时间 {{ formatDateTime(data.organization.qualificationReviewedAt) }}</span>
        </div>
        <el-alert v-if="assisting && editable" title="你可以代填资料、上传附件。如果由你审核，请让企业账号点击“提交审核”。" type="info" :closable="false" />
        <el-alert v-if="q?.rejectReason" :title="'退回原因：' + q.rejectReason" type="warning" :closable="false" />
        <template v-if="reviewPage && state === 'SUBMITTED'">
          <el-alert v-if="!canReview" id="qualification-review-restriction" title="本版申请由当前账号提交，请由另一位平台运营人员审核。" type="warning" :closable="false" />
          <el-alert v-else title="请对照营业执照核对企业名称和统一社会信用代码。" type="info" :closable="false" />
          <div class="tools" role="group" aria-label="资质审核操作" :aria-describedby="canReview ? undefined : 'qualification-review-restriction'">
            <el-button type="primary" :disabled="busy || !canReview" @click="beginDecision('APPROVE')">审核通过</el-button>
            <el-button :disabled="busy || !canReview" @click="beginDecision('REJECT')">退回补正</el-button>
          </div>
        </template>
        <el-alert v-else-if="state === 'SUBMITTED'" title="材料已提交。需要修改时请先撤回。" type="info" :closable="false" />
        <el-alert v-if="editable && data.organization.qualificationReviewedAt" title="变更草稿保留现有资质。正式提交时暂停上架，原订单可继续履约。" type="info" :closable="false" />
        <el-form v-if="editable" ref="formRef" :model="form" :rules="qualificationRules" label-position="top" :disabled="busy">
          <el-form-item label="主体名称" prop="subjectName" required><el-input v-model="form.subjectName" maxlength="160" placeholder="营业执照上的名称" /></el-form-item>
          <el-form-item label="统一社会信用代码" prop="licenseNumber" required><el-input v-model="form.licenseNumber" maxlength="18" placeholder="营业执照上的18位代码" @input="form.licenseNumber = form.licenseNumber.toUpperCase()" /></el-form-item>
          <el-form-item label="经营范围" prop="businessScope"><el-input v-model="form.businessScope" type="textarea" maxlength="500" placeholder="选填" /></el-form-item>
          <el-form-item label="行业资质说明" prop="qualificationNote"><el-input v-model="form.qualificationNote" type="textarea" maxlength="500" placeholder="选填" /></el-form-item>
        </el-form>
        <el-descriptions v-else border :column="2">
          <el-descriptions-item label="主体名称">{{ q?.subjectName || '—' }}</el-descriptions-item>
          <el-descriptions-item label="统一社会信用代码">{{ q?.licenseNumber || '—' }}</el-descriptions-item>
          <el-descriptions-item label="经营范围">{{ q?.businessScope || '—' }}</el-descriptions-item>
          <el-descriptions-item label="行业资质说明">{{ q?.qualificationNote || '—' }}</el-descriptions-item>
        </el-descriptions>
        <section ref="licenseField" tabindex="-1" aria-label="营业执照" :aria-invalid="!!fileError">
          <h3>{{ editable ? '营业执照（提交必传）' : '资质附件' }}</h3>
          <div v-if="editable" class="tools">
            <el-upload :disabled="busy" :show-file-list="false" accept="application/pdf,image/jpeg,image/png" :before-upload="(f: UploadRawFile) => upload(f, 'BUSINESS_LICENSE')"><el-button :disabled="busy">上传营业执照</el-button></el-upload>
            <el-upload :disabled="busy" :show-file-list="false" accept="application/pdf,image/jpeg,image/png" :before-upload="(f: UploadRawFile) => upload(f, 'SUPPORTING')"><el-button :disabled="busy">上传其他附件</el-button></el-upload>
          </div>
          <p>支持 PDF、JPG、PNG，单份不超过 10 MB。至少上传一份，最多 10 份。</p>
          <p v-if="fileError" role="alert" class="field-error">{{ fileError }}</p>
          <el-table :data="data.attachments" empty-text="还没有附件" size="small" border>
            <el-table-column label="文件"><template #default="{row}"><el-button link type="primary" @click="download(row as OpsAttachment)">{{ row.fileName }}</el-button></template></el-table-column>
            <el-table-column label="用途" width="110"><template #default="{row}">{{ row.purpose === 'BUSINESS_LICENSE' ? '营业执照' : row.purpose === 'LEGACY' ? '待确认用途' : '其他附件' }}</template></el-table-column>
            <el-table-column label="大小" width="90"><template #default="{row}">{{ formatBytes(row.sizeBytes) }}</template></el-table-column>
            <el-table-column v-if="editable" label="操作" width="180"><template #default="{row}">
              <el-button v-if="row.purpose !== 'BUSINESS_LICENSE'" link :disabled="busy" @click="act(() => api.classify(row.attachmentId, 'BUSINESS_LICENSE'), '已标记为营业执照', true)">标为营业执照</el-button>
              <el-popconfirm title="移除这份附件？" @confirm="act(() => api.remove(row.attachmentId), '附件已移除', true)"><template #reference><el-button link type="danger" :disabled="busy">移除</el-button></template></el-popconfirm>
            </template></el-table-column>
          </el-table>
        </section>
        <div v-if="!reviewPage" class="tools">
          <template v-if="editable"><el-button :disabled="busy" @click="save(false)">保存草稿</el-button><el-button type="primary" :loading="busy" @click="save(true)">提交审核</el-button></template>
          <el-popconfirm v-else-if="state === 'SUBMITTED'" title="撤回后可修改材料，需重新提交审核。" @confirm="reopen('withdraw')"><template #reference><el-button :disabled="busy">撤回申请</el-button></template></el-popconfirm>
          <el-button v-else-if="state === 'APPROVED' || state === 'REJECTED'" :disabled="busy" @click="reopen('change')">{{ state === 'APPROVED' ? '申请变更' : '按意见补正' }}</el-button>
        </div>
        <section v-if="q?.history?.length"><h3>申请记录</h3><el-table :data="q.history" size="small" border>
          <el-table-column label="办理结果"><template #default="{row}">{{ statuses[row.event] ?? row.event }}</template></el-table-column>
          <el-table-column label="经办人" prop="actorName" /><el-table-column label="时间"><template #default="{row}">{{ formatDateTime(row.occurredAt) }}</template></el-table-column>
          <el-table-column label="该版材料"><template #default="{row}">{{ [row.subjectName, row.licenseNumber, row.fileNames].filter(Boolean).join(' · ') || '—' }}</template></el-table-column>
          <el-table-column label="退回原因" prop="reason" />
        </el-table></section>
      </template>
    </div>
    <el-dialog :model-value="!!decision" :title="decision === 'APPROVE' ? '确认审核通过' : '退回企业补正'" width="min(460px, 94vw)" @close="decision = null">
      <p v-if="decision === 'APPROVE'">已核对本版营业执照、主体名称和统一社会信用代码？通过后请到「经营身份」逐项审核业务申请。</p>
      <el-form v-if="decision === 'APPROVE' && !license" label-position="top"><el-form-item label="确认已核对的历史营业执照" required :error="decisionError"><el-select v-model="historicLicense"><el-option v-for="f in data?.attachments.filter(a => a.purpose === 'LEGACY')" :key="f.attachmentId" :label="f.fileName" :value="f.attachmentId" /></el-select></el-form-item></el-form>
      <el-form v-if="decision === 'REJECT'" label-position="top"><el-form-item label="退回原因" required :error="decisionError"><el-input v-model="reason" type="textarea" maxlength="200" show-word-limit /></el-form-item></el-form>
      <template #footer><el-button @click="decision = null">取消</el-button><el-button type="primary" :loading="busy" @click="decide">{{ decision === 'APPROVE' ? '确认通过' : '确认退回' }}</el-button></template>
    </el-dialog>
  </component>
</template>

<style scoped>
.qualification { display: grid; gap: 16px; max-width: 1060px; }
.summary, .tools { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
.summary, section p { color: var(--el-text-color-secondary); font-size: 13px; }
.qualification :deep(.el-form) { max-width: 600px; }
h3 { margin: 0 0 10px; font-size: 15px; }
section .field-error { color: var(--el-color-danger); }
</style>
