import { User } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PROVIDER_ADMIN'] as const

/** 商家 / 服务商工作台「员工账号管理」（契约 openapi-provider-staff.yaml 1.0.0）：仅本机构管理员可见，普通员工隐藏。 */
export const workbenchStaffModule: AdminModule = {
  key: 'workbench-staff',
  menu: [
    {
      path: '/workbench/staff',
      title: '员工账号管理',
      icon: User,
      group: 'WB_PROFILE',
      roles: ROLES,
      order: 50,
    },
  ],
  routes: [
    {
      path: '/workbench/staff',
      name: 'workbench-staff',
      component: () => import('./WorkbenchStaffPage.vue'),
      meta: { title: '员工账号管理', roles: ROLES },
    },
  ],
}
