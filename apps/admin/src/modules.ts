import type { AdminModule } from '@/core/navigation/module'
import { aftersaleWorkbenchModule } from '@/features/aftersale-workbench/aftersale-module'
import { activityModule } from '@/features/activity/activity-module'
import { providerActivityModule } from '@/features/activity/provider-activity-module'
import { activityResultsModule } from '@/features/activity-results/activity-results-module'
import { catalogModule } from '@/features/catalog/catalog-module'
import { cityModule } from '@/features/city/city-module'
import { pageContentModule } from '@/features/page-content/page-content-module'
import { contentModule } from '@/features/content/content-module'
import { videoReviewModule } from '@/features/video-review/video-review-module'
import { courseModule } from '@/features/course/course-module'
import { providerCourseModule } from '@/features/course/provider-course-module'
import { demandQuotesModule } from '@/features/demand-quotes/demand-quotes-module'
import { feedbackModule } from '@/features/feedback/feedback-module'
import { importModule } from '@/features/import/import-module'
import { inspectionCatalogModule } from '@/features/inspection-catalog/inspection-catalog-module'
import { providerInspectionCatalogModule } from '@/features/inspection-catalog/provider-inspection-catalog-module'
import { inspectionWorkbenchModule } from '@/features/inspection-workbench/inspection-workbench-module'
import { lookupModule } from '@/features/lookup/lookup-module'
import { mallInquiryModule } from '@/features/mall-inquiry/mall-inquiry-module'
import { merchantAccountModule } from '@/features/merchant-account/merchant-account-module'
import { merchantCatalogModule } from '@/features/merchant-catalog/merchant-catalog-module'
import { merchantOrdersModule } from '@/features/merchant-orders/merchant-orders-module'
import { merchantProfileReviewModule } from '@/features/merchant-profile-review/merchant-profile-review-module'
import { merchantProfileModule } from '@/features/merchant-profile/merchant-profile-module'
import { opsMerchantAccountModule } from '@/features/ops-merchant-account/merchant-account-module'
import { opsOnlineDurationModule } from '@/features/online-duration/ops-online-duration-module'
import { providerOnlineDurationModule } from '@/features/online-duration/provider-online-duration-module'
import { organizationModule } from '@/features/organization/organization-module'
import { partnersModule } from '@/features/partners/partners-module'
import { organizationSelfModule } from '@/features/organization-self/organization-self-module'
import { platformSupportModule } from '@/features/platform-support/platform-support-module'
import { reconciliationModule } from '@/features/reconciliation/reconciliation-module'
import { proServiceModule } from '@/features/proservice/proservice-module'
import { providerProServiceModule } from '@/features/proservice/provider-proservice-module'
import { providerProfileReviewModule } from '@/features/provider-profile-review/provider-profile-review-module'
import { providerProfileModule } from '@/features/provider-profile/provider-profile-module'
import { rentalWorkbenchModule } from '@/features/rental-workbench/rental-workbench-module'
import { serviceOrderWorkbenchModule } from '@/features/service-order-workbench/service-order-workbench-module'
import { supportDeskModule } from '@/features/support-desk/support-desk-module'
import { systemNoticeModule } from '@/features/system-notice/system-notice-module'
import { providerVenueModule } from '@/features/venue/provider-venue-module'
import { venueModule } from '@/features/venue/venue-module'
import { workbenchStaffModule } from '@/features/workbench-staff/workbench-staff-module'

/**
 * 运营端全部功能块。新增一块（比如活动与场馆、发现内容，或机构工作台的发货核销）：
 * 1. 在 src/features/<块>/ 下写 api、页面和 <块>-module.ts（菜单项 + 路由，roles 写清楚给哪些角色）；
 * 2. 在这里登记。布局、菜单、路由守卫都不用改。
 *
 * 机构工作台（S3-2，分组 WORKBENCH）：经营账号共用机构操作员岗位，菜单按已开通的经营身份过滤，数据都只按令牌里的
 * 机构过滤（没有卖货的服务商看到的商城订单是空的）。
 */
export const ADMIN_MODULES: readonly AdminModule[] = [
  pageContentModule,
  cityModule,
  organizationModule,
  partnersModule,
  catalogModule,
  merchantProfileReviewModule,
  opsMerchantAccountModule,
  reconciliationModule,
  importModule,
  lookupModule,
  opsOnlineDurationModule,
  platformSupportModule,
  feedbackModule,
  merchantOrdersModule,
  merchantCatalogModule,
  providerCourseModule,
  aftersaleWorkbenchModule,
  mallInquiryModule,
  rentalWorkbenchModule,
  demandQuotesModule,
  serviceOrderWorkbenchModule,
  providerInspectionCatalogModule,
  providerProServiceModule,
  inspectionWorkbenchModule,
  providerVenueModule,
  providerActivityModule,
  activityResultsModule,
  supportDeskModule,
  providerProfileModule,
  organizationSelfModule,
  merchantProfileModule,
  merchantAccountModule,
  workbenchStaffModule,
  providerOnlineDurationModule,
  contentModule,
  videoReviewModule,
  activityModule,
  courseModule,
  venueModule,
  inspectionCatalogModule,
  proServiceModule,
  providerProfileReviewModule,
  systemNoticeModule,
]
