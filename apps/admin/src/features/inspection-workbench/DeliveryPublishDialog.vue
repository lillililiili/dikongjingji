<script setup lang="ts">
import { InfoFilled, Plus } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, nextTick, reactive, ref } from 'vue'

import { newIdempotencyKey } from '@/core/http/api-client'
import { errorMessage } from '@/core/http/api-error'
import { confirmAction } from '@/core/ui/feedback'

import DeliveryFileList from './DeliveryFileList.vue'
import { countValid, deliverySlots, metricError, quantityError, type ResultMetric } from './delivery-draft'
import { deliveryMeasuresError, freshUploadKeys, reworkNotice } from './inspection-rules'
import type {
  CurrentProviderPlan, DeliveryFileType, InspectionWorkbenchApi, IssueGroupBy, PublishDeliveryRequest, ServiceOrder, ServiceVisit,
} from './inspection-workbench-api'

const props = defineProps<{
  api: InspectionWorkbenchApi
  order: Pick<ServiceOrder, 'serviceOrderNo' | 'serviceSnapshot'>
  visit: ServiceVisit
  plan: CurrentProviderPlan
}>()
const emit = defineEmits<{ published: [], close: [] }>()

const files = reactive(deliverySlots(props.plan.deliverables))
const untyped = props.plan.deliverables.filter(item => !item.fileType).map(item => item.label)
const defectList = files.find(file => file.type === 'DEFECT_LIST')
const showTowers = ref(files.some(file => file.type === 'POINT_KML'))
const isRework = props.visit.status === 'REWORK'
const title = props.order.serviceSnapshot.serviceTitle || props.plan.serviceMethods.map(method => method.label).join('、')
const form = reactive({
  inspectedLengthMeters: null as number | null,
  towerCount: null as number | null,
  metrics: [] as ResultMetric[],
  issueGroupBy: 'SEVERITY' as IssueGroupBy,
  issues: [] as Array<{ groupCode: string, groupName: string, count: number | null }>,
})
const panel = ref<HTMLElement>()
const submitted = ref(false)
const confirming = ref(false)
const publishing = ref(false)
const busy = computed(() => confirming.value || publishing.value)
const uploading = ref<DeliveryFileType | null>(null)
const failure = ref('')
const uploaded = computed(() => files.filter(file => file.fileId).length)
const issueCount = computed(() => form.issues.reduce((sum, issue) => sum + (issue.count ?? 0), 0))
const measureCount = computed(() => form.metrics.length + Number(form.inspectedLengthMeters != null) + Number(form.towerCount != null))
const issuesText = computed(() => issueCount.value ? `发现 ${issueCount.value} 处问题` : '未发现问题')
// 清单一行可能覆盖多个问题，只做核对提示，不替操作员改写客户可见的统计。
const discrepancy = computed(() => defectList && countValid(defectList.count) && defectList.count !== issueCount.value
  ? `缺陷清单填了 ${defectList.count} 项，问题统计为 ${issueCount.value} 处，请核对差异。` : '')
const measuresError = computed(() => {
  if (form.inspectedLengthMeters != null && !countValid(form.inspectedLengthMeters)) return '巡检长度请填写非负整数，单位为米'
  if (form.towerCount != null && !countValid(form.towerCount)) return '杆塔数量请填写非负整数，单位为基'
  return deliveryMeasuresError({ ...form, metricCount: form.metrics.length })
})
const issuesError = computed(() => {
  if (form.issues.some(row => !row.groupName.trim())) return '请填写问题分组名称'
  if (form.issues.some(row => !countValid(row.count))) return '每组问题数量请填写非负整数'
  if (!countValid(issueCount.value)) return '问题总数超过上限，请检查各组数量'
  return null
})
const problem = computed(() => {
  for (const file of files) {
    if (!file.pending) return `请选择${file.label}文件`
    const invalid = quantityError(file, form.towerCount)
    if (invalid) return invalid
  }
  return measuresError.value || form.metrics.map(metricError).find(Boolean) || issuesError.value
})

let metricNo = 0
let groupNo = 0
function addMetric() {
  form.metrics.push({ code: 'M-' + ++metricNo, label: '', value: null, unit: '' })
  focusLast('.metric-row')
}

