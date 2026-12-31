import { DocumentChecked, VideoCamera } from '@element-plus/icons-vue'

import type { AdminModule } from '@/core/navigation/module'

const ROLES = ['PLATFORM_OPERATOR'] as const

/** 视频审核（契约 openapi-ops-video-review.yaml 1.0.0）：用户投稿的视频先审后发，只给平台运营。 */
export const videoReviewModule: AdminModule = {
  key: 'video-review',
  menu: [
    { path: '/news-reviews', title: '资讯投稿', icon: DocumentChecked, group: 'OPS_CONTENT', roles: ROLES, order: 25 },
    { path: '/video-reviews', title: '内容审核', icon: VideoCamera, group: 'OPS_CONTENT', roles: ROLES, order: 30 },
  ],
  routes: [
    {
      path: '/news-reviews',
      name: 'news-reviews',
      component: () => import('./VideoReviewPage.vue'),
      meta: { title: '资讯投稿', roles: ROLES },
    },
    {
      path: '/video-reviews',
      name: 'video-reviews',
      component: () => import('./VideoReviewPage.vue'),
      meta: { title: '内容审核', roles: ROLES },
    },
  ],
}
