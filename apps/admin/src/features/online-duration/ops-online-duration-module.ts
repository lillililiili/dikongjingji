import { Timer } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PLATFORM_OPERATOR'] as const

/** 运营端「在线时长看板」（契约 openapi-ops-online-duration.yaml 1.0.0）：仅平台运营可见，平台客服不可见。 */
export const opsOnlineDurationModule: AdminModule = {
  key: 'ops-online-duration',
  menu: [
    {
      path: '/online-duration',
      title: '在线时长看板',
      icon: Timer,
      group: 'OPS_ORDER_USER',
      roles: ROLES,
      order: 22,
    },
  ],
  routes: [
    {
      path: '/online-duration',
      name: 'ops-online-duration',
      component: () => import('./OpsOnlineDurationPage.vue'),
      meta: { title: '在线时长看板', roles: ROLES },
    },
  ],
}
