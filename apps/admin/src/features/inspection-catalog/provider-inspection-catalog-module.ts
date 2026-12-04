import { Aim } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PROVIDER_OPERATOR'] as const

/** 服务商工作台·巡检服务目录（契约 openapi-provider-supply.yaml 1.0.0）：维护本机构的巡检服务与覆盖城市。 */
export const providerInspectionCatalogModule: AdminModule = {
  key: 'provider-inspection-catalog',
  menu: [
    { path: '/workbench/inspection-services', title: '巡检服务', icon: Aim, group: 'WB_SERVICE', roles: ROLES, order: 5 },
  ],
  routes: [
    {
      path: '/workbench/inspection-services',
      name: 'workbench-inspection-services',
      component: () => import('./InspectionServiceListPage.vue'),
      props: { merchant: true },
      meta: { title: '巡检服务', roles: ROLES },
    },
    {
      path: '/workbench/inspection-services/new',
      name: 'workbench-inspection-service-new',
      component: () => import('./InspectionServiceEditPage.vue'),
      props: { merchant: true },
      meta: { title: '新建巡检服务', roles: ROLES },
    },
    {
      path: '/workbench/inspection-services/:serviceId',
      name: 'workbench-inspection-service',
      component: () => import('./InspectionServiceEditPage.vue'),
      props: { merchant: true },
      meta: { title: '巡检服务', roles: ROLES },
    },
  ],
}
