import { ALL_BUSINESSES, BUSINESS_TYPES, type BusinessKind } from './business'

/** 登录资格仅由岗位决定。业务权限由服务端另行返回，禁止将岗位直接当业务身份。 */
export function effectiveRoles(account: { roles: readonly string[], businessIdentities?: readonly string[] } | null) {
  if (!account) return []
  const roles = account.roles.filter(role => !ALL_BUSINESSES.some(kind => kind === role))
  if (!roles.includes('PROVIDER_OPERATOR')) return roles
  return [...roles, ...ALL_BUSINESSES.filter(kind => account.businessIdentities?.includes(kind))]
}

/**
 * 运营端认的角色（身份模块：V001 PLATFORM_OPERATOR、PROVIDER_OPERATOR，V004 PLATFORM_SUPPORT）。
 * V006 的 LIVE_HOST（直播主办）随直播于 2026-12-15 删除，只留着在账号列表里显示旧授权。
 * 菜单和路由都按这些角色出。CUSTOMER 等别的角色进不了运营端。
 */
export const ADMIN_ROLES = [
  'PLATFORM_OPERATOR',
  'PLATFORM_SUPPORT',
  'PROVIDER_OPERATOR',
  'PROVIDER_ADMIN',
] as const

export type AdminRole = (typeof ADMIN_ROLES)[number] | BusinessKind

export const ROLE_LABELS: Record<string, string> = {
  PLATFORM_OPERATOR: '平台运营',
  PLATFORM_SUPPORT: '平台客服',
  PROVIDER_OPERATOR: '机构操作员',
  PROVIDER_ADMIN: '机构管理员',
  PROVIDER_PILOT: '飞手',
  ...Object.fromEntries(BUSINESS_TYPES.map(item => [item.kind, item.label])),
  LIVE_HOST: '直播主办（已停用）',
  CUSTOMER: '客户',
}

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role
}

export function isAdminRole(role: string): role is AdminRole {
  return (ADMIN_ROLES as readonly string[]).includes(role)
}

/** 账号的角色里有没有其中任一个。roles 为空表示只要登录。 */
export function hasAnyRole(accountRoles: readonly string[], roles: readonly string[] | undefined): boolean {
  if (!roles || roles.length === 0) return true
  return roles.some((role) => accountRoles.includes(role))
}
