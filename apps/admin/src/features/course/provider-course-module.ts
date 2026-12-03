import { Notebook } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PROVIDER_OPERATOR'] as const

/** 机构工作台·课程管理（契约 openapi-provider-supply.yaml 1.0.0）：管理本机构线上录播课、章节视频与线下课。 */
export const providerCourseModule: AdminModule = {
  key: 'provider-course',
  menu: [
    { path: '/workbench/courses', title: '课程管理', icon: Notebook, group: 'WB_MALL', roles: ROLES, order: 15 },
  ],
  routes: [
    {
      path: '/workbench/courses',
      name: 'workbench-courses',
      component: () => import('./CourseListPage.vue'),
      props: { merchant: true },
      meta: { title: '课程管理', roles: ROLES },
    },
    {
      path: '/workbench/courses/:courseId',
      name: 'workbench-course-detail',
      component: () => import('./CourseEditPage.vue'),
      props: { merchant: true },
      meta: { title: '课程详情', roles: ROLES },
    },
  ],
}
