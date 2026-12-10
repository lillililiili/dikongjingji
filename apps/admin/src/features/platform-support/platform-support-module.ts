import { Service, User } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PLATFORM_SUPPORT', 'PLATFORM_OPERATOR'] as const

/**
 * 平台客服会话（契约 openapi-support.yaml 的 /api/v1/platform/support/conversations）：客户在 App 里找“平台客服”
 * 发来的消息，平台客服和平台运营在这里看、回复、标已读。商家、服务商的会话在机构工作台的“客服会话”，不在这里。
 */
export const platformSupportModule: AdminModule = {
  key: 'platform-support',
  menu: [
    {
      path: '/platform/support-accounts',
      title: '客服账号',
      icon: User,
      group: 'OPS_SYSTEM',
      roles: ['PLATFORM_OPERATOR'],
      order: 50,
    },
    {
      path: '/support/conversations',
      title: '在线客服',
      icon: Service,
      group: 'OPS_ORDER_USER',
      roles: ROLES,
      order: 30,
    },
  ],
  routes: [
    {
      path: '/platform/support-accounts',
      name: 'platform-support-accounts',
      component: () => import('./SupportAccountsPage.vue'),
      meta: { title: '客服账号', roles: ['PLATFORM_OPERATOR'] },
    },
    {
      path: '/support/conversations',
      name: 'support-conversations',
      component: () => import('./PlatformConversationListPage.vue'),
      meta: { title: '在线客服', roles: ROLES },
    },
    {
      path: '/support/conversations/:conversationId',
      name: 'support-conversation',
      redirect: to => ({
        name: 'support-conversations',
        query: { ...to.query, conversationId: String(to.params.conversationId) },
        hash: to.hash,
      }),
      meta: { title: '回复客户', roles: ROLES },
    },
  ],
}
