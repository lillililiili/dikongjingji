import type { ApiClient } from '@/core/http/api-client'
import type { Page } from '@/core/ui/use-paged-list'

// 契约 contracts/openapi-ops-feedback.yaml 1.2.0；隐藏评论调内容模块（openapi-content.yaml）已有的受权接口，
// 平台客服本来就能调。直播已于 2026-12-15 删除，举报直播弹幕只剩旧记录，不能再隐藏。

export type FeedbackType = 'FUNCTION' | 'DISPLAY' | 'CONTENT' | 'SUGGESTION'
export type FeedbackSource = 'USER' | 'VIDEO_COMMENT_REPORT' | 'LIVE_COMMENT_REPORT'
export type HandleStatus = 'PENDING' | 'HANDLED'

export const FEEDBACK_TYPE_LABELS: Record<FeedbackType, string> = {
  FUNCTION: '功能问题',
  DISPLAY: '页面显示',
  CONTENT: '内容有误',
  SUGGESTION: '其他建议',
}

export const SOURCE_OPTIONS: ReadonlyArray<{ value: FeedbackSource, label: string }> = [
  { value: 'USER', label: '用户反馈' },
  { value: 'VIDEO_COMMENT_REPORT', label: '举报视频评论' },
]

export function sourceLabel(source: FeedbackSource): string {
  if (source === 'LIVE_COMMENT_REPORT') return '举报直播弹幕（旧记录）'
  return SOURCE_OPTIONS.find((option) => option.value === source)?.label ?? source
}

export interface OpsFeedback {
  feedbackId: string
  type: FeedbackType
  source: FeedbackSource
  text: string
  target: { id: string, parentId: string, visibility: 'VISIBLE' | 'HIDDEN' | 'MISSING', text: string | null } | null
  reporter: { displayName: string | null }
  handleStatus: HandleStatus
  handling: { note: string, handlerName: string, handledAt: string } | null
  version: number
  createdAt: string
}

export interface OpsFeedbackPage extends Page<OpsFeedback> {
  pendingCount: number
}

export interface FeedbackFilters {
  handleStatus: HandleStatus | ''
  source: FeedbackSource | ''
}

export const HANDLE_NOTE_MAX = 200

const VIDEO_COMMENT_UUID_SUFFIX = /，评论 [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(。)?$/i

/** 兼容历史视频评论举报记录末尾拼接的评论 UUID，只展示可读业务摘要，不暴露内部主键。 */
export function formatFeedbackText(feedback: Pick<OpsFeedback, 'source' | 'text'>): string {
  const isVideoCommentReport = feedback.source === 'VIDEO_COMMENT_REPORT'
    || (feedback.source === 'USER' && feedback.text.startsWith('举报视频评论（'))
  if (!isVideoCommentReport) return feedback.text
  return feedback.text.replace(VIDEO_COMMENT_UUID_SUFFIX, '$1')
}

/** 隐藏举报对象调哪个已有接口：视频评论按评论 ID。用户反馈和旧的直播弹幕举报没有可调的接口。 */
export function hidePath(feedback: { source: FeedbackSource, target: { id: string, parentId: string } | null }): string | null {
  if (!feedback.target) return null
  const id = encodeURIComponent(feedback.target.id)
  if (feedback.source === 'VIDEO_COMMENT_REPORT') return `/api/v1/content/comments/${id}/hide`
  return null
}

export function hideLabel(_source: FeedbackSource): string {
  return '隐藏评论'
}

export function createFeedbackApi(http: ApiClient) {
  return {
    list(filters: FeedbackFilters, page: number, size: number): Promise<OpsFeedbackPage> {
      return http.get<OpsFeedbackPage>('/api/v1/ops/feedback', {
        handleStatus: filters.handleStatus,
        source: filters.source,
        page,
        size,
      })
    },
    handle(feedbackId: string, note: string, version: number): Promise<OpsFeedback> {
      return http.post<OpsFeedback>(`/api/v1/ops/feedback/${encodeURIComponent(feedbackId)}/handle`,
        { note: note.trim(), version })
    },
    /** 隐藏被举报的评论（接口幂等，已经隐藏的再调一次也只是返回原来的结果）。 */
    async hideTarget(feedback: OpsFeedback): Promise<void> {
      const path = hidePath(feedback)
      if (!path) throw new Error('这条反馈没有可以隐藏的内容')
      await http.post<unknown>(path)
    },
  }
}

export type FeedbackApi = ReturnType<typeof createFeedbackApi>
