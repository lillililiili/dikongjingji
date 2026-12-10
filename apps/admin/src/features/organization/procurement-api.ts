import type { ApiClient } from '@/core/http/api-client'

export type ProcurementRole = 'ADMIN' | 'MEMBER'

export interface ProcurementMember {
  accountId: string
  loginName: string
  displayName: string
  role: ProcurementRole
}

export interface Procurement {
  operating: boolean
  procurementEnabled: boolean
  creditCode: string | null
  members: ProcurementMember[]
}

interface ProcurementAccount {
  loginName: string
  createAccount: boolean
  displayName?: string
}

interface GrantResult {
  procurement: Procurement
  initialPassword: string | null
}

export function createProcurementApi(http: ApiClient, organizationId: string) {
  const org = '/api/v1/ops/organizations/' + encodeURIComponent(organizationId)
  const base = org + '/procurement'
  const member = (id: string) => base + '/members/' + encodeURIComponent(id)
  return {
    read: () => http.get<Procurement>(base),
    enable: (creditCode: string, account: ProcurementAccount) =>
      http.post<GrantResult>(base, { ...account, creditCode }),
    add: (account: ProcurementAccount, role: ProcurementRole) =>
      http.post<GrantResult>(base + '/members', { ...account, role }),
    changeRole: (id: string, role: ProcurementRole) => http.put<Procurement>(member(id), { role }),
    remove: (id: string) => http.delete<Procurement>(member(id)),
    openOperating: () => http.post<Procurement>(org + '/operating'),
  }
}

export type ProcurementApi = ReturnType<typeof createProcurementApi>
