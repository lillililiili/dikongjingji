<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { http } from '@/core/http'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'
import { showError } from '@/core/ui/feedback'
import { createReceptionApi, type AvailableAgent, type DeskAssignment } from './support-desk-api'

const props = defineProps<{ conversationId: string; customer: string; assignment: DeskAssignment }>()
const emit = defineEmits<{ changed: [] }>()
const api = createReceptionApi(http)
const mode = ref<'transfer' | 'end' | null>(null)
const target = ref('')
const agents = ref<AvailableAgent[]>([])
const busy = ref(false)
const loading = ref(false)
const error = ref('')
let request = 0
onBeforeUnmount(() => { ++request })
const visible = computed({ get: () => mode.value !== null, set: (value: boolean) => { if (!value) close() } })
function close() {
  ++request
  mode.value = null
  loading.value = false
  busy.value = false
  error.value = ''
}
watch(() => props.assignment.version, close)
async function loadAgents() {
  const revision = ++request
  target.value = ''
  agents.value = []
  loading.value = true
  error.value = ''
  try {
    const result = await api.agents()
    if (revision === request) agents.value = result.items.filter(agent => agent.operatorId !== props.assignment.operatorId)
  } catch (failure) {
    if (revision === request) error.value = errorMessage(failure)
  } finally {
    if (revision === request) loading.value = false
  }
}
function open(action: 'transfer' | 'end') {
  mode.value = action
  error.value = ''
  if (action === 'transfer') void loadAgents()
}
async function confirm() {
  if (busy.value || !mode.value) return
  const { version } = props.assignment
  busy.value = true
  error.value = ''
  try {
    if (mode.value === 'transfer') {
      if (!target.value) return
      await api.transfer(props.conversationId, target.value, version)
    } else {
      await api.end(props.conversationId, version)
    }
    emit('changed')
    close()
  } catch (failure) {
    error.value = errorMessage(failure)
    if (failure instanceof ApiRequestError && [403, 404, 409].includes(failure.status)) {
      showError(failure)
      emit('changed')
      close()
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="assignment.canTransfer || assignment.canEnd" class="reception-actions">
    <el-button v-if="assignment.canTransfer" size="small" data-testid="reception-transfer" @click="open('transfer')">转交</el-button>
    <el-button v-if="assignment.canEnd" size="small" data-testid="reception-end" @click="open('end')">结束接待</el-button>
  </div>
  <el-dialog v-model="visible" :title="mode === 'transfer' ? '转交会话' : '结束接待'" width="min(420px, 92vw)"
    append-to-body :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy">
    <template v-if="mode === 'transfer'">
      <label class="target-label" for="support-transfer-target">将「{{ customer }}」的会话转交给</label>
      <select id="support-transfer-target" v-model="target" data-testid="transfer-target" :disabled="busy || loading || !agents.length">
        <option value="" disabled>{{ loading ? '正在查询可接待客服…' : agents.length ? '选择接手客服' : '暂无其他在线接待的客服' }}</option>
        <option v-for="agent in agents" :key="agent.operatorId" :value="agent.operatorId">
          {{ agent.displayName }} · 接待中 {{ agent.activeCount }} 人
        </option>
      </select>
      <el-button v-if="!loading && !agents.length" link type="primary" @click="loadAgents">重新查询</el-button>
    </template>
    <div v-else class="end-confirmation">
      <p>确认已处理完「{{ customer }}」的问题？</p>
      <p>结束本次接待后，系统会在聊天中自动通知客户。</p>
    </div>
    <p v-if="error" class="action-error" role="alert">{{ error }}</p>
    <template #footer>
      <el-button :disabled="busy" @click="close">取消</el-button>
      <el-button type="primary" :data-testid="mode === 'transfer' ? 'confirm-transfer' : 'confirm-end'"
        :loading="busy" :disabled="mode === 'transfer' && !target" @click="confirm">{{ mode === 'transfer' ? '确认转交' : '确认结束' }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.reception-actions { display: flex; align-items: center; gap: 5px; }
.reception-actions .el-button + .el-button { margin-left: 0; }
.target-label { display: block; margin-bottom: 8px; }
.end-confirmation p { margin: 0; line-height: 1.65; }
.end-confirmation p + p { margin-top: 6px; color: var(--admin-text-secondary); }
select { width: 100%; min-height: 38px; padding: 6px 10px; font: inherit; border: 1px solid var(--admin-border); border-radius: 5px; color: var(--admin-text); background: var(--admin-surface); }
.action-error { color: var(--el-color-danger); }
</style>
