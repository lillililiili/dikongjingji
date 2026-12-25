import type { ApiClient } from '@/core/http/api-client'

export type ProviderStaffRole = 'ADMIN' | 'STAFF'
export type ProviderStaffStatus = 'ACTIVE' | 'DISABLED'

export interface ProviderStaff {
  userId: string
  loginName: string
  displayName: string
  role: ProviderStaffRole
  status: ProviderStaffStatus
  self: boolean
  version: number
  createdAt: string
}

export interface ProviderStaffList {
  maxStaff: number
  items: ProviderStaff[]
}

export interface ProviderStaffCreated {
  staff: ProviderStaff
  initialPassword: string | null
}

export const STAFF_ROLE_LABELS: Record<ProviderStaffRole, { label: string; hint: string }> = {
  ADMIN: { label: '机构管理员', hint: '可管理本机构员工账号、查看团队在线时长，以及使用全部日常经营菜单' },
  STAFF: { label: '普通员工', hint: '可使用本机构已开通的全部日常经营菜单，不可管理员工账号或查看团队在线时长' },
}

export function createProviderStaffApi(http: ApiClient) {
  return {
    list(): Promise<ProviderStaffList> {
      return http.get('/api/v1/provider/staff')
    },
    create(
      input: { loginName: string; displayName: string; role: ProviderStaffRole },
      idempotencyKey: string,
    ): Promise<ProviderStaffCreated> {
      return http.post('/api/v1/provider/staff', input, { idempotencyKey })
    },
    update(
      staff: Pick<ProviderStaff, 'userId' | 'version'>,
      input: { displayName: string; role: ProviderStaffRole },
      idempotencyKey: string,
    ): Promise<ProviderStaff> {
      return http.put(`/api/v1/provider/staff/${encodeURIComponent(staff.userId)}`, input, {
        idempotencyKey,
        ifMatch: staff.version,
      })
    },
    changeStatus(
      staff: Pick<ProviderStaff, 'userId' | 'version'>,
      status: ProviderStaffStatus,
      idempotencyKey: string,
    ): Promise<ProviderStaff> {
      return http.put(
        `/api/v1/provider/staff/${encodeURIComponent(staff.userId)}/status`,
        { status },
        {
          idempotencyKey,
          ifMatch: staff.version,
        },
      )
    },
    resetPassword(
      staff: Pick<ProviderStaff, 'userId' | 'version'>,
      idempotencyKey: string,
    ): Promise<ProviderStaffCreated> {
      return http.post(`/api/v1/provider/staff/${encodeURIComponent(staff.userId)}/reset-password`, undefined, {
        idempotencyKey,
        ifMatch: staff.version,
      })
    },
    remove(staff: Pick<ProviderStaff, 'userId' | 'version'>, idempotencyKey: string): Promise<void> {
      return http.delete(`/api/v1/provider/staff/${encodeURIComponent(staff.userId)}`, {
        idempotencyKey,
        ifMatch: staff.version,
      })
    },
  }
}

export type ProviderStaffApi = ReturnType<typeof createProviderStaffApi>
