<script setup lang="ts">
import { methodLabel } from '../../../../../packages/service-methods/options'
import { Plus } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import { newIdempotencyKey } from '@/core/http/api-client'
import { confirmAction, showError } from '@/core/ui/feedback'
import { charCount, formatMoney, minorToYuanText, yuanToMinor } from '@/core/ui/format'

import {
  DELIVERY_FILE_TYPES,
  type CurrentProviderPlan,
  type DeliveryFileType,
  type InspectionWorkbenchApi,
  type PlanPaymentOptions,
  type PublishedPlan,
  type PublishPlanRequest,
  type Reservation,
} from './inspection-workbench-api'
import {
  beijingToday,
  DEFAULT_DELIVERABLES,
  planTotalMinor,
  SERVICE_METHOD_OPTIONS,
  visitDatesError,
  type PlanItemDraft,
} from './inspection-rules'

/**
 * 出方案（publishInspectionPlan）：If-Match 是预约的版本号。客户还没确认时可以再发一版（要写变更说明），
 * 客户看到的是最新一版。明细行和交付物的编码由页面按顺序生成，操作员只填名称。
 */
const props = defineProps<{
  api: InspectionWorkbenchApi
  reservation: Reservation
  previous: CurrentProviderPlan | null
  paymentOptions: PlanPaymentOptions
}>()

const emit = defineEmits<{
  published: [plan: PublishedPlan]
  close: []
}>()

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

const today = beijingToday()
const proposedDate = props.reservation.demandSource?.firstVisitDate ?? props.reservation.preferredServiceDate
const firstDate = proposedDate && proposedDate >= today ? proposedDate : today
const previous = props.previous
const source = props.reservation.demandSource
const quoteOnly = !!source && !props.reservation.serviceId
const arrangementTitle = previous ? '调整进场安排' : '安排进场'
// 需求履约按选定报价执行。红外和人工复核是可补充的作业内容。
const lockedMethod = quoteOnly && source.serviceMethod
  ? { code: source.serviceMethod, label: methodLabel(source.serviceMethod) } : null
const extras = SERVICE_METHOD_OPTIONS.filter(item => ['THERMAL', 'MANUAL_REVIEW'].includes(item.code))
const priorMethods = previous?.serviceMethods ?? []
const methodOptions = lockedMethod ? extras : [
  ...priorMethods,
  ...SERVICE_METHOD_OPTIONS.filter(option => !priorMethods.some(method => method.code === option.code)),
]
const items: PlanItemDraft[] = previous
  ? previous.planItems.map(({ code, name, quantity, unit, unitPriceMinor }) =>
    ({ code, name, quantity, unit, unitPrice: minorToYuanText(unitPriceMinor) }))
  : props.reservation.inspectionItems.map(({ code, label }) => ({ code, name: label, quantity: 1, unit: '项', unitPrice: '' }))
if (source && !previous) {
  items.splice(0, items.length, { code: 'ITEM-1', name: quoteOnly ? source.summary || '巡检服务' : '巡检服务', quantity: 1, unit: '项', unitPrice: minorToYuanText(source.amountMinor) })
}
const deliverables: Array<{ code: string, name: string, fileType: DeliveryFileType | null }> = previous
  ? previous.deliverables.map(({ code, label, fileType }) => ({ code, name: label, fileType }))
  : quoteOnly && source.deliverablesText
    ? source.deliverablesText.split(/[、，,；;\n]+/).map(text => text.trim()).filter(Boolean).map((name, i) => ({
      code: 'D-' + (i + 1), name,
      fileType: ({ '巡检报告': 'INSPECTION_REPORT', '隐患清单': 'DEFECT_LIST', '正射影像': 'IMAGE_ARCHIVE' } as Record<string, DeliveryFileType>)[name] ?? null,
    }))
    : DEFAULT_DELIVERABLES.map(item => ({ ...item }))

const onlineDisabledReason = !props.paymentOptions.onlinePaymentEnabled ? '平台暂未开启在线支付'
  : !props.paymentOptions.merchantCanCollect ? '本机构暂未开通在线收款' : ''
