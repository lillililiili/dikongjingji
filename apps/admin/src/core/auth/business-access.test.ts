import { describe, expect, it } from 'vitest'
import { effectiveRoles } from './roles'
import { buildMenu } from '../navigation/module'
import { ADMIN_MODULES } from '@/modules'

function paths(...businessIdentities: string[]) {
  return buildMenu(ADMIN_MODULES, effectiveRoles({ roles: ['PROVIDER_OPERATOR'], businessIdentities }))
    .flatMap(group => group.items.map(item => item.path))
}

describe('机构经营身份', () => {
  it('只有机构岗位可补资料，不能经营', () => {
    expect(paths()).toEqual(['/workbench/organization'])
    expect(effectiveRoles({ roles: ['CUSTOMER'], businessIdentities: ['MERCHANT'] })).toEqual(['CUSTOMER'])
  })
  it('商家与服务商分别授权，兼营取并集', () => {
    const merchant = paths('MERCHANT')
    const service = paths('SERVICE_PROVIDER')
    expect(merchant).toContain('/workbench/products')
    expect(merchant).not.toContain('/workbench/pilots')
    expect(service).toContain('/workbench/pilots')
    expect(service).not.toContain('/workbench/rental-orders')
    expect(new Set(paths('MERCHANT', 'SERVICE_PROVIDER'))).toEqual(new Set([...merchant, ...service]))
  })
  it('主办方和场馆独立开通', () => {
    expect(paths('ACTIVITY_ORGANIZER')).toContain('/workbench/activities')
    expect(paths('ACTIVITY_ORGANIZER')).not.toContain('/workbench/venues')
    expect(paths('VENUE_OPERATOR')).toContain('/workbench/venues')
  })
})
