import { http } from '@/core/http'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'
import { formatDateTime } from '@/core/ui/format'
import type { Page } from '@/core/ui/use-paged-list'

export const targetTypes = {
  PRODUCT: '商品', CATEGORY: '商城分类', CHANNEL: '首页频道', ACTIVITY: '赛事研学活动',
  VENUE: '体验场馆', INSPECTION: '巡检服务', PRO_SERVICE: '专业服务',
} as const
export const promotionStates = {
  DRAFT: '草稿', SCHEDULED: '待开始', LIVE: '展示中', EXPIRED: '已结束', OFFLINE: '已下线',
} as const
export const tones = { SKY: '天蓝', SUN: '暖橙', VIOLET: '浅紫', MINT: '薄荷绿' } as const
export type TargetType = keyof typeof targetTypes
export type PromotionState = keyof typeof promotionStates
export type SaveAction = 'DRAFT' | 'PUBLISH'
export interface PromotionContent {
  layout: 'CARD' | 'POSTER' | 'LEGACY'
  title: string
  description: string
  tag: string
  actionLabel: string
  imageUrl: string
  imageAlt: string
  tone: keyof typeof tones
  focusX: number
  focusY: number
  targetType: TargetType
  targetId: string
  pinned?: boolean
  startsAt: string | null
  endsAt: string | null
}
export interface TargetOption { id: string; name: string; imageUrl: string | null; detail: string | null }
export interface Promotion {
  id: string
  cityCode: string
  version: number
  sortOrder: number
  state: PromotionState
  draft: PromotionContent
  live: PromotionContent | null
  hasDraft: boolean
  deletable: boolean
  issue: string | null
  targetName: string
  liveTargetName: string | null
}
export interface PublishedRevision { version: number; at: string | null; operatorName: string; content: PromotionContent }
export interface PromotionFilters { cityCode: string; state: PromotionState | '' }

const root = '/api/v1/ops/home/promotions'
const cityPath = (city: string) => `${root}/${encodeURIComponent(city)}`
const itemPath = (city: string, id: string) => `${cityPath(city)}/${encodeURIComponent(id)}`

export const promotions = {
  list: (filters: PromotionFilters, page: number, size: number) =>
    http.get<Page<Promotion>>(root, { ...filters, page, size }),
  one: (city: string, id: string) => http.get<Promotion>(itemPath(city, id)),
  targets: (cityCode: string, type: TargetType, q: string, at?: string | null) =>
    http.get<{ items: TargetOption[] }>(`${root}/targets`, { cityCode, type, q, at: at && Date.parse(at) > Date.now() ? at : undefined }),
  save(city: string, existing: Promotion | null, content: PromotionContent, action: SaveAction) {
    const input = { content, action, version: existing?.version ?? 0 }
    return existing ? http.put<Promotion>(itemPath(city, existing.id), input) : http.post<Promotion>(cityPath(city), input)
  },
  offline: (item: Promotion) => http.post<Promotion>(`${itemPath(item.cityCode, item.id)}/offline`, { version: item.version }),
  remove: (item: Promotion) => http.delete<void>(itemPath(item.cityCode, item.id), { query: { version: item.version } }),
  copy: (item: Promotion, cityCode: string) =>
    http.post<Promotion>(`${itemPath(item.cityCode, item.id)}/copy`, { version: item.version, cityCode }),
  history: (item: Promotion) => http.get<{ items: PublishedRevision[] }>(`${itemPath(item.cityCode, item.id)}/history`),
  restore: (item: Promotion, revision: number) =>
    http.post<Promotion>(`${itemPath(item.cityCode, item.id)}/restore`, { version: item.version, revision }),
  order: (city: string) => http.get<{ items: Promotion[] }>(`${cityPath(city)}/order`),
  saveOrder: (city: string, ordered: Promotion[]) => http.put<void>(`${cityPath(city)}/order`, {
    items: ordered.map(({ id, version }) => ({ id, version })),
  }),
}

export function blankPromotion(): PromotionContent {
  return {
    layout: 'CARD', title: '', description: '', tag: '', actionLabel: '', imageUrl: '', imageAlt: '',
    tone: 'SKY', focusX: 50, focusY: 50, targetType: 'PRODUCT', targetId: '', startsAt: null, endsAt: null,
  }
}

const actionForTarget: Record<TargetType, string> = {
  PRODUCT: '查看商品', CATEGORY: '浏览商品', CHANNEL: '进入频道', ACTIVITY: '去报名',
  VENUE: '预约到馆', INSPECTION: '查看服务', PRO_SERVICE: '查看服务',
}

