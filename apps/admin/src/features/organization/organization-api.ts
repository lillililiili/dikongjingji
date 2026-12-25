import type { BusinessKind, BusinessIdentity, BusinessDecision } from '@/core/auth/business'
import type { ApiClient } from '@/core/http/api-client'
import type { Page } from '@/core/ui/use-paged-list'

// 契约 contracts/openapi-ops-organization.yaml 1.1.0（S6-01 加了开通服务商资料）。

export type OrganizationType = 'PROVIDER' | 'CUSTOMER'
export type QualificationStatus = 'NOT_SUBMITTED' | 'SUBMITTED' | 'APPROVED' | 'REJECTED'
export type ReviewDecision = 'APPROVE' | 'REJECT'
export type GrantableRole = 'PROVIDER_OPERATOR' | 'PROVIDER_ADMIN' | 'CUSTOMER'
/** 服务商资料（巡检模块的 inspection_provider_profile）：未开通 / 已开通 / 已停用。企业客户没有这一项。 */
export type ProviderProfileStatus = 'NOT_OPENED' | 'ACTIVE' | 'DISABLED'

export const ORGANIZATION_TYPE_OPTIONS: ReadonlyArray<{ value: OrganizationType, label: string, hint: string }> = [
  { value: 'PROVIDER', label: '经营机构', hint: '销售商品、提供服务或主办活动。建档后可在本机构开通企业采购。' },
  { value: 'CUSTOMER', label: '企业客户', hint: '员工可代表企业下单。建档后请到「采购成员」指定首位管理员。' },
]

export const QUALIFICATION_STATUS_OPTIONS: ReadonlyArray<{
  value: QualificationStatus
  label: string
  tag: 'info' | 'warning' | 'success' | 'danger'
}> = [
  { value: 'NOT_SUBMITTED', label: '待补资料', tag: 'info' },
  { value: 'SUBMITTED', label: '待审核', tag: 'warning' },
  { value: 'APPROVED', label: '已通过', tag: 'success' },
  { value: 'REJECTED', label: '退回补正', tag: 'danger' },
]

export const PROVIDER_PROFILE_STATUS_LABELS: Record<ProviderProfileStatus, { label: string, tag: 'info' | 'success' | 'warning' }> = {
  NOT_OPENED: { label: '未开通', tag: 'info' },
  ACTIVE: { label: '已开通', tag: 'success' },
  DISABLED: { label: '已停用', tag: 'warning' },
}

/**
 * “开通服务商资料”按钮能不能点、为什么不能点（和后端 OrganizationOnboardingService.openProviderProfile 的规则一致）：
 * 只有在用的经营机构，资质审核通过（有审核通过时间）后才能开通；已开通的不用再开。
 */
export function providerProfileOpening(detail: OpsOrganizationDetail):
{ visible: boolean, canOpen: boolean, reason: string | null } {
  const organization = detail.organization
  if (organization.type !== 'PROVIDER' || !detail.providerProfileStatus) {
    return { visible: false, canOpen: false, reason: null }
  }
  if (detail.providerProfileStatus === 'ACTIVE') {
    return { visible: true, canOpen: false, reason: '已开通' }
  }
  if (organization.status !== 'ACTIVE') {
    return { visible: true, canOpen: false, reason: '机构已停用，不能开通' }
  }
  if (!organization.qualificationReviewedAt) {
    return { visible: true, canOpen: false, reason: '资质审核通过后才能开通' }
  }
  return { visible: true, canOpen: true, reason: null }
}

export const GRANTABLE_ROLE_LABELS: Record<GrantableRole, { label: string, hint: string }> = {
  PROVIDER_OPERATOR: { label: '机构操作员', hint: '管理入驻资料，使用本企业已开通的业务功能' },
  PROVIDER_ADMIN: { label: '机构管理员', hint: '在工作台管理本机构员工账号及查看团队在线时长' },
  CUSTOMER: { label: '客户', hint: 'App 客户账号，代表企业下单需另行授权采购成员' },
}

export function organizationTypeLabel(type: OrganizationType): string {
  return ORGANIZATION_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? type
}

export function qualificationStatus(status: QualificationStatus) {
  return QUALIFICATION_STATUS_OPTIONS.find((option) => option.value === status) ?? QUALIFICATION_STATUS_OPTIONS[0]!
}

export interface OpsOrganization {
  organizationId: string
  organizationCode: string
  name: string
  type: OrganizationType
  creditCode?: string | null
  procurementEnabled?: boolean
  businessIdentities?: BusinessIdentity[]
  cityCode: string | null
  cityName: string | null
  status: string
  qualificationStatus: QualificationStatus
  qualificationReviewedAt: string | null
  createdAt: string
}

export interface QualificationHistory {
  version: number
  event: string
  actorName: string | null
  occurredAt: string
  reason: string | null
  subjectName: string | null
  licenseNumber: string | null
  fileNames: string | null
}
export type AttachmentPurpose = 'BUSINESS_LICENSE' | 'SUPPORTING' | 'LEGACY'
export interface OpsQualification {
  subjectName: string
  licenseNumber: string
  businessScope: string | null
  qualificationNote: string | null
  status: QualificationStatus
  submittedAt: string | null
  submittedByName?: string | null
  history?: QualificationHistory[]
  reviewedAt: string | null
  rejectReason: string | null
  version: number
}

