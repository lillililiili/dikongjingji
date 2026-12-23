import { ALL_BUSINESSES } from '@/core/auth/business'
import { ChatDotRound } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ALL_BUSINESSES

/** 本机构（商家、服务商）的客服会话回复（契约 openapi-support.yaml 的 /api/v1/provider/conversations）。 */
export const supportDeskModule: AdminModule = {
  key: 'support-desk',
  menu: [
    {
      path: '/workbench/conversations',
      title: '客户咨询',
      icon: ChatDotRound,
      group: 'WB_PROFILE',
      roles: ROLES,
      order: 10,
    },
  ],
  routes: [
    {
      path: '/workbench/conversations',
      name: 'workbench-conversations',
      component: () => import('./ConversationListPage.vue'),
      meta: { title: '客户咨询', roles: ROLES },
    },
    {
      path: '/workbench/conversations/:conversationId',
      name: 'workbench-conversation',
      redirect: to => ({
        path: '/workbench/conversations',
        query: { ...to.query, conversationId: String(to.params.conversationId) },
        hash: to.hash,
      }),
      meta: { title: '回复客户', roles: ROLES },
    },
  ],
}
