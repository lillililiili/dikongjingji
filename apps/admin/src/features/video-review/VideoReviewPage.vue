<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import { http } from '@/core/http'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import { usePagedList } from '@/core/ui/use-paged-list'
import { refreshPendingNotices } from '@/features/ops-notices/refresh'

import SubmissionMedia from './SubmissionMedia.vue'
import {
  canReview,
  createVideoReviewApi,
  formatDuration,
  manualReviewReason,
  reasonProblem,
  reviewIsStale,
  reviewStatusLabel,
  VIDEO_REVIEW_REASON_MAX,
  VIDEO_REVIEW_STATUS_OPTIONS,
  VIDEO_REVIEW_STATUS_TAGS,
  createKnowledgeReviewApi,
  type ReviewItem,
  type ReviewPage,
  type VideoReviewFilters,
} from './video-review-api'

const route = useRoute()
const video = createVideoReviewApi(http)
const knowledge = createKnowledgeReviewApi(http)
const apiFor = (item: ReviewItem) => 'body' in item ? knowledge : video
const { cityName } = useCityNames()
const list = usePagedList<ReviewItem, VideoReviewFilters & { kind: 'VIDEO' | 'KNOWLEDGE' }>((filters, page, size) => {
  const api = filters.kind === 'KNOWLEDGE' ? knowledge : video
  return api.list(filters, page, size)
}, { status: '', kind: 'VIDEO' })

const pendingCount = computed(() => (list.last.value as ReviewPage | null)?.pendingCount ?? 0)
const busy = ref('')
const playing = ref<ReviewItem | null>(null)
const rejecting = ref<ReviewItem | null>(null)
const reason = ref('')
const reasonError = computed(() => (rejecting.value ? reasonProblem(reason.value) : null))

const row = (value: unknown) => value as ReviewItem
const summary = (item: ReviewItem) => 'body' in item ? item.body.slice(0, 70) : item.caption
const author = (item: ReviewItem) => 'body' in item ? item.authorName : item.submitterName ?? '（账号已停用）'
const media = (item: ReviewItem) => 'body' in item ? item.imageUrls.length + ' 张配图' : formatDuration(item.durationSeconds)
const testId = (item: ReviewItem, action: string) =>
  ('body' in item ? 'knowledge' : 'video') + '-review-' + action + '-' + item.submissionId

async function act(item: ReviewItem, action: () => Promise<unknown>, done: string): Promise<boolean> {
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
    if (item.status === 'PENDING') refreshPendingNotices()
    await list.load()
  }
}

async function approve(item: ReviewItem): Promise<void> {
  const ok = await confirmAction({
    title: '通过并发布',
    message: `“${item.title}”将发布到投稿城市的发现页。确认已看过全部内容吗？`,
    confirmText: '通过并发布',
  })
  if (ok) await act(item, () => apiFor(item).approve(item.submissionId), '通过并发布')
}

function openReject(item: ReviewItem): void {
  rejecting.value = item
  reason.value = ''
}

async function reject(): Promise<void> {
  const item = rejecting.value
  if (!item || reasonError.value) return
  const closed = await act(item, () => apiFor(item).reject(item.submissionId, reason.value), '退回')
  if (closed) rejecting.value = null
}

async function remove(item: ReviewItem): Promise<void> {
  const ok = await confirmAction({
    title: 'body' in item ? '下线知识' : '下线视频',
    message: `“${item.title}”会从 App 发现页撤下，投稿人会看到“已下线”。下线后不能再上线。`,
    confirmText: '下线',
    danger: true,
  })
  if (ok) await act(item, () => apiFor(item).remove(item.submissionId), '下线')
}

watch(() => route.query, (query) => {
  if (route.name !== 'video-reviews') return
  list.filters.kind = query.kind === 'KNOWLEDGE' ? 'KNOWLEDGE' : 'VIDEO'
  list.filters.status = VIDEO_REVIEW_STATUS_OPTIONS.find((option) => option.value === query.status)?.value ?? ''
  void list.search()
}, { immediate: true })
</script>

