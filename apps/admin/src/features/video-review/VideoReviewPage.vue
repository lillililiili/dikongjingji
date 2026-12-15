<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { http } from '@/core/http'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import { usePagedList } from '@/core/ui/use-paged-list'

import SubmissionMedia from './SubmissionMedia.vue'
import {
  createVideoReviewApi,
  formatDuration,
  reasonProblem,
  reviewIsStale,
  VIDEO_REVIEW_REASON_MAX,
  VIDEO_REVIEW_STATUS_LABELS,
  VIDEO_REVIEW_STATUS_OPTIONS,
  VIDEO_REVIEW_STATUS_TAGS,
  type OpsVideoSubmission,
  type OpsVideoSubmissionPage,
  type VideoReviewFilters,
} from './video-review-api'

const api = createVideoReviewApi(http)
const { cityName } = useCityNames()
const pendingCount = ref(0)
const list = usePagedList<OpsVideoSubmission, VideoReviewFilters>(async (filters, page, size) => {
  const result: OpsVideoSubmissionPage = await api.list(filters, page, size)
  pendingCount.value = result.pendingCount
  return result
}, { status: '' })

const busy = ref('')
const playing = ref<OpsVideoSubmission | null>(null)
const rejecting = ref<OpsVideoSubmission | null>(null)
const reason = ref('')
const reasonError = computed(() => (rejecting.value ? reasonProblem(reason.value) : null))

const row = (value: unknown) => value as OpsVideoSubmission

async function act(item: OpsVideoSubmission, action: () => Promise<unknown>, done: string): Promise<boolean> {
  busy.value = item.submissionId
  try {
    await action()
    notifyRecorded(done)
    return true
  } catch (failure) {
    showError(failure)
    return reviewIsStale(failure)
  } finally {
    busy.value = ''
    await list.load()
  }
}

async function approve(item: OpsVideoSubmission): Promise<void> {
  const ok = await confirmAction({
    title: '通过并发布',
    message: `“${item.title}”会马上出现在 App 发现页，所有人都能看到。确认看过视频内容了吗？`,
    confirmText: '通过并发布',
  })
  if (ok) await act(item, () => api.approve(item.submissionId), '通过并发布')
}

function openReject(item: OpsVideoSubmission): void {
  rejecting.value = item
  reason.value = ''
}

async function reject(): Promise<void> {
  const item = rejecting.value
  if (!item || reasonError.value) return
  const closed = await act(item, () => api.reject(item.submissionId, reason.value), '退回')
  if (closed) rejecting.value = null
}

async function remove(item: OpsVideoSubmission): Promise<void> {
  const ok = await confirmAction({
    title: '下线视频',
    message: `“${item.title}”会从 App 发现页撤下，投稿人会看到“已下线”。下线后不能再上线。`,
    confirmText: '下线',
    danger: true,
  })
  if (ok) await act(item, () => api.remove(item.submissionId), '下线')
}

onMounted(() => {
  void list.load()
})
</script>

