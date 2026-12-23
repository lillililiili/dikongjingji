import { Postcard, Trophy } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['ACTIVITY_ORGANIZER'] as const

/** 机构工作台·赛事研学活动管理与报名核销（契约 openapi-provider-supply.yaml 1.0.0）。 */
export const providerActivityModule: AdminModule = {
  key: 'provider-activity',
  menu: [
    { path: '/workbench/activities', title: '赛事研学', icon: Trophy, group: 'WB_ENGAGE', roles: ROLES, order: 16 },
    { path: '/workbench/activity-enrollments', title: '活动报名', icon: Postcard, group: 'WB_ENGAGE', roles: ROLES, order: 18 },
  ],
  routes: [
    {
      path: '/workbench/activities',
      name: 'workbench-activities',
      component: () => import('./ActivityListPage.vue'),
      props: { merchant: true },
      meta: { title: '赛事研学', roles: ROLES },
    },
    {
      path: '/workbench/activities/new',
      name: 'workbench-activity-new',
      component: () => import('./ActivityEditPage.vue'),
      props: { merchant: true },
      meta: { title: '新建活动', roles: ROLES },
    },
    {
      path: '/workbench/activities/:activityId',
      name: 'workbench-activity-detail',
      component: () => import('./ActivityEditPage.vue'),
      props: { merchant: true },
      meta: { title: '活动详情', roles: ROLES },
    },
    {
      path: '/workbench/activity-enrollments',
      name: 'workbench-activity-enrollments',
      component: () => import('./ActivityEnrollmentsPage.vue'),
      meta: { title: '活动报名', roles: ROLES },
    },
  ],
}
