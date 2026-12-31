<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { NEWS_CATEGORIES, newsLabel } from '../../../../shared/news'
import { http } from '@/core/http'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import { useNarrowScreen } from '@/core/ui/use-narrow-screen'
import { usePagedList } from '@/core/ui/use-paged-list'
import { refreshPendingNotices } from '@/features/ops-notices/refresh'

import SubmissionMedia from './SubmissionMedia.vue'
import {
  canReview,
  canPublishKnowledge,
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

const narrow = useNarrowScreen()
const route = useRoute()
const router = useRouter()
const targeted = computed(() => route.query.articleId !== undefined)
const newsOnly = computed(() => route.name === 'news-reviews')
const video = createVideoReviewApi(http)
const knowledge = createKnowledgeReviewApi(http)
const apiFor = (item: ReviewItem) => 'body' in item ? knowledge : video
const { cityName } = useCityNames()
const list = usePagedList<ReviewItem, VideoReviewFilters & { kind: 'VIDEO' | 'KNOWLEDGE' }>(async (filters, page, size) => {
  const id = filters.articleId
  if (id !== undefined && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
    throw new Error('举报作品链接无效，请返回举报列表')
  }
  const api = filters.kind === 'KNOWLEDGE' ? knowledge : video
  const result = await api.list(filters, page, size)
  // 精确定位时，不能将忽略了 articleId 的旧响应或同名投稿交给运营处理。
  if (id && (result.total || result.items.length || result.hasMore)) {
    const [item] = result.items
    if (result.total !== 1 || result.items.length !== 1 || result.hasMore || !item
      || ('body' in item ? item.articleId : item.videoId) !== id) {
      throw new Error('未能精确匹配举报作品，请重新加载')
    }
  }
  return result
}, { status: '', kind: newsOnly.value ? 'KNOWLEDGE' : 'VIDEO' })

const pendingCount = computed(() => (list.last.value as ReviewPage | null)?.pendingCount ?? 0)
const busy = ref('')
const playing = ref<ReviewItem | null>(null)
const article = computed(() => playing.value && 'body' in playing.value ? playing.value : null)
const checked = ref(false)
const proofUrl = ref('')
const proofError = ref(false)
const proofLoaded = ref(false)
const canPublish = computed(() => !!article.value && canReview(article.value)
  && canPublishKnowledge(article.value, checked.value, proofLoaded.value))

watch(article, async (item, _, onCleanup) => {
  checked.value = false
  proofLoaded.value = false
  proofError.value = false
  proofUrl.value = ''
  if (item?.source !== 'LICENSED' || !item.hasProof) return
  let active = true
  let temporary = ''
  onCleanup(() => {
    active = false
    if (temporary) URL.revokeObjectURL(temporary)
  })
  try {
    const blob = await knowledge.proof(item.submissionId)
    if (!active) return
    temporary = URL.createObjectURL(blob)
    proofUrl.value = temporary
  } catch {
    if (active) proofError.value = true
  }
})
const rejecting = ref<ReviewItem | null>(null)
const reason = ref('')
const removing = computed(() => rejecting.value?.status === 'APPROVED' && 'body' in rejecting.value)
const reasonError = computed(() => reasonProblem(reason.value, removing.value ? '下架' : '退回'))

const row = (value: unknown) => value as ReviewItem
const summary = (item: ReviewItem) => 'body' in item ? item.body.slice(0, 70) : item.caption
const author = (item: ReviewItem) => 'body' in item ? item.authorName : item.submitterName ?? '（账号已停用）'
const reasonLabel = (item: ReviewItem) => 'body' in item && item.status === 'REMOVED' ? '下架原因' : '退回原因'
function attribution(item: ReviewItem): string {
  if (!('body' in item)) return ''
  const source = item.source === 'LICENSED' ? '授权转载' : item.source === 'ORIGINAL' ? '用户原创' : '未记录来源'
  return newsLabel(item.category) + ' · ' + source
}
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

async function publishKnowledge(): Promise<void> {
  const item = article.value
  if (!item || !canPublish.value || busy.value) return
  if (await act(item, () => knowledge.approve(item.submissionId, checked.value), '通过并发布')) playing.value = null
}

async function approve(item: ReviewItem): Promise<void> {
  if ('body' in item) {
    playing.value = item
    return
  }
  const ok = await confirmAction({
    title: '通过并发布',
    message: `“${item.title}”将发布到投稿城市的发现页。确认已看过全部内容吗？`,
    confirmText: '通过并发布',
  })
  if (ok) await act(item, () => video.approve(item.submissionId), '通过并发布')
}

function resetFilters() {
  list.filters.kind = newsOnly.value ? 'KNOWLEDGE' : 'VIDEO'
  list.filters.status = ''
  list.filters.keyword = ''
  list.filters.source = ''
  list.filters.category = ''
  void list.search()
}

function openReason(item: ReviewItem): void {
  rejecting.value = item
  reason.value = ''
}

async function submitReason(): Promise<void> {
  const item = rejecting.value
  if (!item || reasonError.value || busy.value) return
  const closed = removing.value
    ? await act(item, () => knowledge.remove(item.submissionId, reason.value), '下架')
    : await act(item, () => apiFor(item).reject(item.submissionId, reason.value), '退回')
  if (closed) rejecting.value = null
}

async function remove(item: ReviewItem): Promise<void> {
  if ('body' in item) {
    playing.value = null
    openReason(item)
    return
  }
  const ok = await confirmAction({
    title: '下线视频',
    message: `“${item.title}”会从 App 发现页撤下，投稿人会看到“已下线”。下线后不能再上线。`,
    confirmText: '下线',
    danger: true,
  })
  if (ok) await act(item, () => video.remove(item.submissionId), '下线')
}

watch(() => [route.name, route.query] as const, ([name, query]) => {
  if (name !== 'video-reviews' && name !== 'news-reviews') return
  playing.value = null
  rejecting.value = null
  list.items.value = []
  list.filters.kind = newsOnly.value || query.kind === 'KNOWLEDGE' ? 'KNOWLEDGE' : 'VIDEO'
  list.filters.articleId = !targeted.value ? undefined : typeof query.articleId === 'string' ? query.articleId.toLowerCase() : ''
  list.filters.status = targeted.value ? '' : VIDEO_REVIEW_STATUS_OPTIONS.find((option) => option.value === query.status)?.value ?? ''
  list.filters.keyword = ''
  list.filters.source = ''
  list.filters.category = ''
  void list.search()
}, { immediate: true })
</script>

<template>
  <PageSection
    :title="newsOnly ? '资讯投稿' : '内容审核'"
    :description="newsOnly
      ? '人工核验图文、来源、授权和 AI 声明后再发布。退回、下架原因会在「我的发布」中显示。'
      : '视频自动审核通过后直接发布。发现风险或自动审核失败时，转人工复核。资讯投稿需人工核验图文、来源及授权。'"
    traced
  >
    <div v-if="targeted" class="review-target">
      <strong>举报对应的投稿</strong>
      <el-button link type="primary" @click="router.push('/content/social')">返回举报列表</el-button>
      <el-button link type="primary" @click="router.replace({ name: route.name! })">查看全部投稿</el-button>
    </div>
    <el-form v-else class="review-filters" inline @submit.prevent="list.search()">
      <el-form-item v-if="!newsOnly">
        <el-radio-group v-model="list.filters.kind" :disabled="!!busy" @change="list.search()">
          <el-radio-button value="VIDEO" data-testid="review-video">视频</el-radio-button>
          <el-radio-button value="KNOWLEDGE" data-testid="review-knowledge">资讯投稿</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <template v-if="list.filters.kind === 'KNOWLEDGE'">
        <el-form-item class="review-keyword">
          <el-input v-model="list.filters.keyword" clearable maxlength="120" placeholder="标题、作者或城市"
                    aria-label="搜索标题、作者或城市" @clear="list.search()" />
        </el-form-item>
        <el-form-item>
          <el-select v-model="list.filters.category" data-testid="knowledge-category" clearable placeholder="全部分类"
                     aria-label="分类" @change="list.search()">
            <el-option v-for="category in NEWS_CATEGORIES" :key="category.code" :label="category.label" :value="category.code" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-select v-model="list.filters.source" data-testid="knowledge-source" clearable placeholder="全部来源"
                     aria-label="来源" @change="list.search()">
            <el-option label="用户原创" value="ORIGINAL" />
            <el-option label="授权转载" value="LICENSED" />
          </el-select>
        </el-form-item>
      </template>
      <el-form-item>
        <el-select v-model="list.filters.status" clearable placeholder="全部状态" aria-label="状态" @change="list.search()">
          <el-option v-for="option in VIDEO_REVIEW_STATUS_OPTIONS" :key="option.value"
                     :label="list.filters.kind === 'VIDEO' && option.value === 'PENDING' ? '待人工复核'
                       : list.filters.kind === 'KNOWLEDGE' && option.value === 'REMOVED' ? '已下架' : option.label"
                     :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button v-if="list.filters.kind === 'KNOWLEDGE'" type="primary" native-type="submit" data-testid="knowledge-search">查询</el-button>
        <el-button @click="resetFilters">重置</el-button>
      </el-form-item>
      <el-form-item>
        <el-tag :type="pendingCount > 0 ? 'warning' : 'info'" data-testid="video-review-pending">
          {{ list.filters.kind === 'KNOWLEDGE' ? '资讯待审核' : '视频待人工复核' }} {{ list.loading.value ? '…' : pendingCount }} 条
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
      :empty-text="targeted ? '未找到对应投稿，作品可能已删除' : '没有投稿'"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <template v-if="!narrow">
        <el-table-column label="封面" width="80">
          <template #default="{ row: item }">
            <SubmissionMedia v-if="row(item).coverUrl" :url="row(item).coverUrl!" />
            <span v-else class="video-review__muted">无</span>
          </template>
        </el-table-column>
        <el-table-column :label="list.filters.kind === 'VIDEO' ? '标题和简介' : '标题和正文'" min-width="260">
          <template #default="{ row: item }">
            <div class="video-review__title">{{ row(item).title }}</div>
            <div v-if="'body' in row(item)" class="video-review__caption">{{ attribution(row(item)) }}</div>
            <div v-if="summary(row(item))" class="video-review__caption">{{ summary(row(item)) }}</div>
            <div v-if="manualReviewReason(row(item))" class="video-review__caption">复核原因：{{ manualReviewReason(row(item)) }}</div>
            <div v-if="row(item).rejectReason" class="video-review__reason">{{ reasonLabel(row(item)) }}：{{ row(item).rejectReason }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="list.filters.kind === 'VIDEO' ? '时长' : '配图'" width="94">
          <template #default="{ row: item }">{{ media(row(item)) }}</template>
        </el-table-column>
        <el-table-column label="投稿人" width="120">
          <template #default="{ row: item }">{{ author(row(item)) }}</template>
        </el-table-column>
        <el-table-column label="城市" width="90">
          <template #default="{ row: item }">{{ row(item).cityCode === 'ALL' ? '全国' : cityName(row(item).cityCode, row(item).cityCode) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="112">
          <template #default="{ row: item }">
            <el-tag :type="VIDEO_REVIEW_STATUS_TAGS[row(item).status]">{{ reviewStatusLabel(row(item)) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="投稿时间" width="160">
          <template #default="{ row: item }">{{ formatDateTime(row(item).submittedAt) }}</template>
        </el-table-column>
      </template>
      <el-table-column :label="narrow ? '投稿' : '操作'" :width="narrow ? undefined : 220" :fixed="narrow ? false : 'right'">
        <template #default="{ row: item }">
          <div v-if="narrow" class="compact">
            <strong>{{ row(item).title }}</strong>
            <div v-if="'body' in row(item)">{{ attribution(row(item)) }}</div>
            <div>{{ author(row(item)) }} · {{ row(item).cityCode === 'ALL' ? '全国' : cityName(row(item).cityCode, row(item).cityCode) }}</div>
            <div class="video-review__caption">{{ formatDateTime(row(item).submittedAt) }}</div>
            <div>{{ reviewStatusLabel(row(item)) }} · {{ media(row(item)) }}</div>
            <div v-if="manualReviewReason(row(item))" class="video-review__caption">{{ manualReviewReason(row(item)) }}</div>
            <div v-if="row(item).rejectReason" class="video-review__reason">{{ reasonLabel(row(item)) }}：{{ row(item).rejectReason }}</div>
          </div>
          <el-button link type="primary" :data-testid="testId(row(item), 'play')"
                     @click="playing = row(item)">{{ 'body' in row(item) ? canReview(row(item)) ? '审核资讯' : '查看资讯' : '看视频' }}</el-button>
          <template v-if="canReview(row(item))">
            <el-button link type="success" :loading="busy === row(item).submissionId"
                       :data-testid="testId(row(item), 'approve')"
                       @click="approve(row(item))">通过</el-button>
            <el-button link type="danger" :disabled="!!busy"
                       :data-testid="testId(row(item), 'reject')"
                       @click="openReason(row(item))">退回</el-button>
          </template>
          <el-button v-else-if="row(item).status === 'APPROVED'" link type="danger"
                     :loading="busy === row(item).submissionId"
                     :data-testid="testId(row(item), 'remove')"
                     @click="remove(row(item))">{{ 'body' in row(item) ? '下架' : '下线' }}</el-button>
        </template>
      </el-table-column>
    </PagedTable>

    <el-dialog :model-value="!!playing" :title="playing?.title ?? ''" :width="article ? 'min(960px, 94vw)' : 'min(420px, 94vw)'"
               :top="article ? '6vh' : '15vh'" destroy-on-close @close="playing = null">
      <div v-if="article" class="review-layout">
        <article class="review-article" data-testid="knowledge-review-preview">
          <SubmissionMedia :url="article.coverUrl" full />
          <p>{{ article.body }}</p>
          <SubmissionMedia v-for="(photo, index) in article.imageUrls" :key="photo + index"
                           :url="photo" full :alt="'正文配图 ' + (index + 1)" />
        </article>
        <aside class="review-verification" data-testid="knowledge-review-source">
          <div v-if="article.rejectReason" class="video-review__reason">{{ reasonLabel(article) }}：{{ article.rejectReason }}</div>
          <strong>来源与授权</strong>
          <div>{{ newsLabel(article.category) }} · {{ article.cityCode === 'ALL' ? '全国' : cityName(article.cityCode, article.cityCode) }}</div>
          <div>投稿人　{{ article.authorName }}{{ article.revisionOf ? '（修改后重新投稿）' : '' }}</div>
          <template v-if="article.source">
            <div>{{ article.source === 'LICENSED' ? '授权转载' : '用户原创' }} · {{ article.aiGenerated ? '含 AI 生成内容' : '未使用 AI 生成' }}</div>
            <template v-if="article.source === 'LICENSED'">
              <div>原作者　{{ article.originalAuthor }}</div>
              <div>原文　{{ article.sourceUrl }}</div>
              <strong>授权凭证（仅供核验）</strong>
              <span v-if="proofError || !article.hasProof" class="video-review__reason">无法读取授权凭证，暂不能发布</span>
              <img v-else-if="proofUrl" :key="proofUrl" :src="proofUrl" alt="授权凭证" data-testid="knowledge-review-proof"
                   @load="proofLoaded = true" @error="proofError = true; proofLoaded = false">
              <span v-else>正在读取凭证…</span>
            </template>
          </template>
          <el-alert v-else type="warning" :closable="false" title="历史投稿未记录来源和 AI 声明，请另行核验后再发布。" />
        </aside>
      </div>
      <SubmissionMedia v-else-if="playing && 'videoUrl' in playing" :url="playing.videoUrl" video />
      <template #footer v-if="article">
        <el-button v-if="article.status === 'APPROVED'" type="danger" :disabled="!!busy" @click="remove(article)">下架资讯</el-button>
        <div v-else-if="canReview(article)" class="review-actions">
          <el-checkbox v-model="checked" data-testid="knowledge-rights-checked" :disabled="!!busy">已核验图文、来源、授权及 AI 声明</el-checkbox>
          <el-button :disabled="!!busy" @click="openReason(article); playing = null">退回</el-button>
          <el-button type="primary" :disabled="!canPublish" :loading="!!busy" data-testid="knowledge-review-confirm"
                     @click="publishKnowledge">通过并发布</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog :model-value="!!rejecting" :title="removing ? '下架资讯' : '退回投稿'" width="min(460px, 94vw)" @close="rejecting = null">
      <strong v-if="removing" class="video-review__title">《{{ rejecting?.title }}》下架后将从发现页撤下，不能重新上线。</strong>
      <p>投稿人会在 App「我的发布」中看到原因，请填写 1–200 字。</p>
      <el-input v-model="reason" type="textarea" :rows="4" :maxlength="removing ? undefined : VIDEO_REVIEW_REASON_MAX"
                :show-word-limit="!removing" :placeholder="removing ? '请说明具体的下架原因' : '比如：画面里有车牌号；有广告和联系方式'"
                :data-testid="removing ? 'knowledge-review-remove-reason' : 'video-review-reason'" />
      <div v-if="removing" class="reason-count" :class="{ 'video-review__reason': reason && reasonError }" aria-live="polite">
        {{ reason && reasonError ? reasonError : Array.from(reason.trim()).length + ' / ' + VIDEO_REVIEW_REASON_MAX }}
      </div>
      <template #footer>
        <el-button @click="rejecting = null">取消</el-button>
        <el-button type="danger" :disabled="!!reasonError" :loading="!!busy"
                   :data-testid="removing ? 'knowledge-review-remove-confirm' : 'video-review-reject-confirm'"
                   @click="submitReason">{{ removing ? '确认下架' : '退回' }}</el-button>
      </template>
    </el-dialog>
  </PageSection>
</template>

<style scoped>
.review-filters, .review-target { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 16px; }
.review-target .el-button { margin-left: 0; }
.review-filters .el-form-item { margin: 0; min-width: 0; }
.review-filters .el-select { width: 128px; }
.review-keyword { width: 245px; }
.reason-count { margin-top: 6px; font-size: 12px; text-align: right; }
@media (max-width: 720px) {
  .review-filters .el-form-item:has(.el-select) { flex: 1 0 110px; }
  .review-filters .el-select, .review-keyword { width: 100%; }
}

.compact { margin-bottom: 8px; overflow-wrap: anywhere; }
.compact strong { display: block; margin-bottom: 4px; }
.review-layout { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 24px; }
.review-verification { padding: 16px; border-radius: 8px; background: var(--el-fill-color-lighter); line-height: 1.7; overflow-wrap: anywhere; }
.review-verification > * { display: block; margin-bottom: 10px; }
.review-verification img { width: 100%; height: auto; }
.review-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.review-actions .el-checkbox { margin-right: auto; }
@media (max-width: 720px) { .review-layout { grid-template-columns: minmax(0, 1fr); } }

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
