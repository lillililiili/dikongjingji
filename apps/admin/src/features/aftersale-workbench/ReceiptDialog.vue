<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, reactive, ref, watch } from 'vue'

import { confirmAction, showError } from '@/core/ui/feedback'
import { formatYuan, minorToYuan, yuanToMinor } from '@/core/ui/money'

import {
  LIMITS,
  needsRefresh,
  receiptAmountError,
  receiptNoteError,
  type Aftersale,
  type AftersaleApi,
  type ReceiptRestockLine,
} from './aftersale-api'

/**
 * 确认收货并退款：金额默认是申请金额，可以少退（要写说明），不能多于申请金额；
 * 有退货行（returnLines）时按行录入完好入库件数（0..returnQuantity），退款到账后按件精准加回可售库存。
 */
const props = defineProps<{
  api: AftersaleApi
  aftersale: Aftersale | null
}>()

const emit = defineEmits<{
  close: []
  done: [next: Aftersale]
  stale: []
}>()

const form = reactive({
  amount: '',
  note: '',
  writtenOff: false,
  restockByLine: {} as Record<string, number | null>,
})
const errors = reactive({ amount: '', note: '', restock: '' })
const submitting = ref(false)

const requested = computed(() => props.aftersale?.requestedMinor ?? 0)
const amountMinor = computed(() => yuanToMinor(form.amount))
const partial = computed(() => amountMinor.value !== null && amountMinor.value < requested.value)

const inspectRows = computed(() => {
  const current = props.aftersale
  if (!current || !current.returnLines || current.returnLines.length === 0) return []
  const byId = new Map(current.lines.map((line) => [line.lineId, line]))
  return current.returnLines.map((item) => {
    const orderLine = byId.get(item.lineId)
    return {
      lineId: item.lineId,
      productName: orderLine?.productName ?? '退货商品',
      skuName: orderLine?.skuName ?? '',
      unitAmountMinor: orderLine?.unitAmountMinor ?? 0,
      returnQuantity: item.returnQuantity,
    }
  })
})

const returnGoodsSubtotalMinor = computed(() =>
  inspectRows.value.reduce((sum, row) => sum + row.returnQuantity * row.unitAmountMinor, 0))
/** 申请金额低于所退商品原货款：说明订单此前已发生过部分退款，入库件数不自动预填，强制商家清点后手填。 */
const hasPriorPartialRefund = computed(() =>
  inspectRows.value.length > 0 && requested.value < returnGoodsSubtotalMinor.value)

const totalReturnQty = computed(() =>
  inspectRows.value.reduce((sum, row) => sum + row.returnQuantity, 0))
const allRestockFilled = computed(() =>
  inspectRows.value.every((row) => {
    const raw = form.restockByLine[row.lineId]
    return typeof raw === 'number' && Number.isFinite(raw)
  }))
const totalRestockQty = computed(() =>
  inspectRows.value.reduce((sum, row) => sum + (lineRestockValue(row.lineId, row.returnQuantity) ?? 0), 0))
const damagedQty = computed(() =>
  allRestockFilled.value ? Math.max(0, totalReturnQty.value - totalRestockQty.value) : 0)

function lineRestockValue(lineId: string, maxQty: number): number | undefined {
  const raw = form.restockByLine[lineId]
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.min(maxQty, Math.max(0, Math.trunc(raw)))
    : undefined
}

function setLineRestockQty(lineId: string, maxQty: number, next: number | null | undefined): void {
  if (next === null || next === undefined || !Number.isFinite(next)) {
    form.restockByLine[lineId] = null
    return
  }
  form.restockByLine[lineId] = Math.min(maxQty, Math.max(0, Math.trunc(next)))
  errors.restock = ''
}

watch(() => props.aftersale, (aftersale) => {
  if (!aftersale) return
  form.amount = String(minorToYuan(aftersale.requestedMinor) ?? '')
  form.note = ''
  form.writtenOff = false
  const byId = new Map(aftersale.lines.map((line) => [line.lineId, line]))
  const returnSubtotal = (aftersale.returnLines ?? []).reduce(
    (sum, item) => sum + item.returnQuantity * (byId.get(item.lineId)?.unitAmountMinor ?? 0),
    0,
  )
  const needsManualInspect = aftersale.requestedMinor < returnSubtotal
  const initial: Record<string, number | null> = {}
  for (const line of aftersale.returnLines ?? []) {
    initial[line.lineId] = needsManualInspect ? null : line.returnQuantity
  }
  form.restockByLine = initial
  errors.amount = ''
  errors.note = ''
  errors.restock = ''
}, { immediate: true })

