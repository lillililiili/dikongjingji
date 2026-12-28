import { createInspectionAccountApi } from '@/features/inspection/data/service-flow/inspection-account-api'

export async function readProcurementBuyer(request: Parameters<typeof createInspectionAccountApi>[0], token: string) {
  const { identity, displayName } = await createInspectionAccountApi(request).loadCurrent(token)
  if (identity?.type === 'ENTERPRISE') {
    const organizationName = identity.enterpriseName?.trim()
    if (!organizationName) throw new Error('未能读取当前采购企业')
    return { kind: 'ORGANIZATION' as const, organizationName, contactName: displayName }
  }
  return { kind: 'PERSONAL' as const, organizationName: null, contactName: displayName }
}
