<script setup lang="ts">
import { computed, ref } from 'vue'
import { BUSINESS_STATUS, BUSINESS_TYPES, type BusinessDecision, type BusinessKind } from '@/core/auth/business'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { notifyRecorded } from '@/core/ui/feedback'
import type { OwnOrganization } from '../organization-self/organization-self-api'
import { createOrganizationApi, type OpsOrganization } from './organization-api'

const props = defineProps<{ org: OpsOrganization, self?: boolean }>()
const emit = defineEmits<{ reload: [], applied: [data: OwnOrganization] }>()
const api = createOrganizationApi(http)
const items = computed(() => BUSINESS_TYPES.map(item => ({
  ...item, entry: props.org.businessIdentities?.find(b => b.kind === item.kind),
})))
const eligible = computed(() => props.org.status === 'ACTIVE' && !!props.org.qualificationReviewedAt)
const actions = { APPLY: '提交申请', OPEN: '直接开通', APPROVE: '审核通过', REJECT: '驳回申请' }
type Action = BusinessDecision | 'APPLY'
const draft = ref<{ kind: BusinessKind, label: string, action: Action, version: number, orgId: string }>()
const reason = ref('')
const error = ref('')
const busy = ref(false)

function begin(item: typeof items.value[number], action: Action) {
  reason.value = ''
  error.value = ''
  draft.value = { kind: item.kind, label: item.label, action, version: item.entry?.version ?? 0, orgId: props.org.organizationId }
}

async function submit() {
  const item = draft.value
  if (!item || item.orgId !== props.org.organizationId || busy.value) return
  if (item.action === 'REJECT' && !reason.value.trim()) {
    error.value = '请填写驳回原因'
    return
  }
  busy.value = true
  error.value = ''
  try {
    if (item.action === 'APPLY') {
      const data = await http.put<OwnOrganization>('/api/v1/provider/organization/business-identities/' + item.kind,
        { action: item.action, version: item.version })
      emit('applied', data)
    } else {
      await api.decideBusiness(item.orgId, item.kind, item.action, item.version, reason.value.trim() || undefined)
      emit('reload')
    }
    notifyRecorded(item.label + ' · ' + actions[item.action], '经营身份')
    draft.value = undefined
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section data-testid="business-panel" class="business-panel">
    <h3>经营身份</h3>
    <p v-if="!eligible">请先完成企业资质审核。每项经营身份分别开通，企业采购成员单独授权。</p>
    <p v-else-if="self">可申请多项业务。审核通过后刷新页面，工作台会显示对应功能。</p>
    <p v-else>审核企业申请的业务。对未申请的身份，请先核实经营意愿和资质再直接开通。</p>
    <div v-for="item in items" :key="item.kind" class="business-row" :data-testid="'business-' + item.kind">
      <div class="business-info">
        <strong :style="{ color: item.color }">{{ item.label }}</strong>
        <span>{{ item.hint }}</span>
        <span v-if="item.entry?.reason" class="reason">驳回原因　{{ item.entry.reason }}</span>
      </div>
      <div class="business-actions">
        <el-tag v-if="item.entry" :type="item.entry.status === 'ACTIVE' ? 'success' : item.entry.status === 'PENDING' ? 'warning' : 'danger'">
          {{ item.entry.status === 'PENDING' && !eligible ? '待资质通过' : BUSINESS_STATUS[item.entry.status] }}
        </el-tag>
        <span v-else>未申请</span>
        <template v-if="org.status === 'ACTIVE'">
          <el-button v-if="self && (!item.entry || item.entry.status === 'REJECTED')" type="primary" plain @click="begin(item, 'APPLY')">
            {{ item.entry ? '重新申请' : '申请开通' }}
          </el-button>
          <template v-else-if="!self && eligible">
            <template v-if="item.entry?.status === 'PENDING'">
              <el-button type="primary" @click="begin(item, 'APPROVE')">通过并开通</el-button>
              <el-button @click="begin(item, 'REJECT')">驳回</el-button>
            </template>
            <el-button v-else-if="!item.entry" plain @click="begin(item, 'OPEN')">直接开通</el-button>
          </template>
        </template>
      </div>
    </div>
    <el-dialog v-if="draft" :model-value="true" :title="actions[draft.action] + ' · ' + draft.label"
               width="min(440px, 94vw)" append-to-body :close-on-click-modal="false" :show-close="!busy"
               :close-on-press-escape="!busy" @close="draft = undefined">
      <p>企业　{{ org.name }}</p>
      <el-input v-if="draft.action === 'REJECT'" v-model="reason" type="textarea" maxlength="200" show-word-limit
                :rows="3" placeholder="填写原因，企业可以看到并重新申请" />
      <p v-else-if="draft.action === 'APPLY'">提交后等待平台审核，已开通的业务不受影响。</p>
      <template v-else>
        <p>确认已核实该企业的业务申请和资质。开通后，本机构操作员将获得{{ draft.label }}业务权限。</p>
        <p v-if="draft.kind === 'SERVICE_PROVIDER'">同步开通服务商主页，主页展示资料另行审核。</p>
      </template>
      <el-alert v-if="error" type="error" :title="error" :closable="false" />
      <template #footer>
        <el-button :disabled="busy" @click="draft = undefined">取消</el-button>
        <el-button :loading="busy" :type="draft.action === 'REJECT' ? 'danger' : 'primary'" @click="submit">
          {{ actions[draft.action] }}
        </el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.business-panel { font-size: 14px; color: var(--el-text-color-regular); margin: 12px 0 20px; }
h3 { margin: 0; font-size: 16px; color: var(--el-text-color-primary); }
.business-row, .business-info, .business-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.business-row { justify-content: space-between; padding: 14px 0; border-top: 1px solid var(--el-border-color-lighter); }
.business-info { flex: 1 1 340px; }
.business-info strong { min-width: 90px; }
.business-actions { color: var(--el-text-color-secondary); }
.business-actions .el-button + .el-button { margin: 0; }
.reason { flex-basis: 100%; color: var(--el-color-danger); overflow-wrap: anywhere; }
</style>