function addIssue() {
  form.issues.push({ groupCode: 'G-' + ++groupNo, groupName: '', count: 1 })
  focusLast('.issue-row')
}

async function focusLast(selector: string) {
  await nextTick()
  const rows = panel.value?.querySelectorAll(selector)
  rows?.item(rows.length - 1)?.querySelector('input')?.focus()
}

async function showFirstError() {
  await nextTick()
  panel.value?.querySelector('.invalid')?.scrollIntoView?.({ block: 'nearest' })
}

async function cancel() {
  if (busy.value) return
  const dirty = files.some(f => f.pending || f.count != null) || measureCount.value || form.issues.length
  if (!dirty || await confirmAction({
    title: '放弃本次编辑？', message: '关闭后不会发布交付，重新打开需要重新选择文件并填写结果。', confirmText: '放弃编辑',
  })) emit('close')
}

// 调用前已检查每个必填项及上传结果，不把空白输入转换成实际的 0。
function request(): PublishDeliveryRequest {
  return {
    towerCount: form.towerCount,
    inspectedLengthMeters: form.inspectedLengthMeters,
    metrics: form.metrics.map(metric => ({
      code: metric.code, label: metric.label.trim(), value: metric.value!, unit: metric.unit.trim(),
    })),
    issueCount: issueCount.value,
    issueGroupBy: form.issueGroupBy,
    issueSummary: form.issues.map(issue => ({
      groupCode: issue.groupCode, groupName: issue.groupName.trim(), count: issue.count!,
    })),
    files: files.map(file => ({
      fileId: file.fileId!, type: file.type, displayName: file.pending!.originalName,
      pointCount: file.type === 'POINT_KML' ? file.count : null,
      itemCount: file.type === 'POINT_KML' ? null : file.count,
    })),
  }
}

let lastAttempt: { payload: string, key: string } | undefined
async function submit() {
  if (busy.value) return
  submitted.value = true
  if (problem.value) return showFirstError()
  confirming.value = true
  try {
    const confirmed = await confirmAction({
      title: `确认${isRework ? '重新' : ''}发布第 ${props.visit.visitNo} 次巡检交付？`,
      message: `服务单 ${props.order.serviceOrderNo}，共 ${files.length} 份文件、${measureCount.value} 项巡检结果，${issuesText.value}。`
        + discrepancy.value + (isRework ? '本次文件将整组替换原交付。' : '') + '客户可在 App 查看并验收，发布后无法撤回。',
      confirmText: '上传并发布',
    })
    if (!confirmed) return
    confirming.value = false
    publishing.value = true
    failure.value = ''
    for (const file of files) {
      if (file.fileId) continue
      uploading.value = file.type
      file.error = ''
      try {
        file.fileId = await props.api.uploadDeliveryFile(props.visit.id, file.pending!)
      } catch (error) {
        // 对象存储拒绝过的文件需要新的上传凭证，其余已通过校验的文件可复用。
        file.pending = freshUploadKeys(file.pending!, newIdempotencyKey)
        file.error = errorMessage(error)
        await showFirstError()
        return
      }
    }
    uploading.value = null
    const body = request()
    const payload = JSON.stringify(body)
    // 响应超时后重发相同内容沿用原键。编辑内容或替换文件后是另一条命令。
    if (payload !== lastAttempt?.payload) lastAttempt = { payload, key: newIdempotencyKey() }
    await props.api.publishDelivery(props.visit, body, lastAttempt.key)
    ElMessage.success(`第 ${props.visit.visitNo} 次巡检已交付，待客户验收`)
    emit('published')
  } catch (error) {
    failure.value = errorMessage(error)
  } finally {
    confirming.value = false
    publishing.value = false
    uploading.value = null
  }
}
</script>

