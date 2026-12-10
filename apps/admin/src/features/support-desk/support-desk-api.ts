import type { ApiClient } from '@/core/http/api-client'
import { registerErrorMessages } from '@/core/http/api-error'
import { charCount } from '@/core/ui/format'
import type { Page } from '@/core/ui/use-paged-list'

// 契约 contracts/openapi-support.yaml 的回复方接口（SupportDeskController）：
// - provider：/api/v1/provider/conversations…，本机构作为商家或服务商的会话（机构工作台“客服会话”）；
// - platform：/api/v1/platform/support/conversations…，对方是“平台客服”的会话（1.1.0 起平台客服和平台运营都能用，
//   运营端“客服”分组的“客服会话”），列表能按 sort=UNREAD_FIRST 把有未读的排前面。
// 客户只给显示名，不交换手机号；客户也看不到是哪个操作员回的。

registerErrorMessages({
  SUPPORT_IDEMPOTENCY_KEY_REUSED: '这条回复和刚才提交的内容不一致，请重新发送',
  SUPPORT_COUNTERPART_UNAVAILABLE: '这个会话现在不能回复',
})

export type CounterpartKind = 'PLATFORM' | 'MERCHANT' | 'PROVIDER'
export type SenderSide = 'CUSTOMER' | 'COUNTERPART'
export type MessageKind = 'TEXT' | 'CARD'
export type SupportSystemEvent = 'RECEPTION_ENDED'
export type CardType = 'PRODUCT' | 'MALL_ORDER' | 'MALL_INQUIRY' | 'INSPECTION_SERVICE' | 'INSPECTION_ORDER'
  | 'PRO_SERVICE' | 'ACTIVITY' | 'ACTIVITY_ENROLLMENT' | 'VENUE' | 'VENUE_BOOKING' | 'RENTAL_INQUIRY'
  | 'RENTAL_ORDER' | 'DEMAND'

export interface LastMessage {
  senderSide: SenderSide
  kind: MessageKind
  systemEvent?: SupportSystemEvent | null
  preview: string
  sentAt: string
}

export interface DeskConversation {
  conversationId: string
  counterpartKind: CounterpartKind
  customer: { name: string }
  lastMessage: LastMessage | null
  unreadCount: number
  createdAt: string
  assignment?: DeskAssignment | null
}

export interface DeskAssignment {
  state: 'WAITING' | 'ACTIVE' | 'ENDED'
  operatorId: string | null
  operatorName: string | null
  waitingSince: string | null
  version: number
  canReply: boolean
  canEnd: boolean
  canTransfer: boolean
}

export interface ReceptionStatus {
  operatorId: string
  accepting: boolean
  heartbeatSeconds: number
}

export interface AvailableAgent {
  operatorId: string
  displayName: string
  activeCount: number
}

export interface DeskConversationPage extends Page<DeskConversation> {
  /** 当前平台或机构所有会话的未读消息总数，不受队列与搜索条件影响。 */
  unreadCount: number
}

export interface SupportCard {
  type: CardType
  refId: string
  title: string
  subtitle: string | null
}

export interface SupportMessage {
  messageId: string
  seq: number
  senderSide: SenderSide
  mine: boolean
  kind: MessageKind
  systemEvent?: SupportSystemEvent | null
  text: string | null
  card: SupportCard | null
  sentAt: string
}

export interface DeskMessagePage {
  conversation: DeskConversation
  /** 按时间先后。 */
  items: SupportMessage[]
  hasMore: boolean
  /** 还有更早的消息时，下一页的 before。 */
  nextBefore: number | null
}

/** 回复方：机构（商家、服务商）还是平台客服。 */
export type DeskSide = 'provider' | 'platform'

/** 平台客服会话列表的排序（契约 1.1.0 SupportDeskSort）。 */
export type DeskSort = 'LATEST' | 'UNREAD_FIRST'
export type DeskQueue = 'ALL' | 'UNREAD' | 'AWAITING_REPLY'
export type DeskScope = 'MINE' | 'WAITING' | 'ALL'

export interface DeskConversationFilters {
  /** 只有 platform 一侧认；不给按后端默认（LATEST）。 */
  sort?: DeskSort
  queue?: DeskQueue
  scope?: DeskScope
  keyword?: string
}

export const DESK_BASE: Record<DeskSide, string> = {
  provider: '/api/v1/provider/conversations',
  platform: '/api/v1/platform/support/conversations',
}

export const REPLY_MAX = 500
export const MESSAGE_PAGE_SIZE = 30

export const CARD_TYPE_LABELS: Record<CardType, string> = {
  PRODUCT: '商品',
  MALL_ORDER: '商城订单',
  MALL_INQUIRY: '商品询价单',
  INSPECTION_SERVICE: '巡检服务',
  INSPECTION_ORDER: '巡检服务单',
  PRO_SERVICE: '专业服务',
  ACTIVITY: '活动',
  ACTIVITY_ENROLLMENT: '活动报名',
  VENUE: '场馆',
  VENUE_BOOKING: '到馆预约',
  RENTAL_INQUIRY: '租赁询价单',
  RENTAL_ORDER: '租赁订单',
  DEMAND: '需求',
}

