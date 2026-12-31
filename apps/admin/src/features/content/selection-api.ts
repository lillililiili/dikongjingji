import type { ApiClient } from '@/core/http/api-client'
import type { NewsCategory } from '../../../../shared/news'

export const topics = { LOW_ALTITUDE: '低空经济', DRONE: '无人机', ROBOT: '机器人' }
export const statuses = {
  FOUND: '检索线索', READY: '待处理', PROCESSING: '处理中',
  BLOCKED: '未发布', PUBLISHED: '已发布', WITHDRAWN: '已撤回',
}
export type Topic = keyof typeof topics
export type Status = keyof typeof statuses

export interface Source {
  id: string
  name: string
  domain: string
  licenseRef: string
  allowReprint: boolean
  allowOriginalImage: boolean
  expiresAt: string
  active: boolean
}

export const publishingKinds = { REPRINT: '授权原文转载', SUMMARY: '授权摘要', WEB: '全网独立编稿' }
export const coverKinds = { ORIGINAL: '授权原图', SUPPLIED: '稿件专用图', THEME: '主题封面', TEXT_ONLY: '纯文字' }

export interface Item {
  id: string
  topic: Topic
  status: Status
  title: string
  url: string
  sourceId: string | null
  mode: 'WEB' | 'LICENSED'
  secondaryUrl: string | null
  generatedTitle: string | null
  publishingKind: keyof typeof publishingKinds | null
  coverKind: keyof typeof coverKinds | null
  originalAuthor: string | null
  imageCredit: string | null
  createdAt: string
  reason: string | null
  articleId: string | null
  summary: string | null
}

export interface Desk {
  ready: boolean
  autoPublish: boolean
  webEnabled: boolean
  coverReady: boolean
  canManage: boolean
  canSearch: boolean
  sources: Source[]
  items: Item[]
  total: number
  page: number
  size: number
  counts: Record<Topic, number>
}

export type SourceInput = Omit<Source, 'id' | 'active'> & { rightsConfirmed: true }
export interface MaterialInput {
  sourceId: string
  topic: Topic
  title: string
  url: string
  publishedAt: string
  evidence: string
  reprintAuthorized: boolean
  originalAuthor: string | null
  coverUrl: string | null
  imageAuthorized: boolean
  imageCredit: string | null
  category: Extract<NewsCategory, 'TECHNOLOGY' | 'NEW_PRODUCT'>
  rightsConfirmed: true
}

const base = '/api/v1/ops/content/selection'

export const createSelectionApi = (http: ApiClient) => ({
  list: (topic: Topic | '', status: Status | '', page: number, size: number) =>
    http.get<Desk>(base, { topic, status, page, size }),
  search: () => http.post<void>(base + '/search', {}),
  register: (body: SourceInput) => http.post<void>(base + '/sources', body),
  revoke: (id: string) => http.post<void>(base + '/sources/' + encodeURIComponent(id) + '/revoke', {}),
  submit: (body: MaterialInput) => http.post<void>(base + '/materials', body),
  withdraw: (id: string) => http.post<void>(base + '/items/' + encodeURIComponent(id) + '/withdraw', {}),
})