<template>
  <PageSection
    title="视频审核"
    description="用户在 App 发现页发的视频，先在这里审核：通过了才出现在发现页；退回要写原因，投稿人在“我的发布”里能看到；已发布的有问题可以下线。待审核的排在最前面。"
    traced
  >
    <el-form inline @submit.prevent="list.search()">
      <el-form-item label="状态">
        <el-select v-model="list.filters.status" clearable placeholder="全部" style="width: 160px" @change="list.search()">
          <el-option v-for="option in VIDEO_REVIEW_STATUS_OPTIONS" :key="option.value" :label="option.label"
                     :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button @click="list.reset()">重置</el-button>
      </el-form-item>
      <el-form-item>
        <el-tag :type="pendingCount > 0 ? 'warning' : 'info'" data-testid="video-review-pending">
          待审核 {{ pendingCount }} 条
        </el-tag>
      </el-form-item>
    </el-form>

    <PagedTable
      :items="list.items.value"
      :total="list.total.value"
      :page="list.page.value"
      :size="list.size.value"
      :loading="list.loading.value"
      :error="list.error.value"
      row-key="submissionId"
      empty-text="没有投稿"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <el-table-column label="封面" width="80">
        <template #default="{ row: item }">
          <SubmissionMedia v-if="row(item).coverUrl" :url="row(item).coverUrl!" />
          <span v-else class="video-review__muted">无</span>
        </template>
      </el-table-column>
      <el-table-column label="标题和简介" min-width="260">
        <template #default="{ row: item }">
          <div class="video-review__title">{{ row(item).title }}</div>
          <div v-if="row(item).caption" class="video-review__caption">{{ row(item).caption }}</div>
          <div v-if="row(item).rejectReason" class="video-review__reason">退回原因：{{ row(item).rejectReason }}</div>
        </template>
      </el-table-column>
      <el-table-column label="时长" width="80">
        <template #default="{ row: item }">{{ formatDuration(row(item).durationSeconds) }}</template>
      </el-table-column>
      <el-table-column label="投稿人" width="120">
        <template #default="{ row: item }">{{ row(item).submitterName ?? '（账号已停用）' }}</template>
      </el-table-column>
      <el-table-column label="城市" width="90">
        <template #default="{ row: item }">{{ cityName(row(item).cityCode, row(item).cityCode) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row: item }">
          <el-tag :type="VIDEO_REVIEW_STATUS_TAGS[row(item).status]">{{ VIDEO_REVIEW_STATUS_LABELS[row(item).status] }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="投稿时间" width="160">
        <template #default="{ row: item }">{{ formatDateTime(row(item).submittedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row: item }">
          <el-button link type="primary" :data-testid="`video-review-play-${row(item).submissionId}`"
                     @click="playing = row(item)">看视频</el-button>
          <template v-if="row(item).status === 'PENDING'">
            <el-button link type="success" :loading="busy === row(item).submissionId"
                       :data-testid="`video-review-approve-${row(item).submissionId}`"
                       @click="approve(row(item))">通过</el-button>
            <el-button link type="danger" :disabled="!!busy"
                       :data-testid="`video-review-reject-${row(item).submissionId}`"
                       @click="openReject(row(item))">退回</el-button>
          </template>
          <el-button v-else-if="row(item).status === 'APPROVED'" link type="danger"
                     :loading="busy === row(item).submissionId"
                     :data-testid="`video-review-remove-${row(item).submissionId}`"
                     @click="remove(row(item))">下线</el-button>
        </template>
      </el-table-column>
    </PagedTable>

    <el-dialog :model-value="!!playing" :title="playing?.title ?? ''" width="420px" destroy-on-close
               @close="playing = null">
      <SubmissionMedia v-if="playing" :url="playing.videoUrl" video />
    </el-dialog>

    <el-dialog :model-value="!!rejecting" title="退回投稿" width="460px" @close="rejecting = null">
      <p class="video-review__muted">投稿人会在 App“我的发布”里看到这个原因。</p>
      <el-input v-model="reason" type="textarea" :rows="4" :maxlength="VIDEO_REVIEW_REASON_MAX" show-word-limit
                placeholder="比如：画面里有车牌号；有广告和联系方式" data-testid="video-review-reason" />
      <template #footer>
        <el-button @click="rejecting = null">取消</el-button>
        <el-button type="danger" :disabled="!!reasonError" :loading="!!busy" data-testid="video-review-reject-confirm"
                   @click="reject">退回</el-button>
      </template>
    </el-dialog>
  </PageSection>
</template>

<style scoped>
.video-review__title {
  font-weight: 600;
}

.video-review__caption {
  color: var(--el-text-color-regular);
  font-size: 12px;
  white-space: pre-wrap;
}

.video-review__reason {
  color: var(--el-color-danger);
  font-size: 12px;
}

.video-review__muted {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
