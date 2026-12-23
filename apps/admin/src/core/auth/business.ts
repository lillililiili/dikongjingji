export const BUSINESS_TYPES = [
  { kind: 'MERCHANT', label: '商家', hint: '销售商品、设备租赁、课程与售后', color: '#a64600', background: '#fff3e6' },
  { kind: 'SERVICE_PROVIDER', label: '服务商', hint: '巡检、专业服务、需求报价与履约', color: '#1658b7', background: '#eaf2ff' },
  { kind: 'ACTIVITY_ORGANIZER', label: '活动主办方', hint: '赛事研学、报名管理与活动核销', color: '#08764d', background: '#e6f7ef' },
  { kind: 'VENUE_OPERATOR', label: '场馆运营方', hint: '管理场馆、预约与到馆核销', color: '#6a3eac', background: '#f2ecff' },
] as const

export type BusinessKind = typeof BUSINESS_TYPES[number]['kind']
export const ALL_BUSINESSES = BUSINESS_TYPES.map(item => item.kind)
export interface BusinessIdentity {
  kind: BusinessKind
  status: 'PENDING' | 'ACTIVE' | 'REJECTED'
  version: number
  reason: string | null
}
export type BusinessDecision = 'APPROVE' | 'REJECT' | 'OPEN'
export const BUSINESS_STATUS = { PENDING: '待审核', ACTIVE: '已开通', REJECTED: '已驳回' } as const

export function hasBusiness(roles: readonly string[]) {
  return ALL_BUSINESSES.some(kind => roles.includes(kind))
}
