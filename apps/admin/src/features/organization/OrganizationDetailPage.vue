<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'

import AccountsPanel from './AccountsPanel.vue'
import {
  ACTION_LABELS,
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
const loading = ref(false)
const error = ref('')
const tab = ref('qualification')

const organizationId = computed(() => String(route.params.organizationId ?? ''))
let latestRead = 0

async function load(): Promise<void> {
  const read = ++latestRead
  loading.value = true
  error.value = ''
  try {
    const result = await qualificationWorkflow(http, organizationId.value).reviewPage()
    if (read === latestRead) review.value = result
  } catch (failure) {
    if (read === latestRead) {
      review.value = null
      error.value = errorMessage(failure)
    }
  } finally {
    if (read === latestRead) loading.value = false
  }
}

function reviewed(next: OpsOrganizationDetail): void {
  if (next.organization.organizationId !== organizationId.value) return
  latestRead++
  review.value = { detail: next, canReview: false }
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
        </div>
        <el-tabs v-model="tab">
          <el-tab-pane label="资质状态" name="qualification">
            <p v-if="detail.organization.qualificationStatus === 'NOT_SUBMITTED'">
              {{ detail.accounts.length ? '请企业操作员登录工作台，在“店铺与账户 → 主体与资质”提交材料。' : '请先为企业开通操作员账号，再由企业登录工作台提交资质。' }}
            </p>
            <el-button v-if="!detail.accounts.length" type="primary" @click="tab = 'accounts'">去开通机构账号</el-button>
            <el-button v-if="detail.organization.qualificationStatus !== 'SUBMITTED'" link
                       @click="router.push({ name: 'organization-assist', params: { organizationId } })">代企业填报</el-button>
            <QualificationWorkspace v-if="review && (detail.qualification || detail.attachments.length || detail.organization.qualificationStatus !== 'NOT_SUBMITTED')"
                                    :review="review" @reviewed="reviewed" @reload="load" />
          </el-tab-pane>
          <el-tab-pane v-if="detail.organization.type === 'PROVIDER'" label="服务商资料" name="provider-profile">
            <ProviderProfilePanel :api="api" :detail="detail" @changed="load" />
          </el-tab-pane>
          <el-tab-pane :label="`账号与角色（${detail.accounts.length}）`" name="accounts">
            <AccountsPanel :api="api" :detail="detail" @changed="load" @reload="load" />
          </el-tab-pane>
          <el-tab-pane label="操作记录" name="operations">
            <el-empty v-if="detail.operations.length === 0" description="还没有操作记录" />
            <el-timeline v-else>
              <el-timeline-item
                v-for="operation in detail.operations"
                :key="operation.operationId"
                :timestamp="`${formatDateTime(operation.occurredAt)} · ${operation.operatorName}`"
                placement="top"
              >
                <strong>{{ ACTION_LABELS[operation.action] }}</strong>
                <p class="operation__detail">{{ operation.detail }}</p>
              </el-timeline-item>
            </el-timeline>
            <p class="hint">显示最近 50 条。</p>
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

.operation__detail {
  margin: 4px 0 0;
  color: var(--admin-text-secondary);
}

.hint {
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
