import type { ApiClient } from '@/core/http/api-client'
import type { Page } from '@/core/ui/use-paged-list'

export type DurationSort =
  | 'PERIOD_DESC'
  | 'PERIOD_ASC'
  | 'TOTAL_DESC'
  | 'TOTAL_ASC'
  | 'LAST_ACTIVE_DESC'

export type DurationIdentityKind =
  | 'CUSTOMER_PERSONAL'
  | 'CUSTOMER_ENTERPRISE'
  | 'ORG_STAFF'
  | 'ORG_PILOT'
  | 'PLATFORM_STAFF'

export type OpsPlatformStaffRole = 'PLATFORM_OPERATOR' | 'PLATFORM_SUPPORT'
export type OpsPlatformStaffRoleFilter = 'ALL' | 'PLATFORM_OPERATOR' | 'PLATFORM_SUPPORT'
export type OpsPlatformStaffStatus = 'ACTIVE' | 'DISABLED'
export type OpsPlatformStaffStatusFilter = 'ALL' | 'ACTIVE' | 'DISABLED'

export type OpsCustomerAccountStatus = 'ACTIVE' | 'CLOSING' | 'LOCKED' | 'DISABLED' | 'CLOSED'
export type OpsCustomerAccountFilterStatus = 'ALL' | 'ACTIVE' | 'CLOSING' | 'CLOSED' | 'ABNORMAL'
export type OpsOrgFilterStatus = 'ALL' | 'ACTIVE' | 'DISABLED'
export type OpsEnterpriseMemberFilterStatus = 'ALL' | 'ACTIVE' | 'ENDED' | 'CLOSED'

export type TeamMemberKind = 'STAFF_ADMIN' | 'STAFF_NORMAL' | 'PILOT'
export type TeamMemberKindFilter = 'ALL' | 'STAFF' | 'PILOT'
export type TeamMemberStatus = 'ACTIVE' | 'DISABLED' | 'REMOVED'
export type TeamMemberStatusFilter = 'ALL' | 'ACTIVE' | 'DISABLED' | 'REMOVED'

export interface OpsPersonalCustomerDuration {
  userId: string
  shortId: string
  displayName: string
  loginName: string
  maskedPhone: string | null
  status: OpsCustomerAccountStatus
  online: boolean
  periodSeconds: number
  totalSeconds: number
  lastActiveAt: string | null
}

export interface OpsEnterpriseDuration {
  enterpriseId: string
  enterpriseName: string
  maskedCreditCode: string | null
  cityName: string | null
  status: string
  activeMemberCount: number
  periodSeconds: number
  totalSeconds: number
  lastActiveAt: string | null
}

export interface OpsEnterpriseMemberDuration {
  userId: string
  shortId: string
  displayName: string
  loginName: string
  maskedPhone: string | null
  memberRole: string
  memberStatus: string
  accountStatus: OpsCustomerAccountStatus
  online: boolean
  periodSeconds: number
  totalSeconds: number
  lastActiveAt: string | null
}

export interface OpsEnterpriseMemberDurationPage extends Page<OpsEnterpriseMemberDuration> {
  enterpriseId: string
  enterpriseName: string
}

export interface OpsOrganizationDuration {
  organizationId: string
  organizationCode: string
  organizationName: string
  cityName: string | null
  status: string
  hasPilotCapability: boolean
  staffCount: number
  pilotCount: number
  staffPeriodSeconds: number
  pilotPeriodSeconds: number
  periodSeconds: number
  totalSeconds: number
  lastActiveAt: string | null
}

export interface TeamMemberDuration {
  userId: string
  shortId: string
  displayName: string
  loginLabel: string
  maskedPhone: string | null
  memberKind: TeamMemberKind
  identityKind: DurationIdentityKind
  memberStatus: TeamMemberStatus
  online: boolean
  periodSeconds: number
  totalSeconds: number
  lastActiveAt: string | null
}

export interface TeamMemberDurationPage extends Page<TeamMemberDuration> {
  organizationId: string
  organizationName: string
  hasPilotCapability: boolean
}

export interface OpsPlatformStaffDuration {
  userId: string
  shortId: string
  displayName: string
  loginName: string
  maskedPhone: string | null
  platformRoles: OpsPlatformStaffRole[]
  status: OpsPlatformStaffStatus
  online: boolean
  periodSeconds: number
  totalSeconds: number
  lastActiveAt: string | null
}

