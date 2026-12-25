import { Timer } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PROVIDER_ADMIN'] as const

/** 商家 / 服务商工作台「团队在线时长」（契约 openapi-provider-online-duration.yaml 1.0.0）：仅本机构管理员可见。 */
export const providerOnlineDurationModule: AdminModule = {
  key: 'provider-online-duration',
  menu: [
    {
      path: '/workbench/online-duration',
      title: '团队在线时长',
      icon: Timer,
      group: 'WB_PROFILE',
      roles: ROLES,
      order: 60,
    },
  ],
  routes: [
    {
      path: '/workbench/online-duration',
      name: 'workbench-online-duration',
      component: () => import('./WorkbenchOnlineDurationPage.vue'),
      meta: { title: '团队在线时长', roles: ROLES },
    },
  ],
}