// 新方案沿用平台可用的默认方式。旧版在线支付现已不可用时，须手动改选线下，避免静默变更约定。
const paymentMode = ref<PublishPlanRequest['paymentMode']>(
  previous ? (previous.paymentNodes.length ? 'NODES' : 'NONE') : (onlineDisabledReason ? 'NONE' : 'NODES'),
)
const paymentLabel = computed(() => paymentMode.value === 'NODES' ? '在线支付' : '线下结算')

const form = reactive({
  validUntil: previous?.validUntil ?? new Date(Date.now() + 3 * 86_400_000).toISOString(),
  visits: previous?.visits.length ? previous.visits.map(visit => visit.plannedDate) : [previous?.serviceDate ?? firstDate],
  arrivalTimes: previous?.visits.map(visit => visit.arrivalTime?.slice(0, 5) ?? '') ?? [''],
  summary: previous ? previous.summary ?? '' : source?.summary ?? '',
  scopeSummary: previous ? previous.scopeSummary ?? '' : (source?.scope && charCount(source.scope) <= 120 ? source.scope : ''),
  serviceMethods: previous ? previous.serviceMethods.map(method => method.code) : quoteOnly ? priorMethods.map(method => method.code) : ['DRONE'],
  reportDueHours: previous ? previous.deliveryTerms?.reportDueHours ?? null : quoteOnly ? source.reportHours ?? null : 48,
  mediaRetentionDays: previous ? previous.deliveryTerms?.mediaRetentionDays ?? null : quoteOnly ? source.archiveDays || null : 90,
  changeNote: '',
  items,
  deliverables,
})
if (form.items.length === 0) form.items.push({ code: 'ITEM-1', name: '', quantity: 1, unit: '项', unitPrice: '' })

const busy = ref(false)
/** 一次“填写-提交”用同一个幂等键，提交失败后重试不会建两版。 */
let key = newIdempotencyKey()

const total = computed(() => planTotalMinor(form.items))

const QUICK_ARRIVAL_TIMES = ['09:00', '10:00', '14:00', '15:00'] as const

function addVisit(): void {
  const last = form.visits[form.visits.length - 1] ?? firstDate
  const lastTime = form.arrivalTimes[form.arrivalTimes.length - 1] ?? ''
  form.visits.push(addDays(last, 7))
  form.arrivalTimes.push(lastTime)
}

function setArrivalTime(index: number, value: string | null | undefined): void {
  form.arrivalTimes[index] = value?.trim() ?? ''
}

function addItem(): void {
  form.items.push({ code: nextCode('ITEM', form.items), name: '', quantity: 1, unit: '项', unitPrice: '' })
}

function addDeliverable(): void {
  form.deliverables.push({ code: nextCode('D', form.deliverables), name: '', fileType: null })
}

function nextCode(prefix: string, rows: Array<{ code: string }>): string {
  let index = 1
  while (rows.some(row => row.code === `${prefix}-${index}`)) index++
  return `${prefix}-${index}`
}

/** 提交前检查，返回第一条问题。 */
function problem(): string | null {
  if (paymentMode.value === 'NODES' && onlineDisabledReason) return onlineDisabledReason + '，请改选线下结算'
  if (!form.validUntil || new Date(form.validUntil).getTime() <= Date.now()) return '有效期要晚于现在'
  const dates = visitDatesError(form.visits, today)
  if (dates) return dates
  if (quoteOnly && !form.arrivalTimes[0]) return '请填写首次进场时间'
  if (charCount(form.summary.trim()) > 1000) return '方案概述最多 1000 个字'
  if (charCount(form.scopeSummary.trim()) > 120) return '巡检范围最多 120 个字'
  if (form.items.length === 0 || form.items.length > 50) return '明细要有 1–50 行'
  for (const [index, item] of form.items.entries()) {
    if (!item.name.trim() || charCount(item.name.trim()) > 120) return `第 ${index + 1} 行明细要填名称（≤120 字）`
    if (!item.unit.trim() || charCount(item.unit.trim()) > 24) return `第 ${index + 1} 行明细要填单位（≤24 字）`
    if (yuanToMinor(item.unitPrice) === null) return `第 ${index + 1} 行明细的单价格式不对（元，最多两位小数）`
  }
  if (source && total.value !== source.amountMinor) return `方案合计须与客户选定的报价 ${formatMoney(source.amountMinor)} 一致`
  if (form.deliverables.length === 0 || form.deliverables.length > 20) return '交付物要有 1–20 项'
  for (const [index, item] of form.deliverables.entries()) {
    if (!item.name.trim() || charCount(item.name.trim()) > 120) return `第 ${index + 1} 项交付物要填名称`
  }
  if (previous && !form.changeNote.trim()) return '再发一版要写变更说明，客户会看到'
  if (charCount(form.changeNote.trim()) > 200) return '变更说明最多 200 个字'
  return null
}

