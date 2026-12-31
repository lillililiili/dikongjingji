import type { ApiClient } from '@/core/http/api-client'
import type { Page } from '@/core/ui/use-paged-list'

// contracts/openapi-content-social.yaml
export const REASONS = {
  AD_SPAM: '广告营销', ABUSE: '攻击辱骂', ILLEGAL: '违法违规', OTHER: '其他',
}
export const AUTHOR_TYPES = {
  USER: '用户投稿', PLATFORM: '平台维护', MERCHANT: '商家', PROVIDER: '服务商',
}
export const ACTIONS = {
  hide: '隐藏评论', restore: '恢复评论', close: '归档举报',
  'disable-comments': '关闭评论', 'enable-comments': '开放评论',
}
export type ModerationAction = keyof typeof ACTIONS
export type QueueTab = 'pending' | 'comments' | 'closed'
export interface QueueFilter {
  tab: QueueTab
  keyword: string
  subject: '' | 'visible' | 'hidden' | 'work' | 'comment'
}
export interface QueueEntry {
  id: string
  type: 'COMMENT' | 'REPORT'
  articleId: string
  authorKind: keyof typeof AUTHOR_TYPES
  kind: 'KNOWLEDGE' | 'VIDEO'
  title: string
  commentId: string | null
  body: string | null
  reason: keyof typeof REASONS | null
  createdAt: string
  hidden: boolean
  closed: boolean
  enabled: boolean
  version: number
  threadVersion: number
}
export interface ModerationPage extends Page<QueueEntry> {
  pendingCount: number
}

export function moderationActions(row: QueueEntry): ModerationAction[] {
  const actions: ModerationAction[] = []
  if (row.kind === 'KNOWLEDGE') {
    if (row.commentId) actions.push(row.hidden ? 'restore' : 'hide')
    actions.push(row.enabled ? 'disable-comments' : 'enable-comments')
  }
  if (row.type === 'REPORT' && !row.closed) actions.push('close')
  return actions
}

export function workLocation(row: QueueEntry) {
  if (row.authorKind === 'USER') {
    return { name: row.kind === 'VIDEO' ? 'video-reviews' : 'news-reviews', query: { kind: row.kind, articleId: row.articleId } }
  }
  return row.kind === 'VIDEO'
    ? { name: 'content-video', params: { videoId: row.articleId } }
    : { name: 'content-article', params: { articleId: row.articleId } }
}

export function createModerationApi(http: ApiClient) {
  const base = '/api/v1/ops/content/social'
  return {
    async list(filter: QueueFilter, page: number, size: number): Promise<ModerationPage> {
      const result = await http.get<Omit<ModerationPage, 'page' | 'size'>>(base + '/moderation', {
        page, pageSize: size, tab: filter.tab, keyword: filter.keyword.trim() || undefined, subject: filter.subject || undefined,
      })
      return { ...result, page, size }
    },
    async moderate(row: QueueEntry, action: ModerationAction) {
      if (!moderationActions(row).includes(action)) throw new Error('当前记录不支持此操作')
      const thread = action === 'enable-comments' || action === 'disable-comments'
      return http.post<{ ok: boolean }>(base + '/moderate', {
        id: row.id, action, version: thread ? row.threadVersion : row.version,
      })
    },
  }
}