/** 客户找的是本机构的哪一面：商家（商城、租赁、询价）还是服务商（巡检、专业服务）。 */
export const COUNTERPART_LABELS: Record<CounterpartKind, string> = {
  PLATFORM: '平台客服',
  MERCHANT: '找商家',
  PROVIDER: '找服务商',
}

/** 列表里最后一条：谁说的 + 前 60 个字（卡片是标题）。 */
export function lastMessageLabel(message: LastMessage | null): string {
  if (!message) return '—'
  if (message.systemEvent === 'RECEPTION_ENDED') return `系统通知：${message.preview}`
  const who = message.senderSide === 'CUSTOMER' ? '客户' : '我方'
  const body = message.kind === 'CARD' ? `[卡片] ${message.preview}` : message.preview
  return `${who}：${body}`
}

// 11 位手机号（前后不是数字）。平台不交换手机号，回复里也不要留。
const MOBILE = /(^|\D)1[3-9]\d{9}(?!\d)/
// 换行、回车、制表符以外的控制字符，后端也拒绝。
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

/** 回复前检查：1–500 字（按码点、去掉首尾空白）、不含控制字符、不留手机号。返回第一条错误或 null。 */
export function replyError(text: string): string | null {
  const value = text.trim()
  if (!value) return '请先写回复内容'
  if (charCount(value) > REPLY_MAX) return `回复最多 ${REPLY_MAX} 个字`
  if (CONTROL.test(value)) return '回复里有不能显示的字符，请删掉后再发'
  if (MOBILE.test(value)) return '平台不交换手机号，回复里请不要留手机号，有事在这里沟通'
  return null
}

export function createSupportDeskApi(http: ApiClient, side: DeskSide = 'provider') {
  const base = DESK_BASE[side]
  const one = (id: string) => `${base}/${encodeURIComponent(id)}`
  return {
    side,
    ticket(signal?: AbortSignal): Promise<{ ticket: string; expiresInSeconds: number }> {
      return http.post('/api/v1/support/realtime/ticket', { scope: side === 'platform' ? 'PLATFORM' : 'PROVIDER' }, { signal })
    },
    conversations(filters: DeskConversationFilters, page: number, size: number): Promise<DeskConversationPage> {
      const query = side === 'platform'
        ? { page, size, sort: filters.sort, queue: filters.queue, scope: filters.scope, keyword: filters.keyword?.trim() || undefined }
        : { page, size }
      return http.get<DeskConversationPage>(base, query)
    },
    /** 不带 before 是最新一页；往前翻带上一页的 nextBefore。不改未读，读过要调 read。 */
    messages(id: string, before: number | null = null, size = MESSAGE_PAGE_SIZE): Promise<DeskMessagePage> {
      return http.get<DeskMessagePage>(`${one(id)}/messages`, { before, size })
    },
    /** 同一个幂等键带同样的内容重复提交，返回第一次那条。 */
    reply(id: string, text: string, idempotencyKey: string): Promise<SupportMessage> {
      return http.post<SupportMessage>(`${one(id)}/messages`, { text: text.trim() }, { idempotencyKey })
    },
    read(id: string): Promise<DeskConversation> {
      return http.post<DeskConversation>(`${one(id)}/read`)
    },
  }
}

export type SupportDeskApi = ReturnType<typeof createSupportDeskApi>

/** 平台接待操作。机构工作台继续使用机构会话接口。 */
export function createReceptionApi(http: ApiClient) {
  const base = '/api/v1/platform/support'
  const action = (id: string, verb: 'transfer' | 'end') => `${base}/conversations/${encodeURIComponent(id)}/${verb}`
  return {
    status: () => http.get<ReceptionStatus>(base + '/reception'),
    setAccepting: (accepting: boolean) => http.put<ReceptionStatus>(base + '/reception', { accepting }),
    heartbeat: () => http.post<ReceptionStatus>(base + '/reception/heartbeat'),
    agents: () => http.get<{ items: AvailableAgent[] }>(base + '/reception/agents'),
    transfer: (id: string, operatorId: string, version: number) => http.post<void>(action(id, 'transfer'), { operatorId, version }),
    end: (id: string, version: number) => http.post<void>(action(id, 'end'), { version }),
  }
}

/** 往前翻页拿到的更早消息接在前面，按 seq 去重、排序（同一条不会出现两次）。 */
export function mergeMessages(current: SupportMessage[], incoming: SupportMessage[]): SupportMessage[] {
  const bySeq = new Map<number, SupportMessage>()
  for (const message of [...current, ...incoming]) bySeq.set(message.seq, message)
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq)
}