export function targetCopy(type: TargetType, name: string) {
  const actionLabel = actionForTarget[type]
  return { title: name, actionLabel, imageAlt: name ? `${actionLabel} · ${name}` : '' }
}

/** Only replace suggestions derived from the old target. A custom headline or uploaded poster belongs to the operator. */
export function selectTarget(content: PromotionContent, previous: TargetOption | null, type: TargetType, option: TargetOption | null): PromotionContent {
  const old = targetCopy(content.targetType, previous?.name ?? '')
  const next = targetCopy(type, option?.name ?? '')
  return {
    ...content, targetType: type, targetId: option?.id ?? '',
    title: !content.title || content.title === old.title ? next.title : content.title,
    actionLabel: !content.actionLabel || content.actionLabel === old.actionLabel ? (option ? next.actionLabel : '') : content.actionLabel,
    imageAlt: !content.imageAlt || content.imageAlt === old.imageAlt ? next.imageAlt : content.imageAlt,
    imageUrl: !content.imageUrl || content.imageUrl === previous?.imageUrl ? (option?.imageUrl ?? '') : content.imageUrl,
  }
}

export function displayTitle(content: PromotionContent): string {
  return content.title?.trim().replace(/\s+/g, ' ') || content.imageAlt?.trim() || '未命名轮播'
}

export function stateLabel(row: Promotion): string {
  return row.state === 'LIVE' && row.issue ? '暂未展示' : promotionStates[row.state]
}

/** 发布会同时写入草稿。只有线上版与草稿一致时才可在列表快捷置顶。 */
export function pinChange(row: Promotion): PromotionContent | null {
  if (row.state !== 'LIVE' || !row.live || row.hasDraft || row.issue) return null
  return { ...row.live, pinned: !row.live.pinned, startsAt: null, endsAt: null }
}

export function liveSlides(items: Promotion[]) {
  return items.filter((row): row is Promotion & { live: PromotionContent } =>
    row.state === 'LIVE' && !!row.live && !row.issue,
  ).sort((a, b) => Number(!!b.live.pinned) - Number(!!a.live.pinned))
}

export type FormProblems = Partial<Record<'city' | 'target' | 'title' | 'action' | 'image' | 'alt' | 'schedule', string>>
export function formProblems(city: string, c: PromotionContent, action: SaveAction): FormProblems {
  const errors: FormProblems = {}
  if (!/^\d{6}$/.test(city)) errors.city = '请选择投放城市'
  if (c.pinned && (c.startsAt || c.endsAt)) errors.schedule = '置顶后会立即长期展示。如需设置时间，请先取消置顶。'
  if (c.startsAt && c.endsAt && Date.parse(c.startsAt) >= Date.parse(c.endsAt)) errors.schedule = '结束时间必须晚于开始时间'
  if (action === 'PUBLISH') {
    if (!c.targetId) errors.target = '请选择客户点击后要打开的内容'
    if (c.layout !== 'POSTER' && !c.title?.trim()) errors.title = '请填写推广标题'
    if (c.layout !== 'POSTER' && !c.actionLabel?.trim()) errors.action = '请填写客户可见的按钮文字'
    if (!c.imageUrl) errors.image = '请选用已有主图或上传轮播图片'
    if (c.layout === 'POSTER' && !c.imageAlt?.trim()) errors.alt = '请补充海报的朗读名称'
    if (c.endsAt && Date.parse(c.endsAt) <= Date.now()) errors.schedule = '结束时间已过，请调整排期'
  }
  return errors
}

/** datetime-local displays the specified wall clock even on a computer outside China. */
export function beijingInput(value: string | null): string {
  return value ? formatDateTime(value).replace(' ', 'T') : ''
}
export function beijingInstant(value: string): string | null {
  const millis = Date.parse(`${value}+08:00`)
  return Number.isFinite(millis) ? new Date(millis).toISOString() : null
}

export function promotionError(error: unknown): string {
  if (error instanceof ApiRequestError && error.code === 'OPS_PROMOTION_PINNED') return '该城市已有置顶轮播。请在轮播排期中先取消原图置顶，再置顶这张。'
  if (error instanceof ApiRequestError && error.code === 'COMMON_INVALID_ARGUMENT' && error.serverMessage) {
    return error.serverMessage
  }
  return errorMessage(error)
}
