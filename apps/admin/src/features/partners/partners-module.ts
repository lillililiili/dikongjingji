import { Connection, Grid } from '@element-plus/icons-vue'
import type { AdminModule } from '@/core/navigation/module'
import { partnersEnabled } from '@/core/release/external-services'

const roles = ['PLATFORM_OPERATOR'] as const
export const partnersModule: AdminModule = {
  key: 'partners',
  menu: partnersEnabled ? [
    { path:'/partners/requests', title:'合作申请', icon:Connection, group:'OPS_MERCHANT', roles, order:16 },
    { path:'/partners/resources', title:'合作资源', icon:Grid, group:'OPS_MERCHANT', roles, order:18 },
  ] : [],
  routes: partnersEnabled ? [
    { path:'/partners/requests', name:'partner-requests', component:()=>import('./PartnerRequests.vue'), meta:{title:'合作申请', roles} },
    { path:'/partners/resources', name:'partner-resources', component:()=>import('./PartnerResources.vue'), meta:{title:'合作资源', roles} },
  ] : [],
}