function request(): PublishPlanRequest {
  const text = (value: string) => value.trim() || null
  return {
    providerId: props.reservation.providerId ?? '',
    paymentMode: paymentMode.value,
    validUntil: new Date(form.validUntil).toISOString(),
    visits: form.visits.map((plannedDate, i) => ({ plannedDate, ...(form.arrivalTimes[i] ? { arrivalTime: form.arrivalTimes[i] } : {}) })),
    summary: text(form.summary),
    scopeSummary: text(form.scopeSummary),
    serviceMethods: [
      ...(lockedMethod ? [lockedMethod] : []),
      ...methodOptions.filter((option) => form.serviceMethods.includes(option.code))
        .map((option) => ({ code: option.code, label: option.label })),
    ],
    deliveryTerms: form.reportDueHours === null && form.mediaRetentionDays === null
      ? null
      : { reportDueHours: form.reportDueHours, mediaRetentionDays: form.mediaRetentionDays },
    changeNote: previous ? text(form.changeNote) : null,
    planItems: form.items.map((item) => ({
      code: item.code,
      name: item.name.trim(),
      quantity: item.quantity,
      unit: item.unit.trim(),
      unitPriceMinor: yuanToMinor(item.unitPrice) ?? 0,
    })),
    deliverables: form.deliverables.map((item) => ({ code: item.code, name: item.name.trim(), fileType: item.fileType })),
    currency: 'CNY',
  }
}

