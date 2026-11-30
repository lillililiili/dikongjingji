import { VideoCamera } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PLATFORM_OPERATOR'] as const

/** 直播间（契约 openapi-ops-live.yaml）：只给平台运营。 */
export const liveModule: AdminModule = {
  key: 'live',
  menu: [
    { path: '/live', title: '直播管理', icon: VideoCamera, group: 'OPS_CONTENT', roles: ROLES, order: 30 },
  ],
  routes: [
    {
      path: '/live',
      name: 'live-rooms',
      component: () => import('./LiveRoomsPage.vue'),
      meta: { title: '直播管理', roles: ROLES },
    },
  ],
}