<template>
  <el-dialog :model-value="true" :title="`第 ${visit.visitNo} 次巡检：上传交付并发布`" width="880px"
             :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy" :before-close="cancel">
    <template #header>
      <div class="delivery-heading">
        <strong>第 {{ visit.visitNo }} 次巡检{{ isRework ? '重新交付' : '交付' }}</strong>
        <span v-if="title" class="service-title" :title="title">{{ title }}</span>
        <span>计划日期 {{ visit.plannedDate }}</span>
      </div>
    </template>
    <div ref="panel" class="delivery">
      <div v-if="isRework" class="notice">{{ reworkNotice(visit) || '客户已退回整改' }}　请重新提交本次全部文件。</div>
      <el-form :disabled="busy" @submit.prevent>
        <DeliveryFileList :files="files" :tower-count="form.towerCount" :uploading="uploading" :busy="busy"
                          :submitted="submitted">
          <p v-if="untyped.length" class="plan-note">
            {{ untyped.join('、') }}未约定文件格式，{{ untyped.length === plan.deliverables.length
              ? '请按以下四类分别提交。' : '请核对以下文件是否包含相关内容。' }}
          </p>
        </DeliveryFileList>

        <el-form-item class="result-section">
          <section class="section" aria-label="巡检结果">
            <div class="section-title">
              <h3>巡检结果</h3>
              <span class="hint">按实际作业填写，至少填一项</span>
              <div class="actions">
                <el-button v-if="!showTowers" link type="primary" :icon="Plus" @click="showTowers = true">杆塔数量</el-button>
                <el-button link type="primary" :icon="Plus" :disabled="form.metrics.length >= 12" @click="addMetric">添加指标</el-button>
              </div>
            </div>
            <div class="measures">
              <div class="field">
                巡检长度
                <el-input-number v-model="form.inspectedLengthMeters" :controls="false" aria-label="巡检长度"
                                 :placeholder="order.serviceSnapshot.lineLengthMeters ? '实际长度（预约 ' + order.serviceSnapshot.lineLengthMeters + ' 米）' : '实际长度'">
                  <template #suffix>米</template>
                </el-input-number>
              </div>
              <div v-if="showTowers" class="field">
                杆塔数量
                <el-input-number v-model="form.towerCount" :controls="false" placeholder="选填" aria-label="杆塔数量">
                  <template #suffix>基</template>
                </el-input-number>
              </div>
            </div>
            <div v-if="submitted && measuresError" class="invalid">{{ measuresError }}</div>
            <div v-for="(metric, index) in form.metrics" :key="metric.code" class="metric-row">
              <el-input v-model="metric.label" placeholder="指标名称，如巡检设备" maxlength="40" aria-label="指标名称" />
              <el-input-number v-model="metric.value" :controls="false" placeholder="数值" aria-label="指标数值" />
              <el-input v-model="metric.unit" placeholder="单位，如台" maxlength="16" aria-label="指标单位" />
              <el-button link type="danger" @click="form.metrics.splice(index, 1)">删除</el-button>
              <div v-if="submitted && metricError(metric)" class="invalid">{{ metricError(metric) }}</div>
            </div>
          </section>
        </el-form-item>

        <section class="section" aria-label="问题统计">
          <div class="section-title">
            <h3>问题统计</h3>
            <span class="hint" aria-live="polite">{{ form.issues.length ? '共 ' + issueCount + ' 处' : '未发现问题' }}</span>
            <div class="actions">
              <el-button link type="primary" :icon="Plus" :disabled="form.issues.length >= 20" @click="addIssue">添加问题</el-button>
            </div>
          </div>
          <template v-if="form.issues.length">
            <el-radio-group v-model="form.issueGroupBy" aria-label="问题分组方式" size="small">
              <el-radio-button value="SEVERITY">按严重程度</el-radio-button>
              <el-radio-button value="CATEGORY">按问题类别</el-radio-button>
            </el-radio-group>
            <div v-for="(issue, index) in form.issues" :key="issue.groupCode" class="issue-row">
              <el-input v-model="issue.groupName" aria-label="分组名称" maxlength="40"
                        :placeholder="form.issueGroupBy === 'SEVERITY' ? '严重程度，如一般隐患' : '问题类别，如设备过热'" />
              <el-input-number v-model="issue.count" aria-label="问题数量" :controls="false" placeholder="数量">
                <template #suffix>处</template>
              </el-input-number>
              <el-button link type="danger" @click="form.issues.splice(index, 1)">删除</el-button>
            </div>
            <div v-if="submitted && issuesError" class="invalid">{{ issuesError }}</div>
          </template>
          <div v-if="discrepancy && !issuesError" class="notice" role="status">{{ discrepancy }}</div>
        </section>
      </el-form>
    </div>
    <template #footer>
      <div class="delivery-footer">
        <div class="feedback" role="status">
          <span v-if="confirming">请确认交付内容</span>
          <span v-else-if="uploading">正在上传第 {{ uploaded + 1 }} / {{ files.length }} 份文件并校验</span>
          <span v-else-if="publishing">正在发布…</span>
          <span v-else-if="submitted && problem" class="invalid">{{ problem }}</span>
          <span v-else-if="failure" class="invalid">{{ failure }}</span>
          <span v-else-if="files.some(f => f.error && f.pending)" class="invalid">上传失败，重试会跳过已上传文件</span>
          <span v-else><el-icon><InfoFilled /></el-icon> 发布后客户可下载文件并验收</span>
        </div>
        <div>
          <el-button :disabled="busy" @click="cancel">取消</el-button>
          <el-button type="primary" :loading="busy" @click="submit">上传并发布</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.delivery-heading, .section-title, .actions, .delivery-footer, .field {
  display: flex;
  align-items: center;
  gap: 10px;
}