async function submit(): Promise<void> {
  const aftersale = props.aftersale
  if (!aftersale || submitting.value) return
  const amount = amountMinor.value
  errors.amount = receiptAmountError(amount, requested.value) ?? ''
  errors.note = receiptNoteError(amount, requested.value, form.note) ?? ''
  const hasLines = inspectRows.value.length > 0
  errors.restock = hasLines && !allRestockFilled.value
    ? '请清点包裹后手动填写每项商品的完好入库件数'
    : ''
  if (errors.amount || errors.note || errors.restock || amount === null) return

  const restockLines: ReceiptRestockLine[] | undefined = hasLines
    ? inspectRows.value.map((row) => ({
      lineId: row.lineId,
      restockQuantity: lineRestockValue(row.lineId, row.returnQuantity) ?? 0,
    }))
    : undefined
  const anyRestock = hasLines ? totalRestockQty.value > 0 : !form.writtenOff

  const stockSummary = hasLines
    ? (totalRestockQty.value > 0
      ? `退款到账后将加回可售库存 ${totalRestockQty.value} 件${damagedQty.value > 0 ? `（另有 ${damagedQty.value} 件按报废不入库）` : ''}。`
      : '商品全部按损坏报废处理，退款后不加回可售库存。')
    : (form.writtenOff ? '商品按损坏报废处理，退款后不加回可售库存。' : '退款到账后这批商品加回可售库存。')

  const confirmed = await confirmAction({
    title: '确认收货并退款',
    message: `已收到售后 ${aftersale.aftersaleNo} 寄回的商品，给买家退 ${formatYuan(amount)}`
      + `${partial.value ? `（少于申请的 ${formatYuan(requested.value)}，买家能看到你的说明）` : ''}。`
      + stockSummary
      + '钱经平台支付渠道原路退回买家的微信，提交后不能撤回。',
    confirmText: '确认退款',
    danger: true,
  })
  if (!confirmed) return
  submitting.value = true
  try {
    const next = await props.api.confirmReceipt(aftersale, amount, form.note, anyRestock, restockLines)
    ElMessage.success(next.refund?.status === 'SUCCEEDED'
      ? '退款已到账'
      : '退款已发起，到账以微信的退款结果为准，一般几分钟内更新')
    emit('done', next)
  } catch (failure) {
    showError(failure)
    if (needsRefresh(failure)) emit('stale')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="aftersale !== null"
    :title="aftersale ? `确认收货并退款：${aftersale.aftersaleNo}` : ''"
    width="540px"
    :close-on-click-modal="false"
    @close="emit('close')"
  >
    <el-form v-if="aftersale" label-width="88px" @submit.prevent>
      <el-form-item label="订单实付">{{ formatYuan(aftersale.paidMinor) }}</el-form-item>
      <el-form-item label="申请金额">
        <strong>{{ formatYuan(aftersale.requestedMinor) }}</strong>
        <span class="receipt__hint">退款不能超过这个数</span>
      </el-form-item>
      <el-form-item label="退款金额" required :error="errors.amount">
        <el-input v-model="form.amount" class="receipt-amount" placeholder="单位：元">
          <template #prefix>¥</template>
        </el-input>
      </el-form-item>
      <el-form-item v-if="inspectRows.length > 0" label="验收入库" required :error="errors.restock">
        <div class="receipt__lines">
          <el-alert
            v-if="hasPriorPartialRefund"
            type="warning"
            :closable="false"
            show-icon
            class="receipt-prior-refund-warning"
            title="该订单此前已发生过部分退款，请清点包裹内实际收到的商品件数后手动填写完好入库数。"
          />
          <div v-for="row in inspectRows" :key="row.lineId" class="receipt__line" :data-line-id="row.lineId">
            <div class="receipt__line-info">
              <div class="receipt__line-name">{{ row.productName }}</div>
              <div class="receipt__line-sub">{{ row.skuName }} · 申请退回 {{ row.returnQuantity }} 件</div>
            </div>
            <el-input-number
              :model-value="lineRestockValue(row.lineId, row.returnQuantity)"
              :min="0"
              :max="row.returnQuantity"
              :step="1"
              step-strictly
              size="small"
              placeholder="请手填"
              class="receipt-restock-qty"
              @update:model-value="(val) => setLineRestockQty(row.lineId, row.returnQuantity, val)"
            />
          </div>
          <div class="receipt__hint receipt__hint--block">
            完好可重新售卖的件数将在退款到账后自动加回可售库存{{ damagedQty > 0 ? `（当前有 ${damagedQty} 件损坏不入库）` : '' }}
          </div>
        </div>
      </el-form-item>
      <el-form-item v-else label="库存">
        <el-checkbox v-model="form.writtenOff" class="receipt-written-off">商品已损坏报废，不加回可售库存</el-checkbox>
        <div class="receipt__hint receipt__hint--block">不勾时退款到账后这批商品按原件数回到可售数</div>
      </el-form-item>
      <el-form-item label="说明" :required="partial" :error="errors.note">
        <el-input v-model="form.note" class="receipt-note" type="textarea" :rows="2" :maxlength="LIMITS.note"
                  show-word-limit :placeholder="partial ? '少退的原因，买家能看到，比如：缺少充电器' : '可空（有破损报废时建议记录原因）'" />
      </el-form-item>
    </el-form>
    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="退款经平台支付渠道（微信支付）原路退回买家，平台不经手资金；到账以微信的退款结果为准。"
    />
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="danger" :loading="submitting" @click="submit">确认收货并退款</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.receipt__hint {
  margin-left: 8px;
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.receipt__hint--block {
  display: block;
  width: 100%;
  margin-left: 0;
  line-height: 1.5;
}

.receipt__lines {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 8px;
}

.receipt__line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.receipt__line-info {
  min-width: 0;
  flex: 1;
  line-height: 1.4;
}

.receipt__line-name {
  font-size: 13px;
  font-weight: 600;
}

.receipt__line-sub {
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
