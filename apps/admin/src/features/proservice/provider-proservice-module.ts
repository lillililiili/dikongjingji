import { Camera } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['SERVICE_PROVIDER'] as const

/** 服务商工作台·专业服务目录（契约 openapi-provider-supply.yaml 1.0.0）：维护本机构的航拍、测绘、维护与技术支持服务。 */
export const providerProServiceModule: AdminModule = {
  key: 'provider-proservice',
  menu: [
    { path: '/workbench/pro-services', title: '航拍等服务', icon: Camera, group: 'WB_SERVICE', roles: ROLES, order: 15 },
  ],
  routes: [
    {
      path: '/workbench/pro-services',
      name: 'workbench-pro-services',
      component: () => import('./ProServiceListPage.vue'),
      props: { merchant: true },
      meta: { title: '航拍等服务', roles: ROLES },
    },
    {
      path: '/workbench/pro-services/new',
      name: 'workbench-pro-service-new',
      component: () => import('./ProServiceEditPage.vue'),
      props: { merchant: true },
      meta: { title: '新建专业服务', roles: ROLES },
    },
    {
      path: '/workbench/pro-services/:serviceId',
      name: 'workbench-pro-service',
      component: () => import('./ProServiceEditPage.vue'),
      props: { merchant: true },
      meta: { title: '航拍等服务', roles: ROLES },
    },
  ],
}