export interface OpsAttachment {
  attachmentId: string
  purpose?: AttachmentPurpose
  fileName: string
  contentType: string
  sizeBytes: number
  uploadedAt: string
}

export interface OpsAccount {
  accountId: string
  loginName: string
  displayName: string
  status: string
  roles: string[]
  createdAt: string
}

export interface OpsOrganizationDetail {
  organization: OpsOrganization
  qualification: OpsQualification | null
  attachments: OpsAttachment[]
  accounts: OpsAccount[]
  grantableRoles: GrantableRole[]
  /** 服务商资料的状态；企业客户为 null（1.1.0）。 */
  providerProfileStatus: ProviderProfileStatus | null
}

export interface OpsAccountCreated {
  account: OpsAccount
  initialPassword: string
}

export interface OrganizationFilters {
  keyword: string
  type: OrganizationType | BusinessKind | 'IDENTITY_PENDING' | 'REVIEW_PENDING' | 'PROCUREMENT' | ''
  qualificationStatus: QualificationStatus | ''
}

export interface QualificationDraft {
  subjectName: string
  licenseNumber: string
  businessScope: string
  qualificationNote: string
}

/** 平台城市目录（公开接口 GET /api/v1/platform/cities，openapi-platform-city.yaml）里选城市用的部分。 */
export interface DirectoryCity {
  code: string
  name: string
  provinceName: string
  serviceStatus?: 'OPEN' | 'PREPARING' | 'CLOSED'
}

interface CityDirectoryResponse {
  provinces: Array<{ cities: DirectoryCity[] }>
}

function blankToNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

export function createOrganizationApi(http: ApiClient) {
  const base = '/api/v1/ops/organizations'
  const one = (id: string) => `${base}/${encodeURIComponent(id)}`
  return {
    list(filters: OrganizationFilters, page: number, size: number): Promise<Page<OpsOrganization>> {
      return http.get<Page<OpsOrganization>>(base, {
        keyword: filters.keyword.trim(),
        type: filters.type,
        qualificationStatus: filters.qualificationStatus,
        page,
        size,
      })
    },
    create(idempotencyKey: string, type: OrganizationType, name: string, cityCode: string, creditCode: string, businessIdentities?: BusinessKind[]):
    Promise<OpsOrganizationDetail> {
      return http.post<OpsOrganizationDetail>(base,
        { type, name: name.trim(), cityCode, creditCode: creditCode.trim().toUpperCase(), ...(businessIdentities && { businessIdentities }) }, { idempotencyKey })
    },
    decideBusiness(id: string, kind: BusinessKind, action: BusinessDecision, version: number, reason?: string) {
      return http.put<OpsOrganizationDetail>(one(id) + '/business-identities/' + kind, { action, version, reason })
    },
    detail(id: string): Promise<OpsOrganizationDetail> {
      return http.get<OpsOrganizationDetail>(one(id))
    },
    submitQualification(id: string, draft: QualificationDraft, version: number | null): Promise<OpsOrganizationDetail> {
      return http.put<OpsOrganizationDetail>(`${one(id)}/qualification`, {
        subjectName: draft.subjectName.trim(),
        licenseNumber: draft.licenseNumber.trim().toUpperCase(),
        businessScope: blankToNull(draft.businessScope),
        qualificationNote: blankToNull(draft.qualificationNote),
        version,
      })
    },
    review(id: string, decision: ReviewDecision, reason: string, version: number): Promise<OpsOrganizationDetail> {
      return http.post<OpsOrganizationDetail>(`${one(id)}/qualification/review`,
        { decision, reason: blankToNull(reason), version })
    },
    uploadAttachment(id: string, file: File): Promise<OpsOrganizationDetail> {
      const form = new FormData()
      form.append('file', file, file.name)
      return http.request<OpsOrganizationDetail>('POST', `${one(id)}/attachments`, { form })
    },
    removeAttachment(id: string, attachmentId: string): Promise<OpsOrganizationDetail> {
      return http.delete<OpsOrganizationDetail>(`${one(id)}/attachments/${encodeURIComponent(attachmentId)}`)
    },
    downloadAttachment(id: string, attachmentId: string) {
      return http.download(`${one(id)}/attachments/${encodeURIComponent(attachmentId)}/content`)
    },
    createAccount(id: string, loginName: string, displayName: string, roles: GrantableRole[]):
    Promise<OpsAccountCreated> {
      return http.post<OpsAccountCreated>(`${one(id)}/accounts`,
        { loginName: loginName.trim(), displayName: displayName.trim(), roles })
    },
    /** 开通服务商资料（幂等，没有请求体）。 */
    openProviderProfile(id: string): Promise<OpsOrganizationDetail> {
      return http.post<OpsOrganizationDetail>(`${one(id)}/provider-profile`)
    },
    replaceRoles(id: string, accountId: string, roles: GrantableRole[]): Promise<OpsOrganizationDetail> {
      return http.put<OpsOrganizationDetail>(`${one(id)}/accounts/${encodeURIComponent(accountId)}/roles`, { roles })
    },
    async cities(): Promise<DirectoryCity[]> {
      const directory = await http.get<CityDirectoryResponse>('/api/v1/platform/cities')
      return directory.provinces.flatMap((province) => province.cities)
    },
  }
}

export type OrganizationApi = ReturnType<typeof createOrganizationApi>
