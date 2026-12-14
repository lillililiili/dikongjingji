<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'

import RowListEditor from '@/core/ops/RowListEditor.vue'
import { formatDateTime, formatMoney } from '@/core/ui/format'
import { lineQuantityLabel, type QuoteLine } from '@/features/demand-quotes/quote-lines'

import type { PlanRequest, ServiceOrder } from './service-order-api'
import { buildPlanRequest, initialPlanForm, LIMITS, type PlanForm } from './service-order-rules'

/** 中选报价锁定金额。直接预约由服务商填写本次总费用和北京时间，两个入口均确认最新方案。 */
const props = defineProps<{
  order: ServiceOrder | null
  busy: boolean
}>()

const emit = defineEmits<{
  submit: [request: PlanRequest]
  close: []
}>()

const form = reactive<PlanForm>({ schedule: '', terms: [], note: '' })
const problem = ref('')
const feeYuan = ref('')
const revising = computed(() => props.order?.plan !== null && props.order?.plan !== undefined)
const termFields = [{ key: 'label', label: '交付约定', max: LIMITS.term, placeholder: '比如：作业后 3 天内交付成片和原片' }] as const

watch(() => props.order, (order) => {
  if (!order) return
  Object.assign(form, initialPlanForm(order))
  feeYuan.value = order.amountMinor == null ? '' : (order.amountMinor / 100).toFixed(2)
  if (order.requestedVisitAt && !order.plan) form.schedule = formatDateTime(order.requestedVisitAt).slice(0, 16)
  problem.value = ''
}, { immediate: true })

function submit(): void {
  const built = buildPlanRequest(form)
  problem.value = built.ok ? '' : built.message
  if (!built.ok) return
  if (props.order?.requestedVisitAt) {
    const value = feeYuan.value.trim()
    const amountMinor = Math.round(Number(value) * 100)
    if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value) || amountMinor < 1 || amountMinor > 10_000_000_000) {
      problem.value = '请输入有效的服务费用，最多两位小数'
      return
    }
    const visit = Date.parse(form.schedule.replace(' ', 'T') + ':00+08:00')
    if (!Number.isFinite(visit) || visit <= Date.now()) {
      problem.value = '请选择未来的服务时间'
      return
    }
    built.request.amountMinor = amountMinor
  }
  emit('submit', built.request)
}
</script>

<template>
  <el-dialog
    :model-value="order !== null"
    :title="revising ? `改方案（现在是 v${order?.plan?.version}，保存后 v${(order?.plan?.version ?? 0) + 1}）` : (order?.requestedVisitAt ? '回复预约' : '出方案')"
    width="680px"
    :close-on-click-modal="false"
    @close="emit('close')"
  >
    <template v-if="order">
      <p v-if="order.quote" class="hint">
        金额和明细就是客户选定的报价，不能改。客户确认之前可以再改方案；客户确认的必须是最新一版。
      </p>
      <el-form label-width="96px" @submit.prevent>
        <el-form-item v-if="order.requestedVisitAt" label="服务费用（元）" required>
          <el-input v-model="feeYuan" inputmode="decimal" placeholder="填写本次服务的总费用" />
        </el-form-item>
        <el-form-item v-else-if="order.quote" label="方案金额">
          <strong>{{ formatMoney(order.amountMinor) }}</strong>
          <span class="muted">（报价第 {{ order.quote.quoteVersion }} 版）</span>
        </el-form-item>
        <el-form-item v-if="order.quote" label="明细">
          <el-table :data="order.lines" size="small" border class="lines">
            <el-table-column prop="name" label="名称" min-width="140" />
            <el-table-column label="数量 × 单价" min-width="150">
              <template #default="{ row }">{{ lineQuantityLabel(row as QuoteLine) || '—' }}</template>
            </el-table-column>
            <el-table-column label="金额" width="120">
              <template #default="{ row }">{{ formatMoney(row.amountMinor) }}</template>
            </el-table-column>
          </el-table>
        </el-form-item>
        <el-form-item label="服务安排" required>
          <el-date-picker v-if="order.requestedVisitAt" v-model="form.schedule" type="datetime"
                          format="YYYY-MM-DD HH:mm" value-format="YYYY-MM-DD HH:mm" placeholder="确认服务时间（北京时间）" />
          <el-input v-else v-model="form.schedule" :maxlength="LIMITS.schedule" show-word-limit
                    placeholder="比如：11/26 上门检测，约半天" />
        </el-form-item>
        <el-form-item label="交付约定" required>
          <RowListEditor
            :model-value="form.terms"
            :fields="termFields"
            :max="LIMITS.terms"
            :new-row="() => ({ label: '' })"
            add-label="加一条"
            @update:model-value="(value: Record<string, string>[]) => (form.terms = value as Array<{ label: string }>)"
          />
          <span class="muted block">1–{{ LIMITS.terms }} 条，每条最多 {{ LIMITS.term }} 个字</span>
        </el-form-item>
        <el-form-item label="方案说明">
          <el-input v-model="form.note" type="textarea" :rows="4" :maxlength="LIMITS.note" show-word-limit
                    placeholder="选填：人员、设备、安全措施、注意事项等" />
        </el-form-item>
      </el-form>
      <el-alert v-if="problem" type="error" :title="problem" :closable="false" show-icon />
    </template>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="busy" @click="submit">{{ revising ? '保存新一版方案' : order?.requestedVisitAt ? '回复预约' : '出方案' }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.hint {
  margin: 0 0 12px;
  color: var(--admin-text-secondary);
}

.muted {
  margin-left: 8px;
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.muted.block {
  display: block;
  width: 100%;
  margin-left: 0;
}

.lines {
  width: 100%;
}
</style>
