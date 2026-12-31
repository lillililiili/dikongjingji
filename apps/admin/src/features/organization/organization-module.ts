import { OfficeBuilding } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PLATFORM_OPERATOR'] as const

/** 机构入驻与资质审核（契约 openapi-ops-organization.yaml）：只给平台运营。 */
export const organizationModule: AdminModule = {
  key: 'organization',
  menu: [
    { path: '/societies', title: '学会管理', icon: OfficeBuilding, group: 'OPS_MERCHANT', roles: ROLES, order: 12 },
    { path: '/organization-applications', title: '入驻及身份审核', icon: OfficeBuilding, group: 'OPS_MERCHANT', roles: ROLES, order: 15 },
    { path: '/organizations', title: '机构管理', icon: OfficeBuilding, group: 'OPS_MERCHANT', roles: ROLES, order: 10 },
  ],
  routes: [
    { path: '/societies', name: 'society-admin', component: () => import('@/features/society/Societies.vue'), meta: {title: '学会管理', roles: ROLES} },
    {
      path: '/organization-applications',
      name: 'organization-applications',
      component: () => import('./OrganizationListPage.vue'),
      meta: { title: '入驻及身份审核', roles: ROLES },
    },
    {
      path: '/organizations',
      name: 'organizations',
      component: () => import('./OrganizationListPage.vue'),
      meta: { title: '机构管理', roles: ROLES },
    },
    {
      path: '/organizations/:organizationId/qualification/review',
      name: 'organization-review',
      redirect: { name: 'organization-detail' },
      meta: { title: '资质审核详情', roles: ROLES },
    },
    {
      path: '/organizations/:organizationId/qualification/assist',
      name: 'organization-assist',
      component: () => import('./QualificationWorkspace.vue'),
      meta: { title: '代企业填报', roles: ROLES },
    },
    {
      path: '/organizations/:organizationId',
      name: 'organization-detail',
      component: () => import('./OrganizationDetailPage.vue'),
      meta: { title: '机构详情', roles: ROLES },
    },
  ],
}
