import type { ApiClient } from '@/core/http/api-client'
import type { Page } from '@/core/ui/use-paged-list'

// contracts/openapi-ops-circle.yaml
export const states = {
  PENDING: '待审核', PUBLISHED: '已发布', REJECTED: '已驳回', HIDDEN: '已下架',
  CLOSED: '已结束', EXPIRED: '已过期', PIN: '已置顶', RECOMMEND: '已推荐',
}
export const targets = { POST: '帖子', COMMENT: '评论', USER: '用户', MESSAGE: '私信' }
export type Tab = 'posts' | 'reports' | 'users' | 'categories'
export interface Filters { tab: Tab; keyword: string; status: string; category: string }
export interface Category { code: string; label: string; enabled: boolean; version: number; posts: number }
export interface Author { userId: string; name: string; banned: boolean; version: number }
export interface User extends Author { bio: string; cityName: string | null; verified: boolean; banReason: string }
export interface Post {
  id: string; category: string; categoryName: string; title: string; author: string; cityName: string | null
  status: Exclude<keyof typeof states, 'PIN' | 'RECOMMEND'>; createdAt: string; expiresAt: string | null
  pinned: boolean; recommended: boolean; comments: number; version: number
}
export interface Report {
  id: string; reporter: string; target: Author; type: keyof typeof targets; postId: string | null
  commentId: string | null; commentHidden: boolean | null; commentVersion: number | null; excerpt: string
  image: string; reason: string; status: 'OPEN' | 'CLOSED'; createdAt: string; resolution: string; version: number
}
interface Comment { id: string; author: string; body: string; createdAt: string; hidden: boolean; version: number }
interface Change { actorName: string; action: string; reason: string; version: number; createdAt: string }
export interface Queue extends Page<Post | Report | User | Category> {
  categories: Category[]
  pending: number
  reported: number
}
export interface Detail extends Page<Comment> {
  post: Post & {
    body: string; reason: string; workTime: string; budget: string; images: string[]; video: string
  }
  history: Change[]
}
type Identified = { id: string; version: number }
export type PostAction = 'APPROVE' | 'REJECT' | 'HIDE' | 'PIN' | 'RECOMMEND'
export type Command = Identified & {
  action: PostAction | 'BAN' | 'HIDE_COMMENT' | 'RESOLVE' | 'CATEGORY'
  reason?: string
  value?: boolean
  label?: string
}
const root = '/api/v1/ops/content/circle'
const filePattern = /^\/api\/v1\/circle\/media\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i

export function createCircleApi(http: ApiClient) {
  return {
    list(filters: Filters, page: number, size: number) {
      return http.get<Queue>(root, {
        tab: filters.tab, page, size, keyword: filters.keyword.trim() || undefined,
        status: filters.status || undefined, category: filters.tab === 'posts' ? filters.category || undefined : undefined,
      })
    },
    detail(id: string, page: number, size: number) {
      return http.get<Detail>(root + '/posts/' + encodeURIComponent(id), { page, size })
    },
    moderate(command: Command) {
      return http.post<{ ok: boolean }>(root, command)
    },
    async media(path: string, video: boolean) {
      const id = filePattern.exec(path)?.[1]
      if (!id) throw new Error('媒体地址无效')
      const { blob } = await http.download('/api/v1/ops/circle/media/' + id)
      if (!(video ? blob.type === 'video/mp4' : /^image\/(jpeg|png|webp)$/.test(blob.type))) throw new Error('文件格式不符')
      return blob
    },
  }
}
