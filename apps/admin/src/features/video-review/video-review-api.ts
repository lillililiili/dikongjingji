import type { NewsCategory } from '../../../../shared/news'
import type { ApiClient } from '@/core/http/api-client'
import { isApiError, registerErrorMessages } from '@/core/http/api-error'
import { uploadedFileName } from '@/core/ops/media-api'
import type { Page } from '@/core/ui/use-paged-list'

// 仅人工复核中的视频可通过或退回，所有已发布的视频均可下线。

export type VideoSubmissionStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REMOVED'

export interface OpsVideoSubmission {
  submissionId: string
  status: VideoSubmissionStatus
  reviewMode?: 'AUTO' | 'MANUAL'
  reviewReason?: 'RISK' | 'UNAVAILABLE' | 'TIMEOUT' | null
  accountId: string
  submitterName: string | null
  cityCode: string
  title: string
  caption: string | null
  videoUrl: string
  coverUrl: string | null
  durationSeconds: number
  orientation: 'PORTRAIT' | 'LANDSCAPE'
  rejectReason: string | null
  videoId: string | null
  submittedAt: string
  reviewedAt: string | null
}

export interface OpsVideoSubmissionPage extends Page<OpsVideoSubmission> {
  pendingCount: number
}

export interface VideoReviewFilters {
  status: VideoSubmissionStatus | ''
  keyword?: string
  category?: NewsCategory | ''
  source?: NonNullable<OpsKnowledgeSubmission['source']> | ''
  articleId?: string
}

export const VIDEO_REVIEW_STATUS_LABELS: Record<VideoSubmissionStatus, string> = {
  PENDING: '待审核',
  APPROVED: '已发布',
  REJECTED: '已退回',
  REMOVED: '已下线',
}

export const VIDEO_REVIEW_STATUS_TAGS: Record<VideoSubmissionStatus, 'warning' | 'success' | 'danger' | 'info'> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  REMOVED: 'info',
}

export const VIDEO_REVIEW_STATUS_OPTIONS = (Object.keys(VIDEO_REVIEW_STATUS_LABELS) as VideoSubmissionStatus[])
  .map((value) => ({ value, label: VIDEO_REVIEW_STATUS_LABELS[value] }))

export const VIDEO_REVIEW_REASON_MAX = 200

registerErrorMessages({
  OPS_KNOWLEDGE_SUBMISSION_STATUS_CONFLICT: '这条投稿刚被处理过，已刷新列表',
  OPS_VIDEO_SUBMISSION_STATUS_CONFLICT: '这条投稿刚被处理过，已刷新列表',
})

/** 审核时状态已经变了：提示后刷新列表。 */
export function reviewIsStale(error: unknown): boolean {
  return isApiError(error, 'OPS_KNOWLEDGE_SUBMISSION_STATUS_CONFLICT')
    || isApiError(error, 'OPS_VIDEO_SUBMISSION_STATUS_CONFLICT') || isApiError(error, 'COMMON_NOT_FOUND')
}

/** 退回或下架原因：去掉首尾空白后 1–200 字；不合格返回说明。 */
export function reasonProblem(reason: string, action: '退回' | '下架' = '退回'): string | null {
  const text = reason.trim()
  if (!text) return `写一下${action}原因，投稿人会看到`
  if (Array.from(text).length > VIDEO_REVIEW_REASON_MAX) return `${action}原因不能超过 ${VIDEO_REVIEW_REASON_MAX} 个字`
  return null
}

/** 投稿的视频、封面都是本平台上传的素材：按文件名带登录预览。 */
export function previewFileName(url: string | null): string | null {
  return url ? uploadedFileName(url) : null
}

export function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export interface OpsKnowledgeSubmission {
  submissionId: string
  status: VideoSubmissionStatus
  authorName: string
  cityCode: string
  title: string
  coverUrl: string
  body: string
  imageUrls: string[]
  rejectReason: string | null
  articleId: string | null
  category: NewsCategory | null
  source: 'ORIGINAL' | 'LICENSED' | null
  originalAuthor: string | null
  sourceUrl: string | null
  aiGenerated: boolean | null
  hasProof: boolean
  revisionOf: string | null
  submittedAt: string
  reviewedAt: string | null
}

