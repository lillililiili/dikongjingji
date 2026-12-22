<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, ref, shallowRef } from 'vue'
import { http } from '@/core/http'
import { confirmAction, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import { createRentalWorkbenchApi, type RentalReviewItem, type ReviewDecision } from './rental-api'

const api = createRentalWorkbenchApi(http)
const rows = shallowRef<RentalReviewItem[]>([])
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
const selected = shallowRef<RentalReviewItem | null>(null)
const reason = ref('')
const proof = ref('')
const saving = ref(false)
const proofError = ref(false)
const labels = { VERIFY: '凭证有效', CORRECT: '退回重录', CONFIRM: '核实并确认' }

async function load(next = page.value): Promise<void> {
  if (loading.value) return
  loading.value = true
  failed.value = false
  try {
    const result = await api.reviews(next, 20)
    page.value = next
    total.value = result.total
    rows.value = result.items
  } catch (error) {
    failed.value = true
    showError(error)
  } finally {
    loading.value = false
  }
}

async function select(item: RentalReviewItem): Promise<void> {
  selected.value = item
  reason.value = ''
  proof.value = ''
  proofError.value = false
  if (!item.record.hasProof || !item.record.revision) return
  try {
    const data = await api.proof(item.orderId, item.record.revision)
    if (selected.value === item) proof.value = data.image
  } catch (error) {
    if (selected.value === item) proofError.value = true
    showError(error)
  }
}

async function decide(decision: ReviewDecision): Promise<void> {
  const item = selected.value
  if (!item?.record.revision || saving.value) return
  const text = reason.value.trim()
  if (!text) { ElMessage.warning('请填写核实依据或退回原因'); return }
  const message = decision === 'VERIFY' ? '已核对签字、日期、设备和数量。无异议且录入满 24 小时后系统将自动确认。'
    : decision === 'CONFIRM' ? '已与双方核实异议，立即按记录的实际时间确认。归还确认后订单将结束。'
      : '本版记录将停止确认，商家需更正后重新提交。'
  if (!await confirmAction({ title: labels[decision], message, confirmText: labels[decision] })) return
  saving.value = true
  try {
    await api.review(item.orderId, item.record.revision, decision, text)
    ElMessage.success('处理结果已保存')
    selected.value = null
    proof.value = ''
    await load(rows.value.length === 1 && page.value > 1 ? page.value - 1 : page.value)
  } catch (error) {
    showError(error)
    await load()
  } finally {
    saving.value = false
  }
}

onMounted(() => load())
</script>

<template>
  <PageSection title="租赁交接与归还" description="先处理客户异议。核验签收单时，请核对双方签字、设备、数量和实际时间。">
    <template #actions><el-button :loading="loading" @click="load()">刷新</el-button></template>
    <el-alert v-if="failed" type="error" :closable="false" title="待办加载失败，请刷新重试" />
    <el-table v-else v-loading="loading" :data="rows" row-key="orderId" empty-text="暂无待核验凭证或客户异议">
      <el-table-column label="待处理" width="120">
        <template #default="{ row }">
          <el-tag :type="row.record.objection ? 'danger' : 'warning'">{{ row.record.objection ? '客户异议' : '签收单核验' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="环节" width="78"><template #default="{ row }">{{ row.kind === 'RETURN' ? '归还' : '交接' }}</template></el-table-column>
      <el-table-column prop="contractNo" label="合同编号" min-width="170" />
      <el-table-column prop="productName" label="设备" min-width="140" />
      <el-table-column prop="lessorName" label="商家" min-width="150" />
      <el-table-column label="提交时间" width="170"><template #default="{ row }">{{ formatDateTime(row.record.recordedAt) }}</template></el-table-column>
      <el-table-column label="操作" width="90" fixed="right"><template #default="{ row }">
        <el-button link type="primary" @click="select(row as RentalReviewItem)">处理</el-button>
      </template></el-table-column>
    </el-table>
    <el-pagination v-if="total > 20" :total="total" :current-page="page" :page-size="20" layout="prev, pager, next" @current-change="load" />
  </PageSection>
  <el-dialog :model-value="!!selected" title="核对租赁记录" width="660px" destroy-on-close
             :close-on-click-modal="false" @close="selected = null; proof = ''">
    <template v-if="selected">
      <strong>{{ selected.productName }} · {{ selected.contractNo }}</strong>
      <p>约定租期 {{ selected.startDate }} 至 {{ selected.endDate }} · {{ selected.skuName || '默认规格' }} × {{ selected.quantity }} 台</p>
      <p>{{ selected.lessorName }} · {{ selected.kind === 'RETURN' ? '归还' : '交接' }}于 {{ formatDateTime(selected.record.occurredAt) }}</p>
      <p>{{ selected.record.note }}</p>
      <el-alert v-if="selected.record.objection" type="warning" :closable="false" :title="'客户异议 · ' + selected.record.objection" />
      <p v-if="!selected.record.hasProof">未上传签收凭证，请联系双方核实并退回重录。</p>
      <el-button v-else-if="proofError" @click="select(selected)">加载失败，重新查看凭证</el-button>
      <el-image v-else-if="proof" class="proof" :src="proof" fit="contain" :preview-src-list="[proof]" preview-teleported />
      <p v-else>正在读取签收单…</p>
      <el-input v-model="reason" type="textarea" :rows="3" placeholder="填写核实依据或退回原因，客户和商家均可查看" maxlength="300" show-word-limit />
    </template>
    <template #footer>
      <el-button :disabled="saving" @click="decide('CORRECT')">退回重录</el-button>
      <el-button v-if="selected?.record.hasProof" type="primary" :disabled="!proof" :loading="saving"
                 @click="decide(selected.record.objection ? 'CONFIRM' : 'VERIFY')">
        {{ selected.record.objection ? '核实并确认' : '凭证有效' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.proof { width: 100%; height: 300px; margin: 14px 0; background: var(--admin-surface-muted); }
p { overflow-wrap: anywhere; }
</style>
