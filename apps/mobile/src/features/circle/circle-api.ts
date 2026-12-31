import {
  captureOwner, handleGrantError, identityBlocked, headers, identityVersion, linkEnabled, token, type Account, type LinkResult,
} from './circle-identity'
export * from './circle-identity'
import { createBookingUuid } from '../inspection/application/service-flow/booking-crypto'
import { publicRequest } from '../inspection/data/service-flow/uni-booking-http-client'
import { CIRCLE_PREVIEW_ENABLED, CIRCLE_WRITE_PREVIEW_ENABLED, CIRCLE_CHAT_PREVIEW_ENABLED } from './application/circle-preview'

export const canWrite = CIRCLE_PREVIEW_ENABLED && CIRCLE_WRITE_PREVIEW_ENABLED
export const chatEnabled = CIRCLE_PREVIEW_ENABLED && CIRCLE_CHAT_PREVIEW_ENABLED
export const base = '/api/v1/circle/'

export interface Profile {
  userId: string
  name: string
  avatarUrl: string
  bio: string
  cityCode: string
  cityName: string
  skills: string[]
  equipment: string
  works: string[]
  mine: boolean
  following: boolean
  blocked: boolean
  verified: boolean
  certified: boolean
  followers: number
  followingCount: number
  banned: boolean
  isPilot: boolean
  version: number
}
export const labels = {
  PENDING: '待审核', PUBLISHED: '已发布', REJECTED: '未通过', CLOSED: '已解决',
  EXPIRED: '已过期', HIDDEN: '已下架', DELETED: '已删除',
}
export interface Post {
  id: string
  category: string
  categoryName: string
  title: string
  body: string
  cityCode: string
  cityName: string
  images: string[]
  video: string
  author: Profile
  status: keyof typeof labels
  budget: string
  workTime: string
  reason: string
  createdAt: string
  expiresAt: string
  pinned: boolean
  recommended: boolean
  likes: number
  version: number
  comments: number
  favorites: number
  liked: boolean
  favorited: boolean
  mine: boolean
}
export interface Remark {
  id: string
  postId: string
  author: Profile
  body: string
  createdAt: string
  parentId?: string
}
export interface Page<T> { items: T[]; hasMore: boolean }
export interface Feed extends Page<Post> {
  categories: {code: string; label: string; enabled: boolean}[]
  me: Profile | null
  canPost: boolean
  canChat: boolean
  unread: number
}
export interface Detail { canChat: boolean; post: Post; comments: Remark[]; hasMore: boolean }
export interface Home extends Page<Post> { invitable: boolean; canLink: boolean; canChat: boolean; profile: Profile }
export type Args = Record<string, string | undefined>
export type Action = 'REPORT' | 'FOLLOW' | 'BLOCK' | 'LIKE' | 'FAVORITE' | 'CLOSE' | 'DELETE'
type Query = Record<string, string | number | undefined>
type Body = Record<string, unknown>

export function queryString(values: Query): string {
  const query = Object.entries(values).flatMap(([key, value]) => value === undefined || value === ''
    ? [] : [encodeURIComponent(key) + '=' + encodeURIComponent(String(value))])
  return query.length ? '?' + query.join('&') : ''
}
export interface Note {
  kind?: string
  id: string
  body: string
  postId?: string
  createdAt: string
  read: boolean
}
export interface Message {
  id: string
  body: string
  image?: string
  createdAt: string
  mine: boolean
  read: boolean
}
export interface Chat extends Page<Message> { peer: Profile }
export interface Thread { peer: Profile; last: Message; unread: number }
export interface Inbox {
  notes: Note[]
  hasMore: boolean
  unread: number
  items: Thread[]
  threadsHasMore: boolean
  canChat: boolean
}
interface Reads {
  me: Account
  inbox: Inbox
  chat: Chat
  feed: Feed
  post: Detail
  profile: Home
  followers: Page<Profile>
  following: Page<Profile>
  blocked: Page<Profile>
}
interface Writes {
  link: LinkResult
  read: { unread: number }
  send: { message: Message }
  comment: { comment: Remark }
  save: { post: Post }
  profile: { profile: Profile }
  action: { ok: boolean }
}
async function request<T>(endpoint: string, method: 'GET' | 'POST', params: string, data?: Body, commandKey?: string) {
  const owner = captureOwner()
  const auth = token()
  const version = identityVersion.value
  const management = endpoint === 'me' || endpoint === 'link'
  if (!auth && (method === 'POST' || management)) throw new Error('请先登录')
  if (!management && identityBlocked.value) throw new Error('请先核验当前身份')
  if (management && !linkEnabled) throw new Error('暂未开放身份关联')
  const header = headers(auth, management)
  if (commandKey) header['Idempotency-Key'] = commandKey
  try {
    const result = await publicRequest<T>({ url: base + endpoint + params, method, headers: header, data })
    owner()
    return result
  } catch (e) {
    handleGrantError(e, version)
    throw e
  }
}

export async function api<K extends keyof Reads>(endpoint: K, data: Query = {}, page = 1) {
  if (!CIRCLE_PREVIEW_ENABLED || (endpoint === 'chat' && !chatEnabled)) throw new Error('飞行圈尚未开通')
  return request<Reads[K]>(endpoint, 'GET', endpoint === 'me' ? '' : queryString({ ...data, page, size: 15 }))
}

export async function send<K extends keyof Writes>(endpoint: K, data: Body, commandKey?: string) {
  if (!CIRCLE_PREVIEW_ENABLED || (endpoint === 'send' && !chatEnabled)
      || (!canWrite && (endpoint === 'comment' || endpoint === 'save' || endpoint === 'profile'))) throw new Error('暂未开放发布')
  return request<Writes[K]>(endpoint, 'POST', '', data, commandKey)
}

// One key per form and payload. A timeout can be retried without creating a second post or comment.
export function submission<K extends 'save' | 'comment' | 'send'>(endpoint: K) {
  const owner = captureOwner()
  let previous = ''
  let id = ''
  return async (payload: Body) => {
    owner()
    const next = JSON.stringify(payload)
    if (next !== previous) {
      previous = next
      id = createBookingUuid()
    }
    const result = await send(endpoint, payload, id)
    previous = ''
    return result
  }
}

export function action(kind: Action, data: Body) {
  if (!canWrite && !['REPORT', 'BLOCK', 'DELETE', 'CLOSE'].includes(kind)) throw new Error('暂未开放互动')
  return send('action', { ...data, action: kind })
}