.delivery-heading {
  margin-right: 32px;
  font-size: 13px;
  color: var(--admin-text-secondary);
  line-height: 24px;
  flex-wrap: wrap;
  gap: 2px 16px;
}
.delivery-heading strong { font-size: 17px; color: var(--admin-heading); }
.service-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: min(36vw, 340px); }
.delivery { color: var(--admin-text); }
.plan-note, .notice { margin: 0 0 12px; line-height: 1.6; overflow-wrap: anywhere; }
.plan-note { font-size: 13px; color: var(--admin-text-secondary); }
.notice { padding: 10px 12px; color: #924b0e; background: #fff7e6; border-radius: 4px; }
.section .notice { margin: 10px 0 0; }
.result-section { margin: 0; }
.section {
  width: 100%;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--admin-border-subtle);
  line-height: 1.5;
}
.section-title { flex-wrap: wrap; gap: 4px 12px; }
.section-title:not(:last-child) { margin-bottom: 12px; }
h3 { margin: 0; font-size: 15px; }
.hint, .feedback { font-size: 13px; color: var(--admin-text-secondary); }
.actions { margin-left: auto; }
.actions .el-button { margin: 0; color: var(--admin-brand-text); }
.actions .el-button.is-disabled { color: var(--admin-text-muted); }
.measures, .issue-row, .metric-row { display: grid; gap: 10px 16px; align-items: center; }
.measures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.field { white-space: nowrap; }
.field .el-input-number, .issue-row .el-input-number, .metric-row .el-input-number { width: 100%; min-width: 0; }
.issue-row, .metric-row { margin-top: 10px; }
.metric-row { grid-template-columns: 2fr 1fr 1fr auto; }
.issue-row { grid-template-columns: 2fr 1fr auto; }
.invalid {
  color: var(--el-color-danger-dark-2);
  font-size: 13px;
  grid-column: 1 / -1;
  line-height: 1.6;
}
.delivery-footer { justify-content: space-between; line-height: 1.5; flex-wrap: wrap; }
.delivery-footer > :last-child { margin-left: auto; }
.feedback { text-align: left; flex: 1 1 200px; overflow-wrap: anywhere; }
.feedback .el-icon { vertical-align: -2px; color: var(--admin-brand-text); }

@media (max-width: 620px) {
  .service-title { max-width: 100%; }
  .measures { grid-template-columns: minmax(0, 1fr); }
  .section-title { column-gap: 8px; }
  .result-section .hint { order: 1; width: 100%; }
  .metric-row, .issue-row { grid-template-columns: 1fr 1fr auto; gap: 8px; }
  .metric-row > :first-child { grid-column: 1 / -1; }
  .issue-row { grid-template-columns: minmax(0, 1fr) 84px auto; }
  .feedback { font-size: 12px; }
}
</style>
