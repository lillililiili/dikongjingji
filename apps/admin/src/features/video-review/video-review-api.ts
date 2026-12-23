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

/** 退回原因：去掉首尾空白后 1–200 字；不合格返回说明。 */
export function reasonProblem(reason: string): string | null {
  const text = reason.trim()
  if (!text) return '写一下退回原因，投稿人会看到'
  if (Array.from(text).length > VIDEO_REVIEW_REASON_MAX) return `退回原因不能超过 ${VIDEO_REVIEW_REASON_MAX} 个字`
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
  if (!('body' in item)) {
    if (item.status === 'PENDING') return item.reviewMode === 'AUTO' ? '自动审核中' : '待人工复核'
    if (item.status === 'APPROVED' && item.reviewMode === 'AUTO') return '已自动发布'
  }
  return VIDEO_REVIEW_STATUS_LABELS[item.status]
}

export function createVideoReviewApi(http: ApiClient) {
  return reviewApi<OpsVideoSubmission>(http, '/api/v1/ops/content/video-submissions')
}

export function createKnowledgeReviewApi(http: ApiClient) {
  return reviewApi<OpsKnowledgeSubmission>(http, '/api/v1/ops/content/knowledge-submissions')
}

function reviewApi<T extends ReviewItem>(http: ApiClient, base: string) {
  const one = (submissionId: string) => `${base}/${encodeURIComponent(submissionId)}`
  return {
    list(filters: VideoReviewFilters, page: number, size: number): Promise<Page<T> & { pendingCount: number }> {
      return http.get<Page<T> & { pendingCount: number }>(base, { status: filters.status || undefined, page, size })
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