export interface SubjectDailyDuration {
  date: string
  activeSeconds: number
  sessionCount: number
  lastActiveAt: string
}

export interface SubjectDailyDurationPage extends Page<SubjectDailyDuration> {
  userId: string
  displayName: string
  identityKind: DurationIdentityKind
  scopeOrganizationId: string | null
}

export interface SubjectSessionRecord {
  sessionId: string
  terminal: string
  status: 'OPEN' | 'CLOSED'
  endReason: string | null
  startedAt: string
  endedAt: string
  durationSeconds: number
}

export interface SubjectSessionPage extends Page<SubjectSessionRecord> {
  userId: string
  displayName: string
  identityKind: DurationIdentityKind
  scopeOrganizationId: string | null
}

export const CUSTOMER_STATUS_LABELS: Record<OpsCustomerAccountStatus, { label: string; type: 'success' | 'warning' | 'info' | 'danger' }> = {
  ACTIVE: { label: '正常', type: 'success' },
  CLOSING: { label: '注销冷静期', type: 'warning' },
  LOCKED: { label: '已锁定', type: 'danger' },
  DISABLED: { label: '已停用', type: 'danger' },
  CLOSED: { label: '已注销', type: 'info' },
}

export const TEAM_MEMBER_KIND_LABELS: Record<TeamMemberKind, { label: string; type: 'primary' | 'info' | 'warning' }> = {
  STAFF_ADMIN: { label: '机构管理员', type: 'primary' },
  STAFF_NORMAL: { label: '普通员工', type: 'info' },
  PILOT: { label: '飞手', type: 'warning' },
}

export const TEAM_MEMBER_STATUS_LABELS: Record<TeamMemberStatus, { label: string; type: 'success' | 'warning' | 'info' }> = {
  ACTIVE: { label: '在职', type: 'success' },
  DISABLED: { label: '已停用', type: 'warning' },
  REMOVED: { label: '已移除', type: 'info' },
}

export const PLATFORM_ROLE_LABELS: Record<OpsPlatformStaffRole, { label: string; type: 'primary' | 'warning' }> = {
  PLATFORM_OPERATOR: { label: '平台运营', type: 'primary' },
  PLATFORM_SUPPORT: { label: '平台客服', type: 'warning' },
}

export const PLATFORM_STAFF_STATUS_LABELS: Record<OpsPlatformStaffStatus, { label: string; type: 'success' | 'info' }> = {
  ACTIVE: { label: '在用', type: 'success' },
  DISABLED: { label: '已停用', type: 'info' },
}

export interface DurationListParams {
  from: string
  to: string
  q?: string
  status?: string
  sort?: DurationSort
  page?: number
  size?: number
}

export interface TeamDurationListParams {
  from: string
  to: string
  q?: string
  memberKind?: TeamMemberKindFilter
  memberStatus?: TeamMemberStatusFilter
  sort?: DurationSort
  page?: number
  size?: number
}

