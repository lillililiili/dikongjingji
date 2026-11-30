import { Goods } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PLATFORM_OPERATOR'] as const

/** 商品与供给（契约 openapi-ops-catalog.yaml）：只给平台运营。 */
export const catalogModule: AdminModule = {
  key: 'catalog',
  menu: [
    { path: '/catalog/products', title: '商品管理', icon: Goods, group: 'OPS_MALL', roles: ROLES, order: 10 },
  ],
  routes: [
    {
      path: '/catalog/products',
      name: 'catalog-products',
      component: () => import('./ProductListPage.vue'),
      meta: { title: '商品管理', roles: ROLES },
    },
    {
      path: '/catalog/products/:productId',
      name: 'catalog-product-detail',
      component: () => import('./ProductDetailPage.vue'),
      meta: { title: '商品详情', roles: ROLES },
    },
  ],
}
