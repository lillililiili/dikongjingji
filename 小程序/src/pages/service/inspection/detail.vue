<script setup lang="ts">
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { resolveMpPageShare, resolveMpTimelineShare } from '@/shared/platform/share'
import type {
  PublishInspectionDemandIntent,
  ReserveServiceIntent,
} from '@/features/inspection/application/detail/inspection-detail-actions'
import { resolveReservationTargetUrl } from '@/features/inspection/application/detail/inspection-detail-actions'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import InspectionServiceDetailPage from '@/features/inspection/presentation/detail/pages/InspectionServiceDetailPage.vue'
import { DEMAND_PREVIEW_ENABLED } from '@/features/demand/application/demand-preview'
import { buildDemandPublishUrl } from '@/features/demand/navigation/demand-routes'
import { createPlatformFeatureGateway } from '@/features/platform/application/platform-feature-gateway'
import { PROSERVICE_PREVIEW_ENABLED } from '@/features/proservice/application/proservice-preview'
import { buildProviderPageUrl } from '@/features/proservice/navigation/proservice-routes'

// 发布需求 (M15) is open in preview builds only; public builds keep 立即预约 on every service.
const featureGateway = createPlatformFeatureGateway({
  PUBLISH_DEMAND: DEMAND_PREVIEW_ENABLED ? 'ENABLED' : 'HIDDEN',
})
const demandPublishEnabled =
  featureGateway.resolve({ type: 'PUBLISH_DEMAND', channel: 'INSPECTION' }).action === 'EXECUTE'

// A guest signs in first (F15); the login page then opens the booking form with this service.
function handleReserve(intent: ReserveServiceIntent): void {
  uni.navigateTo({
    url: resolveReservationTargetUrl(intent, Boolean(getBookingAuthContext().getAccessToken())),
  })
}

function handlePublishDemand(intent: PublishInspectionDemandIntent): void {
  if (!demandPublishEnabled) return
  uni.navigateTo({
    url: buildDemandPublishUrl({
      type: 'INSPECTION',
      sourceServiceId: intent.serviceId,
      cityCode: intent.cityCode,
    }),
  })
}

// 查看服务商: the provider page (F2) is open in preview builds only; public builds show no link.
function openProvider(providerId: string, cityCode: string): void {
  uni.navigateTo({ url: buildProviderPageUrl(providerId, cityCode) })
}

let shareServiceId = ''
let shareCityCode = ''
onLoad((query) => {
  shareServiceId = typeof query?.serviceId === 'string' ? query.serviceId : ''
  shareCityCode = typeof query?.cityCode === 'string' ? query.cityCode : ''
})

// #ifdef MP-WEIXIN
onShareAppMessage(() => {
  const qs = [
    shareServiceId ? `serviceId=${encodeURIComponent(shareServiceId)}` : '',
    shareCityCode ? `cityCode=${encodeURIComponent(shareCityCode)}` : '',
  ].filter(Boolean).join('&')
  return resolveMpPageShare('/pages/service/inspection/detail', {
    title: '汇智地空 · 专业巡检服务',
    path: qs ? `/pages/service/inspection/detail?${qs}` : '/pages/service/inspection/detail',
  })
})
onShareTimeline(() => {
  const qs = [
    shareServiceId ? `serviceId=${encodeURIComponent(shareServiceId)}` : '',
    shareCityCode ? `cityCode=${encodeURIComponent(shareCityCode)}` : '',
  ].filter(Boolean).join('&')
  return resolveMpTimelineShare('/pages/service/inspection/detail', {
    title: '汇智地空 · 专业巡检服务',
    query: qs || undefined,
  })
})
// #endif
</script>

<template>
  <InspectionServiceDetailPage
    :provider-page-enabled="PROSERVICE_PREVIEW_ENABLED"
    :demand-publish-enabled="demandPublishEnabled"
    @reserve="handleReserve"
    @publish-demand="handlePublishDemand"
    @open-provider="openProvider"
  />
</template>