export function createOpsOnlineDurationApi(http: ApiClient) {
  return {
    personalCustomers(params: DurationListParams): Promise<Page<OpsPersonalCustomerDuration>> {
      return http.get('/api/v1/ops/online-duration/personal-customers', {
        from: params.from,
        to: params.to,
        q: params.q?.trim() || undefined,
        status: params.status && params.status !== 'ALL' ? params.status : undefined,
        sort: params.sort ?? 'PERIOD_DESC',
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
    enterprises(params: DurationListParams): Promise<Page<OpsEnterpriseDuration>> {
      return http.get('/api/v1/ops/online-duration/enterprises', {
        from: params.from,
        to: params.to,
        q: params.q?.trim() || undefined,
        status: params.status && params.status !== 'ALL' ? params.status : undefined,
        sort: params.sort ?? 'PERIOD_DESC',
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
    enterpriseMembers(
      enterpriseId: string,
      params: {
        from: string
        to: string
        q?: string
        memberStatus?: OpsEnterpriseMemberFilterStatus
        sort?: DurationSort
        page?: number
        size?: number
      },
    ): Promise<OpsEnterpriseMemberDurationPage> {
      return http.get(`/api/v1/ops/online-duration/enterprises/${encodeURIComponent(enterpriseId)}/members`, {
        from: params.from,
        to: params.to,
        q: params.q?.trim() || undefined,
        memberStatus: params.memberStatus && params.memberStatus !== 'ALL' ? params.memberStatus : undefined,
        sort: params.sort ?? 'PERIOD_DESC',
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
    organizations(params: DurationListParams): Promise<Page<OpsOrganizationDuration>> {
      return http.get('/api/v1/ops/online-duration/organizations', {
        from: params.from,
        to: params.to,
        q: params.q?.trim() || undefined,
        status: params.status && params.status !== 'ALL' ? params.status : undefined,
        sort: params.sort ?? 'PERIOD_DESC',
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
    organizationMembers(organizationId: string, params: TeamDurationListParams): Promise<TeamMemberDurationPage> {
      return http.get(`/api/v1/ops/online-duration/organizations/${encodeURIComponent(organizationId)}/members`, {
        from: params.from,
        to: params.to,
        q: params.q?.trim() || undefined,
        memberKind: params.memberKind && params.memberKind !== 'ALL' ? params.memberKind : undefined,
        memberStatus: params.memberStatus && params.memberStatus !== 'ALL' ? params.memberStatus : undefined,
        sort: params.sort ?? 'PERIOD_DESC',
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
    platformStaff(params: {
      from: string
      to: string
      q?: string
      role?: OpsPlatformStaffRoleFilter
      status?: OpsPlatformStaffStatusFilter
      sort?: DurationSort
      page?: number
      size?: number
    }): Promise<Page<OpsPlatformStaffDuration>> {
      return http.get('/api/v1/ops/online-duration/platform-staff', {
        from: params.from,
        to: params.to,
        q: params.q?.trim() || undefined,
        role: params.role && params.role !== 'ALL' ? params.role : undefined,
        status: params.status && params.status !== 'ALL' ? params.status : undefined,
        sort: params.sort ?? 'PERIOD_DESC',
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
    subjectDaily(
      userId: string,
      params: {
        identityKind: DurationIdentityKind
        scopeOrganizationId?: string | null
        from: string
        to: string
        page?: number
        size?: number
      },
    ): Promise<SubjectDailyDurationPage> {
      return http.get(`/api/v1/ops/online-duration/subjects/${encodeURIComponent(userId)}/daily`, {
        identityKind: params.identityKind,
        scopeOrganizationId: params.scopeOrganizationId ?? undefined,
        from: params.from,
        to: params.to,
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
    subjectSessions(
      userId: string,
      params: {
        identityKind: DurationIdentityKind
        scopeOrganizationId?: string | null
        from: string
        to: string
        page?: number
        size?: number
      },
    ): Promise<SubjectSessionPage> {
      return http.get(`/api/v1/ops/online-duration/subjects/${encodeURIComponent(userId)}/sessions`, {
        identityKind: params.identityKind,
        scopeOrganizationId: params.scopeOrganizationId ?? undefined,
        from: params.from,
        to: params.to,
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
  }
}

export type OpsOnlineDurationApi = ReturnType<typeof createOpsOnlineDurationApi>

export function createProviderOnlineDurationApi(http: ApiClient) {
  return {
    members(params: TeamDurationListParams): Promise<TeamMemberDurationPage> {
      return http.get('/api/v1/provider/online-duration/members', {
        from: params.from,
        to: params.to,
        q: params.q?.trim() || undefined,
        memberKind: params.memberKind && params.memberKind !== 'ALL' ? params.memberKind : undefined,
        memberStatus: params.memberStatus && params.memberStatus !== 'ALL' ? params.memberStatus : undefined,
        sort: params.sort ?? 'PERIOD_DESC',
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
    memberDaily(
      userId: string,
      params: {
        identityKind: DurationIdentityKind
        from: string
        to: string
        page?: number
        size?: number
      },
    ): Promise<SubjectDailyDurationPage> {
      return http.get(`/api/v1/provider/online-duration/members/${encodeURIComponent(userId)}/daily`, {
        identityKind: params.identityKind,
        from: params.from,
        to: params.to,
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
    memberSessions(
      userId: string,
      params: {
        identityKind: DurationIdentityKind
        from: string
        to: string
        page?: number
        size?: number
      },
    ): Promise<SubjectSessionPage> {
      return http.get(`/api/v1/provider/online-duration/members/${encodeURIComponent(userId)}/sessions`, {
        identityKind: params.identityKind,
        from: params.from,
        to: params.to,
        page: params.page ?? 1,
        size: params.size ?? 20,
      })
    },
  }
}

export type ProviderOnlineDurationApi = ReturnType<typeof createProviderOnlineDurationApi>