async function submit(): Promise<void> {
  if (busy.value) return
  const issue = problem()
  if (issue) {
    ElMessage.warning(issue)
    return
  }
  const confirmed = await confirmAction({
    title: quoteOnly ? arrangementTitle : previous ? '再发一版方案' : '发布方案',
    message: `共 ${form.visits.length} 次巡检，${quoteOnly ? '中选总价' : '合计'} ${formatMoney(total.value)}，采用${paymentLabel.value}。客户在 App 确认后就不能再改。`,
    confirmText: quoteOnly ? '发送' : '发布',
  })
  if (!confirmed) return
  busy.value = true
  try {
    const plan = await props.api.publishPlan(props.reservation, request(), key)
    key = newIdempotencyKey()
    ElMessage.success(quoteOnly ? `已发送进场安排（第 ${plan.planVersion} 版）` : `已发布方案 ${plan.planNo}（第 ${plan.planVersion} 版）`)
    emit('published', plan)
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-dialog :model-value="true" :title="quoteOnly ? arrangementTitle : previous ? '再发一版方案' : '出方案'" width="860px"
             :close-on-click-modal="false" @close="emit('close')">
    <el-form label-width="88px" class="plan-form">
      <el-form-item label="有效期至">
        <div class="inline-row">
          <el-date-picker
            v-model="form.validUntil"
            type="datetime"
            format="YYYY-MM-DD HH:mm"
            value-format="YYYY-MM-DDTHH:mm:ss.SSSZ"
            :clearable="false"
            placeholder="客户要在这之前确认"
            class="valid-until-picker"
          />
          <span class="inline-hint">客户需在此时间前确认</span>
        </div>
      </el-form-item>

      <el-form-item label="巡检日期">
        <div class="rows">
          <div class="visit-list">
            <div v-for="(_, index) in form.visits" :key="`visit-${index}`" class="visit-row">
              <span class="visit-badge">第 {{ index + 1 }} 次</span>
              <el-date-picker
                v-model="form.visits[index]"
                type="date"
                value-format="YYYY-MM-DD"
                :clearable="false"
                placeholder="选择日期"
                class="visit-date-picker"
              />
              <template v-if="quoteOnly">
                <el-time-picker
                  :model-value="form.arrivalTimes[index] || null"
                  format="HH:mm"
                  value-format="HH:mm"
                  :clearable="index > 0"
                  placeholder="进场时间"
                  aria-label="进场时间"
                  class="visit-time-picker"
                  @update:model-value="(val: string | null) => setArrivalTime(index, val)"
                />
                <div class="time-presets" aria-label="常用进场时间">
                  <button
                    v-for="slot in QUICK_ARRIVAL_TIMES"
                    :key="slot"
                    type="button"
                    :class="['time-preset', { 'time-preset--active': form.arrivalTimes[index] === slot }]"
                    @click="setArrivalTime(index, slot)"
                  >
                    {{ slot }}
                  </button>
                </div>
              </template>
              <el-button
                v-if="form.visits.length > 1"
                link
                type="danger"
                class="row__remove"
                @click="form.visits.splice(index, 1); form.arrivalTimes.splice(index, 1)"
              >
                删除
              </el-button>
            </div>
          </div>
          <div class="row-actions">
            <el-button
              size="small"
              type="primary"
              plain
              :icon="Plus"
              :disabled="form.visits.length >= 52"
              @click="addVisit"
            >
              加一次（默认隔 7 天）
            </el-button>
          </div>
          <div class="hint">
            日期严格往后排，第 1 次是方案的服务日期。<template v-if="source">中选报价约定 {{ source.scheduleText }}。</template><template v-else>客户期望 {{ reservation.preferredServiceDate }}。</template>
          </div>
        </div>
      </el-form-item>

      <el-form-item label="方案概述">
        <el-input v-model="form.summary" type="textarea" :rows="2" maxlength="1000" show-word-limit placeholder="简述本次巡检作业方案与设备配置" />
      </el-form-item>

      <el-form-item label="巡检范围">
        <el-input v-model="form.scopeSummary" maxlength="120" show-word-limit placeholder="如：园区周界约 3.2 公里" />
      </el-form-item>

      <el-form-item v-if="lockedMethod" label="服务方式">
        <span>{{ lockedMethod.label }}（按中选报价执行）</span>
      </el-form-item>
      <el-form-item :label="lockedMethod ? '补充作业' : '服务方式'">
        <el-checkbox-group v-model="form.serviceMethods">
          <el-checkbox v-for="option in methodOptions" :key="option.code" :value="option.code">
            {{ option.label }}
          </el-checkbox>
        </el-checkbox-group>
      </el-form-item>

      <el-form-item label="交付约定">
        <div class="terms-bar">
          <span>报告在现场完成后</span>
          <el-input-number
            v-model="form.reportDueHours"
            :min="1"
            :max="8760"
            controls-position="right"
            class="terms-number"
          />
          <span>小时内交付，影像保存</span>
          <el-input-number
            v-model="form.mediaRetentionDays"
            :min="1"
            :max="3650"
            controls-position="right"
            class="terms-number"
          />
          <span>天</span>
        </div>
      </el-form-item>

      <el-form-item v-if="quoteOnly && source" label="中选总价">
        <div class="quoted-price">
          <strong class="quoted-price__amount">{{ formatMoney(source.amountMinor) }}</strong>
          <el-tag size="small" type="info" effect="plain">按客户中选报价执行</el-tag>
        </div>
      </el-form-item>
      <el-form-item v-else label="报价明细">
        <div class="rows">
          <div v-if="source" class="quote-banner">客户已选定第 {{ source.quoteVersion }} 版报价，方案合计须为 <strong>{{ formatMoney(source.amountMinor) }}</strong>。</div>
          <div v-for="(item, index) in form.items" :key="item.code" class="row">
            <el-input v-model="item.name" placeholder="名称" style="width: 220px" maxlength="120" />
            <el-input-number v-model="item.quantity" :min="1" :step="1" step-strictly controls-position="right" style="width: 100px" />
            <el-input v-model="item.unit" placeholder="单位" style="width: 76px" maxlength="24" />
            <el-input v-model="item.unitPrice" placeholder="单价（元）" style="width: 128px" />
            <el-button v-if="form.items.length > 1" link type="danger" @click="form.items.splice(index, 1)">删除</el-button>
          </div>
          <div class="row-actions">
            <el-button size="small" type="primary" plain :icon="Plus" :disabled="form.items.length >= 50" @click="addItem">加一行</el-button>
            <span class="total">合计 <strong>{{ formatMoney(total) }}</strong>（每行数量 × 单价）</span>
          </div>
        </div>
      </el-form-item>

      <el-form-item label="付款方式">
        <div class="rows">
          <el-radio-group v-model="paymentMode" aria-label="付款方式">
            <el-radio value="NONE">线下结算</el-radio>
            <el-radio value="NODES" :disabled="!!onlineDisabledReason">在线支付</el-radio>
          </el-radio-group>
          <div v-if="onlineDisabledReason" class="hint">
            {{ onlineDisabledReason }}。{{ paymentMode === 'NODES' ? '请改选线下结算后再发布。' : '客户确认后即可排期，费用由双方线下结算。' }}
          </div>
          <div v-else class="hint">
            {{ paymentMode === 'NODES' ? '客户支付 30% 首付款后可排期，余款按次验收后支付。' : '客户确认后即可排期，费用由双方线下结算。' }}
          </div>
        </div>
      </el-form-item>

      <el-form-item label="交付物">
        <div class="rows">
          <div v-for="(item, index) in form.deliverables" :key="item.code" class="row">
            <el-input v-model="item.name" placeholder="名称" style="width: 240px" maxlength="120" />
            <el-select v-model="item.fileType" clearable placeholder="对应文件类型" style="width: 190px">
              <el-option v-for="type in DELIVERY_FILE_TYPES" :key="type.type" :label="type.label" :value="type.type" />
            </el-select>
            <el-button v-if="form.deliverables.length > 1" link type="danger" @click="form.deliverables.splice(index, 1)">
              删除
            </el-button>
          </div>
          <div class="row-actions">
            <el-button size="small" type="primary" plain :icon="Plus" :disabled="form.deliverables.length >= 20" @click="addDeliverable">加一项</el-button>
          </div>
          <div class="hint">每次交付要按这里写的文件类型各传一份；都不写文件类型时，每次要四类文件各一份。</div>
        </div>
      </el-form-item>

      <el-form-item v-if="previous" label="变更说明">
        <el-input v-model="form.changeNote" maxlength="200" show-word-limit placeholder="这一版改了什么，客户会看到" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="busy" @click="submit">{{ quoteOnly ? '发送进场安排' : '发布方案' }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.inline-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.inline-hint {
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.valid-until-picker {
  width: 210px;
}

.rows {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  width: 100%;
}

.visit-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.visit-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
  background: #f8fafc;
}

.visit-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 56px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  background: #ecf5ff;
  color: var(--el-color-primary, #409eff);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}

.visit-date-picker {
  width: 158px !important;
}

.visit-time-picker {
  width: 128px !important;
}

.time-presets {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.time-preset {
  height: 26px;
  padding: 0 8px;
  border: 1px solid #dbe3ef;
  border-radius: 6px;
  background: #ffffff;
  color: #475569;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: all 0.15s ease;
}

.time-preset:hover {
  border-color: var(--el-color-primary, #409eff);
  color: var(--el-color-primary, #409eff);
}

.time-preset--active {
  border-color: var(--el-color-primary, #409eff);
  background: #ecf5ff;
  color: var(--el-color-primary, #409eff);
  font-weight: 600;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.row__remove {
  margin-left: auto;
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.terms-bar {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
  background: #f8fafc;
  color: var(--admin-text);
  line-height: 32px;
}

.terms-number {
  width: 106px;
}

.quoted-price {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.quoted-price__amount {
  font-size: 17px;
  font-weight: 700;
  color: #d84b00;
  font-variant-numeric: tabular-nums;
}

.quote-banner {
  padding: 6px 10px;
  border-radius: 6px;
  background: #fff7ed;
  color: #9a3412;
  font-size: 13px;
  line-height: 1.5;
}

.hint {
  font-size: 12px;
  line-height: 1.5;
  color: var(--admin-text-secondary);
}

.total {
  font-size: 13px;
  color: var(--admin-text);
}
</style>
