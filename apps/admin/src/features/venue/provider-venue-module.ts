import { Checked, School } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PROVIDER_OPERATOR'] as const

/** 机构工作台·体验场馆与到馆预约核销（契约 openapi-provider-supply.yaml 1.0.0）：只管本机构场馆及预约单。 */
export const providerVenueModule: AdminModule = {
  key: 'provider-venue',
  menu: [
    { path: '/workbench/venues', title: '体验场馆', icon: School, group: 'WB_ENGAGE', roles: ROLES, order: 12 },
    { path: '/workbench/venue-bookings', title: '场馆预约', icon: Checked, group: 'WB_ENGAGE', roles: ROLES, order: 14 },
  ],
  routes: [
    {
      path: '/workbench/venues',
      name: 'workbench-venues',
      component: () => import('./VenueListPage.vue'),
      props: { merchant: true },
      meta: { title: '体验场馆', roles: ROLES },
    },
    {
      path: '/workbench/venues/new',
      name: 'workbench-venue-new',
      component: () => import('./VenueEditPage.vue'),
      props: { merchant: true },
      meta: { title: '新建场馆', roles: ROLES },
    },
    {
      path: '/workbench/venues/:venueId',
      name: 'workbench-venue-detail',
      component: () => import('./VenueEditPage.vue'),
      props: { merchant: true },
      meta: { title: '场馆详情', roles: ROLES },
    },
    {
      path: '/workbench/venue-bookings',
      name: 'workbench-venue-bookings',
      component: () => import('./VenueBookingsPage.vue'),
      meta: { title: '场馆预约', roles: ROLES },
    },
  ],
}
