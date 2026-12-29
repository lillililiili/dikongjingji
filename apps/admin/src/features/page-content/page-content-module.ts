import { Document, Picture, PictureFilled } from '@element-plus/icons-vue'
import type { AdminModule } from '@/core/navigation/module'

const roles=['PLATFORM_OPERATOR'] as const
export const pageContentModule: AdminModule = {
  key:'home-carousel',
  menu:[
    {path:'/content/features',title:'推荐页管理',icon:PictureFilled,group:'OPS_HOME',roles,order:5},
    {path:'/home-carousel',title: '轮播排期',icon:Picture,group: 'OPS_HOME',roles,order: 10},
    {path:'/content/agreements',title: '平台协议',icon:Document,group: 'OPS_SYSTEM',roles,order: 40},
  ],
  routes:[
    {path:'/content/features',name:'home-features',component:()=>import('./HomeFeatures.vue'),meta:{title:'推荐页管理',roles}},
    {path:'/home-carousel',name:'home-carousel',component:()=>import('./HomeCarouselPage.vue'),meta:{title:'轮播排期',roles}},
    {path:'/home-carousel/new',name:'home-carousel-new',component:()=>import('./CarouselEditor.vue'),meta:{title:'新增轮播',roles}},
    {path:'/home-carousel/:city/:id',name:'home-carousel-edit',component:()=>import('./CarouselEditor.vue'),meta:{title:'编辑轮播',roles}},
    {path:'/content/agreements',name:'platform-agreements',component:()=>import('./AgreementsPage.vue'),meta:{title:'平台协议',roles}},
  ],
}