<template>
  <PageSection
    title="内容审核"
    description="视频自动审核通过后直接发布。发现风险或自动审核失败时，转人工复核。知识由人工审核。退回原因会在「我的发布」中显示。"
    traced
  >
    <el-form inline @submit.prevent="list.search()">
      <el-form-item label="类型">
        <el-radio-group v-model="list.filters.kind" :disabled="!!busy" @change="list.search()">
          <el-radio-button value="VIDEO" data-testid="review-video">视频</el-radio-button>
          <el-radio-button value="KNOWLEDGE" data-testid="review-knowledge">知识</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="list.filters.status" clearable placeholder="全部" style="width: 160px" @change="list.search()">
          <el-option v-for="option in VIDEO_REVIEW_STATUS_OPTIONS" :key="option.value"
                     :label="list.filters.kind === 'VIDEO' && option.value === 'PENDING' ? '待人工复核' : option.label"
                     :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button @click="list.reset()">重置</el-button>
      </el-form-item>
      <el-form-item>
        <el-tag :type="pendingCount > 0 ? 'warning' : 'info'" data-testid="video-review-pending">
          {{ list.filters.kind === 'KNOWLEDGE' ? '知识待审核' : '视频待人工复核' }} {{ list.loading.value ? '…' : pendingCount }} 条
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
      <el-table-column :label="list.filters.kind === 'VIDEO' ? '标题和简介' : '标题和正文'" min-width="260">
        <template #default="{ row: item }">
          <div class="video-review__title">{{ row(item).title }}</div>
          <div v-if="summary(row(item))" class="video-review__caption">{{ summary(row(item)) }}</div>
          <div v-if="manualReviewReason(row(item))" class="video-review__caption">复核原因：{{ manualReviewReason(row(item)) }}</div>
          <div v-if="row(item).rejectReason" class="video-review__reason">退回原因：{{ row(item).rejectReason }}</div>
        </template>
      </el-table-column>
      <el-table-column :label="list.filters.kind === 'VIDEO' ? '时长' : '配图'" width="94">
        <template #default="{ row: item }">{{ media(row(item)) }}</template>
      </el-table-column>
      <el-table-column label="投稿人" width="120">
        <template #default="{ row: item }">{{ author(row(item)) }}</template>
      </el-table-column>
      <el-table-column label="城市" width="90">
        <template #default="{ row: item }">{{ cityName(row(item).cityCode, row(item).cityCode) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="112">
        <template #default="{ row: item }">
          <el-tag :type="VIDEO_REVIEW_STATUS_TAGS[row(item).status]">{{ reviewStatusLabel(row(item)) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="投稿时间" width="160">
        <template #default="{ row: item }">{{ formatDateTime(row(item).submittedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row: item }">
          <el-button link type="primary" :data-testid="testId(row(item), 'play')"
                     @click="playing = row(item)">{{ 'body' in row(item) ? '预览知识' : '看视频' }}</el-button>
          <template v-if="canReview(row(item))">
            <el-button link type="success" :loading="busy === row(item).submissionId"
                       :data-testid="testId(row(item), 'approve')"
                       @click="approve(row(item))">通过</el-button>
            <el-button link type="danger" :disabled="!!busy"
                       :data-testid="testId(row(item), 'reject')"
                       @click="openReject(row(item))">退回</el-button>
          </template>
          <el-button v-else-if="row(item).status === 'APPROVED'" link type="danger"
                     :loading="busy === row(item).submissionId"
                     :data-testid="testId(row(item), 'remove')"
                     @click="remove(row(item))">下线</el-button>
        </template>
      </el-table-column>
    </PagedTable>

    <el-dialog :model-value="!!playing" :title="playing?.title ?? ''" :width="playing && 'body' in playing ? 'min(620px, 94vw)' : 'min(420px, 94vw)'" destroy-on-close
               @close="playing = null">
      <article v-if="playing && 'body' in playing" class="review-article" data-testid="knowledge-review-preview">
        <SubmissionMedia :url="playing.coverUrl" full />
        <p>{{ playing.body }}</p>
        <SubmissionMedia v-for="(photo, index) in playing.imageUrls" :key="photo + index"
                         :url="photo" full :alt="'正文配图 ' + (index + 1)" />
      </article>
      <SubmissionMedia v-else-if="playing" :url="playing.videoUrl" video />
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
/* 长文和配图共用弹窗正文的滚动区域。 */
.review-article { display: flex; flex-direction: column; gap: 16px; }
.review-article p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.9; font-size: 16px; }
.video-review__title, .video-review__caption { overflow-wrap: anywhere; }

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
