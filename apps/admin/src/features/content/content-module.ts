import { ChatLineRound, ChatLineSquare, MagicStick, Reading } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'
import { circleEnabled } from '@/core/release/external-services'

const ROLES = ['PLATFORM_OPERATOR'] as const

/** 发现内容（契约 openapi-ops-content.yaml）：资讯、视频，只给平台运营。 */
export const contentModule: AdminModule = {
  key: 'content',
  menu: [
    { path: '/content/desk', title: 'AI 选稿', icon: MagicStick, group: 'OPS_CONTENT', roles: ROLES, order: 15 },
    { path: '/content', title: '资讯与视频', icon: Reading, group: 'OPS_CONTENT', roles: ROLES, order: 20 },
    ...(circleEnabled ? [{
      path: '/content/circle', title: '飞行圈管理', icon: ChatLineSquare, group: 'OPS_CONTENT' as const, roles: ROLES, order: 24,
    }] : []),
    { path: '/content/social', title: '评论与举报', icon: ChatLineRound, group: 'OPS_CONTENT', roles: ROLES, order: 40 },
  ],
  routes: [
    ...(circleEnabled ? [{
      path: '/content/circle',
      name: 'circle-admin',
      component: () => import('./FlightCircle.vue'),
      meta: { title: '飞行圈管理', roles: ROLES },
    }] : []),
    {
      path: '/content/social',
      name: 'content-moderation',
      component: () => import('./SocialModeration.vue'),
      meta: { title: '评论与举报', roles: ROLES },
    },
    {
      path: '/content/desk',
      name: 'content-desk',
      component: () => import('./SelectionDesk.vue'),
      meta: { title: 'AI 选稿', roles: ROLES },
    },
    {
      path: '/content',
      name: 'content',
      component: () => import('./ContentListPage.vue'),
      meta: { title: '资讯与视频', roles: ROLES },
    },
    {
      path: '/content/articles/new',
      name: 'content-article-new',
      component: () => import('./ArticleEditPage.vue'),
      meta: { title: '新建资讯', roles: ROLES },
    },
    {
      path: '/content/articles/:articleId',
      name: 'content-article',
      component: () => import('./ArticleEditPage.vue'),
      meta: { title: '资讯', roles: ROLES },
    },
    {
      path: '/content/videos/new',
      name: 'content-video-new',
      component: () => import('./VideoEditPage.vue'),
      meta: { title: '新建视频', roles: ROLES },
    },
    {
      path: '/content/videos/:videoId',
      name: 'content-video',
      component: () => import('./VideoEditPage.vue'),
      meta: { title: '视频', roles: ROLES },
    },
  ],
}
