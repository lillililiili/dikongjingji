import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { publicRequest } from '@/shared/http/public-api-request'

import type { ContentArticleCard, ContentArticleKind, ContentCommentReportReason } from '../domain/content'

export interface Target { articleId: string; cityCode: string }
export interface SocialStats {
  likes: number
  readers: number
  comments: number
  hidden: boolean
  authorId?: string | null
  following: boolean
  mine: boolean
}
export interface SocialComment {
  commentId: string
  articleId: string
  authorName: string
  avatarUrl?: string | null
  mine: boolean
  byAuthor: boolean
  text: string
  createdAt: string
  parentId?: string | null
  replyTo?: string | null
  liked: boolean
  likeCount: number
}
export interface Work {
  articleId: string
  kind: ContentArticleKind
  title: string
  coverUrl?: string | null
  cityCode?: string | null
  publishedAt: string
  likes: number
}
export interface PersonalAuthor {
  authorId: string
  authorName: string
  avatarUrl?: string | null
  bio?: string | null
  mine: boolean
  following: boolean
  fans: number
  follows: number
  likes: number
  items: Work[]
  total: number
  hasMore: boolean
}
export interface SocialNotice {
  id: string
  title: string
  body: string
  createdAt: string
  read: boolean
  articleId: string
  kind: ContentArticleKind
  cityCode?: string | null
}

export const socialToken = () => getBookingAuthContext().getAccessToken()
export function socialAccount() {
  const token = socialToken()
  return token ? getBookingAuthContext().getPrincipalId() ?? token : null
}

const base = '/api/v1/content/social/'
type Page<T> = { items: T[], total: number, hasMore: boolean }

export function createSocialApi(request = publicRequest) {
  function get<T>(path: string, query: Record<string, string | number>, token: string | null) {
    const params = Object.entries(query).map(([k, v]) => k + '=' + encodeURIComponent(String(v))).join('&')
    return request<T>({ method: 'GET', url: base + path + '?' + params,
      headers: token ? { Authorization: 'Bearer ' + token } : undefined })
  }
  function post<T>(path: string, data: unknown, token: string) {
    return request<T>({ method: 'POST', url: base + path, data, headers: { Authorization: 'Bearer ' + token } })
  }
  return {
    async stats(cityCode: string, ids: string[], token: string | null) {
      const all: Record<string, SocialStats> = {}
      const unique = [...new Set(ids)]
      for (let i = 0; i < unique.length; i += 100) {
        const result = await get<{ items: Record<string, SocialStats> }>('stats',
          { cityCode, ids: unique.slice(i, i + 100).join(',') }, token)
        Object.assign(all, result.items)
      }
      return all
    },
    comments: (target: Target, page: number, token: string | null) =>
      get<Page<SocialComment> & { enabled: boolean }>('comments', { ...target, page }, token),
    reply: (target: Target, text: string, key: string, token: string, parentId?: string) =>
      post<SocialComment>('comments', { ...target, text, key, ...(parentId ? { parentId } : {}) }, token),
    react: (target: Target, commentId: string, liked: boolean, token: string) =>
      post<{ liked: boolean, likeCount: number }>('reaction', { ...target, commentId, liked }, token),
    report: (target: Target, reason: ContentCommentReportReason, token: string, commentId?: string) =>
      post<{ reason: string }>('report', { ...target, reason, ...(commentId ? { commentId } : {}) }, token),
    hide: (target: Target, hidden: boolean, token: string) =>
      post<{ hidden: boolean }>('hide', { ...target, hidden }, token),
    author: (target: Target, page: number, token: string | null) =>
      get<PersonalAuthor>('author', { ...target, page }, token),
    follow: (target: Target, following: boolean, token: string) =>
      post<PersonalAuthor>('follow', { ...target, following }, token),
    notifications: (token: string, page = 1, pageSize = 30) =>
      get<Page<SocialNotice> & { unread: number }>('notifications', { page, pageSize }, token),
    read: (ids: string[], token: string) => post<{ unread: number }>('read', { ids }, token),
  }
}

export const socialApi = createSocialApi()

export async function visibleCards(items: ContentArticleCard[], cityCode: string) {
  const account = socialAccount()
  if (!account || !items.length) return items
  const result = await socialApi.stats(cityCode, items.map(card => card.articleId), socialToken())
  if (account !== socialAccount()) return []
  return items.filter(card => !result[card.articleId]?.hidden)
}
