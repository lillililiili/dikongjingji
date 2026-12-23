<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'

import BusinessTags from './BusinessTags.vue'
import BusinessPanel from './BusinessPanel.vue'
import AccountsPanel from './AccountsPanel.vue'
import ProcurementMembersPanel from './ProcurementMembersPanel.vue'
import { createProcurementApi } from './procurement-api'
import {
  createOrganizationApi,
  organizationTypeLabel,
  qualificationStatus,
  type OpsOrganizationDetail,
} from './organization-api'
import ProviderProfilePanel from './ProviderProfilePanel.vue'
import QualificationWorkspace from './QualificationWorkspace.vue'
import { qualificationWorkflow, type QualificationReviewPage } from './qualification-workflow-api'

const route = useRoute()
const router = useRouter()
const api = createOrganizationApi(http)
const review = shallowRef<QualificationReviewPage | null>(null)
const detail = computed(() => review.value?.detail)
const pendingCount = computed(() => detail.value?.organization.businessIdentities?.filter(b => b.status === 'PENDING').length ?? 0)
const hasOperator = computed(() => detail.value?.accounts.some(a => a.status === 'ACTIVE' && a.roles.includes('PROVIDER_OPERATOR')))
const loading = ref(false)
const error = ref('')
const tab = ref(route.query.tab === 'business' ? 'business' : 'qualification')

const organizationId = computed(() => String(route.params.organizationId ?? ''))
const procurementApi = computed(() => createProcurementApi(http, organizationId.value))
const openingOperating = ref(false)
let latestRead = 0

async function load(): Promise<void> {
  const read = ++latestRead
  loading.value = true
  error.value = ''
  try {
    const result = await qualificationWorkflow(http, organizationId.value).reviewPage()
    if (read === latestRead) {
      if (!review.value && result.detail.organization.type === 'CUSTOMER'
          && result.detail.organization.qualificationStatus !== 'SUBMITTED') tab.value = 'procurement'
      review.value = result
    }
  } catch (failure) {
    if (read === latestRead) {
      review.value = null
      error.value = errorMessage(failure)
    }
  } finally {
    if (read === latestRead) loading.value = false
  }
}

async function applyOperating(): Promise<void> {
  if (openingOperating.value || !detail.value) return
  openingOperating.value = true
  try {
    if (!await confirmAction({
      title: '申请开通经营',
      message: `在「${detail.value.organization.name}」原档案上办理经营业务，继续按现有流程审核经营资质。采购成员另行管理。`,
      confirmText: '申请开通经营',
    })) return
    await procurementApi.value.openOperating()
    notifyRecorded('登记经营申请')
    tab.value = 'qualification'
    await load()
  } catch (failure) { showError(failure) }
  finally { openingOperating.value = false }
}

function reviewed(next: OpsOrganizationDetail): void {
  if (next.organization.organizationId !== organizationId.value) return
  latestRead++
  review.value = { detail: next, canReview: false }
  if (next.organization.qualificationReviewedAt && pendingCount.value) tab.value = 'business'
  loading.value = false
}

onMounted(() => {
  void load()
})
</script>

<template>
  <PageSection
    :title="detail?.organization.name ?? '机构详情'"
    :description="detail ? `${organizationTypeLabel(detail.organization.type)} · ${detail.organization.cityName ?? '未填城市'} · ${detail.organization.organizationCode}` : undefined"
    traced
  >
    <template #actions>
      <el-button @click="router.push({ name: 'organizations' })">返回列表</el-button>
    </template>

    <div v-loading="loading">
      <el-result v-if="error && !detail" icon="error" :title="error">
        <template #extra>
          <el-button type="primary" @click="load">重新加载</el-button>
        </template>
      </el-result>

      <template v-if="detail">
        <div class="summary">
          <el-tag :type="qualificationStatus(detail.organization.qualificationStatus).tag" size="large">
            资质<span data-testid="qualification-status">{{ qualificationStatus(detail.organization.qualificationStatus).label }}</span>
          </el-tag>
          <span>新建于 {{ formatDateTime(detail.organization.createdAt) }}</span>
          <span>{{ detail.organization.status === 'ACTIVE' ? '在用' : '已停用' }}</span>
          <BusinessTags :org="detail.organization" />
          <span v-if="detail.organization.creditCode">统一社会信用代码 {{ detail.organization.creditCode }}</span>
          <el-button v-if="detail.organization.type === 'CUSTOMER'" link type="primary"
                     :disabled="detail.organization.status !== 'ACTIVE'" :loading="openingOperating"
                     @click="applyOperating">申请开通经营</el-button>
        </div>
        <el-tabs v-model="tab">
          <el-tab-pane label="资质状态" name="qualification">
            <p v-if="detail.organization.type === 'PROVIDER' && detail.organization.qualificationStatus === 'NOT_SUBMITTED'">
              {{ hasOperator ? '请企业操作员登录工作台，在“机构与账户 → 主体与资质”提交材料。' : '请先为企业开通操作员账号，再由企业登录工作台提交资质。' }}
            </p>
            <el-button v-if="detail.organization.type === 'PROVIDER' && !hasOperator"
                       type="primary" @click="tab = 'accounts'">去开通经营账号</el-button>
            <el-button v-if="detail.organization.qualificationStatus !== 'SUBMITTED'" link
                       @click="router.push({ name: 'organization-assist', params: { organizationId } })">代企业填报</el-button>
            <QualificationWorkspace v-if="review && (detail.qualification || detail.attachments.length || detail.organization.qualificationStatus !== 'NOT_SUBMITTED')"
                                    :review="review" @reviewed="reviewed" @reload="load" />
          </el-tab-pane>
          <el-tab-pane v-if="detail.organization.type === 'PROVIDER'" name="business">
            <template #label>经营身份<span v-if="pendingCount">（{{ pendingCount }} 待审）</span></template>
            <BusinessPanel :key="detail.organization.organizationId" :org="detail.organization" @reload="load" />
          </el-tab-pane>
          <el-tab-pane v-if="detail.organization.businessIdentities?.some(b => b.kind === 'SERVICE_PROVIDER' && b.status === 'ACTIVE')"
                       label="服务商资料" name="provider-profile">
            <ProviderProfilePanel :api="api" :detail="detail" @changed="load" />
          </el-tab-pane>
          <el-tab-pane v-if="detail.organization.type === 'PROVIDER' || detail.accounts.length"
                       :label="detail.organization.type === 'PROVIDER' ? '经营账号' : `已有客户账号（${detail.accounts.length}）`" name="accounts">
            <AccountsPanel :api="api" :detail="detail" @changed="load" @reload="load" />
          </el-tab-pane>
          <el-tab-pane label="采购成员" name="procurement">
            <ProcurementMembersPanel v-if="tab === 'procurement'" :api="procurementApi" :detail="detail" @changed="load" />
          </el-tab-pane>
        </el-tabs>
      </template>
    </div>
  </PageSection>
</template>

<style scoped>
.summary {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 8px;
  font-size: 13px;
  color: var(--admin-text-secondary);
}
</style>
