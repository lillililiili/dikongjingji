<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'

import { confirmAction, showError } from '@/core/ui/feedback'

import {
  buildRecordRequest,
  QUOTE_LIMITS,
  type RentalOrder,
  type RentalWorkbenchApi,
} from './rental-api'

/** 录入交接 / 归还记录：录完等客户在 App 里确认；客户确认之前可以再录（覆盖上一次）。 */
const props = defineProps<{
  api: Pick<RentalWorkbenchApi, 'recordHandover' | 'recordReturn'>
  order: RentalOrder | null
  kind: 'handover' | 'return'
}>()

const emit = defineEmits<{
  changed: [order: RentalOrder]
  close: []
}>()

const note = ref('')
const occurredAt = ref<Date | null>(null)
const problem = ref('')
const busy = ref(false)
const proof = ref('')
const reading = ref(false)
const fileKey = ref(0)

function selectProof(event: Event): void {
  const file = (event.target as HTMLInputElement).files?.[0]
  proof.value = ''
  problem.value = ''
  if (!file) return
  if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 2 * 1024 * 1024 || file.size === 0) {
    problem.value = '请选择不超过 2 MB 的 JPG 或 PNG 签收单'
    fileKey.value++
    return
  }
  const key = fileKey.value
  const reader = new FileReader()
  reading.value = true
  reader.onloadend = () => {
    if (key !== fileKey.value) return
    reading.value = false
    if (typeof reader.result === 'string') proof.value = reader.result
    else problem.value = '签收单读取失败，请重新选择'
  }
  reader.readAsDataURL(file)
}

const label = computed(() => (props.kind === 'handover' ? '交接' : '归还'))
const existing = computed(() => (props.kind === 'handover' ? props.order?.handoverRecord : props.order?.returnRecord))

watch(() => props.order, (order) => {
  fileKey.value++
  reading.value = false
  proof.value = ''
  if (!order) return
  note.value = existing.value?.note ?? ''
  occurredAt.value = existing.value ? new Date(existing.value.occurredAt) : null
  problem.value = ''
}, { immediate: true })

async function submit(): Promise<void> {
  const order = props.order
  if (!order || busy.value || reading.value) return
  if (!proof.value && existing.value?.hasProof) {
    problem.value = '改录含凭证的记录，请重新上传对应的签收单'
    return
  }
  const earliest = props.kind === 'handover' ? order.payment.paidAt : order.rentStartedAt
  if (earliest && occurredAt.value && occurredAt.value.getTime() < Date.parse(earliest)) {
    problem.value = props.kind === 'handover' ? '交接不能早于付款时间' : '归还不能早于实际交接时间'
    return
  }
  const built = buildRecordRequest(note.value, occurredAt.value)
  if (!built.ok) {
    problem.value = built.message
    return
  }
  problem.value = ''
  if (proof.value) built.request.proof = proof.value
  if (existing.value?.revision) built.request.previousRevision = existing.value.revision
  const confirmed = await confirmAction({
    title: `确认录入${label.value}记录`,
    message: proof.value
      ? '客户可确认或提出异议。签收单经平台核验且无异议，本次提交满 24 小时后自动确认。'
      : '未上传签收单，必须由客户手动确认。确定继续提交吗？',
    confirmText: '提交',
  })
  if (!confirmed) return
  busy.value = true
  try {
    const next = props.kind === 'handover'
      ? await props.api.recordHandover(order.rentalOrderId, built.request)
      : await props.api.recordReturn(order.rentalOrderId, built.request)
    ElMessage.success(`已录入${label.value}记录，等客户在 App 里确认`)
    emit('changed', next)
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-dialog :model-value="order !== null" :title="`录入${label}记录`" width="520px" :close-on-click-modal="false"
             @close="emit('close')">
    <el-form label-width="80px">
      <p>按实际{{ label }}时间{{ kind === 'handover' ? '开始' : '停止' }}计租。未选时间时使用本次提交时间。</p>
      <el-form-item :label="`${label}时间`">
        <el-date-picker v-model="occurredAt" type="datetime" placeholder="不选就是现在" />
      </el-form-item>
      <el-form-item label="说明" required>
        <el-input v-model="note" type="textarea" :rows="4" :maxlength="QUOTE_LIMITS.recordNote" show-word-limit
                  placeholder="设备编号、配件、外观等，比如：机身编号 RD-0012，电池 2 块，外观无划痕" />
      </el-form-item>
      <el-form-item label="签收凭证">
        <div class="proof">
          <input :key="fileKey" data-testid="rental-proof-file" type="file" accept="image/jpeg,image/png"
                 aria-label="上传签收单" :disabled="busy || reading" @change="selectProof" />
          <img v-if="proof" :src="proof" alt="本次签收单预览" />
          <span>上传双方签字、含日期和设备信息的签收单。仅限 JPG、PNG，最大 2 MB、1200 万像素。</span>
          <span>平台核验通过且无异议，提交满 24 小时自动确认。未上传时需客户手动确认。</span>
        </div>
      </el-form-item>
    </el-form>
    <p v-if="problem" class="problem">{{ problem }}</p>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :disabled="reading" :loading="busy" @click="submit">提交</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.proof { min-width: 0; display: grid; gap: 8px; line-height: 1.6; font-size: 13px; color: var(--admin-text-secondary); }
.proof input { max-width: 100%; }
.proof img { max-width: 100%; max-height: 124px; }
.problem {
  margin: 0;
  color: var(--el-color-danger);
  font-size: 13px;
}
</style>