export type ReviewItem = OpsVideoSubmission | OpsKnowledgeSubmission
export type ReviewPage = Page<ReviewItem> & { pendingCount: number }

export function canReview(item: ReviewItem): boolean {
  return item.status === 'PENDING' && ('body' in item || item.reviewMode !== 'AUTO')
}

export function manualReviewReason(item: ReviewItem): string {
  if ('body' in item || !canReview(item)) return ''
  switch (item.reviewReason) {
    case 'RISK': return '内容可能存在风险'
    case 'UNAVAILABLE': return '自动审核不可用'
    case 'TIMEOUT': return '自动审核超时'
    default: return ''
  }
}

export function reviewStatusLabel(item: ReviewItem): string {
  if ('body' in item && item.status === 'REMOVED') return '已下架'
  if (!('body' in item)) {
    if (item.status === 'PENDING') return item.reviewMode === 'AUTO' ? '自动审核中' : '待人工复核'
    if (item.status === 'APPROVED' && item.reviewMode === 'AUTO') return '已自动发布'
  }
  return VIDEO_REVIEW_STATUS_LABELS[item.status]
}

export function createVideoReviewApi(http: ApiClient) {
  return reviewApi<OpsVideoSubmission>(http, '/api/v1/ops/content/video-submissions')
}

type Declaration = Pick<OpsKnowledgeSubmission, 'source' | 'hasProof' | 'category' | 'aiGenerated' | 'originalAuthor' | 'sourceUrl'>

export function canPublishKnowledge(article: Declaration, checked: boolean, proofLoaded: boolean): boolean {
  if (!checked) return false
  if (article.source == null) return true // 旧投稿没有声明字段，仍须人工复核。
  if (!article.category || article.aiGenerated == null) return false
  return article.source === 'ORIGINAL' || (article.source === 'LICENSED' && !!article.originalAuthor
    && !!article.sourceUrl && article.hasProof && proofLoaded)
}

export function createKnowledgeReviewApi(http: ApiClient) {
  const base = '/api/v1/ops/content/knowledge-submissions'
  return {
    ...reviewApi<OpsKnowledgeSubmission>(http, base, true),
    approve(submissionId: string, checked: boolean) {
      return http.post<OpsKnowledgeSubmission>(base + '/' + encodeURIComponent(submissionId) + '/approve', { checked })
    },
    remove(submissionId: string, reason: string) {
      return http.post<OpsKnowledgeSubmission>(base + '/' + encodeURIComponent(submissionId) + '/remove', { reason: reason.trim() })
    },
    async proof(submissionId: string) {
      const response = await http.download(base + '/' + encodeURIComponent(submissionId) + '/proof')
      return response.blob
    },
  }
}

function reviewApi<T extends ReviewItem>(http: ApiClient, base: string, knowledge = false) {
  const one = (submissionId: string) => `${base}/${encodeURIComponent(submissionId)}`
  return {
    list(filters: VideoReviewFilters, page: number, size: number): Promise<Page<T> & { pendingCount: number }> {
      const keyword = filters.keyword?.trim()
      return http.get<Page<T> & { pendingCount: number }>(base, {
        status: filters.status || undefined, page, size,
        ...(filters.articleId && { articleId: filters.articleId }),
        ...(knowledge && keyword && { keyword }),
        ...(knowledge && filters.category && { category: filters.category }),
        ...(knowledge && filters.source && { source: filters.source }),
      })
    },
    approve(submissionId: string): Promise<T> {
      return http.post<T>(`${one(submissionId)}/approve`)
    },
    reject(submissionId: string, reason: string): Promise<T> {
      return http.post<T>(`${one(submissionId)}/reject`, { reason: reason.trim() })
    },
    remove(submissionId: string): Promise<T> {
      return http.post<T>(`${one(submissionId)}/remove`)
    },
  }
}

export type VideoReviewApi = ReturnType<typeof createVideoReviewApi>
