import {
  buildInspectionBookingUrl,
  buildInspectionLoginUrl,
} from '../../navigation/inspection-routes'

const MAX_SERVICE_ID_LENGTH = 96

export interface ReserveServiceIntent {
  type: 'RESERVE_SERVICE'
  serviceId: string
  cityCode?: string
}

export function resolveDetailServiceId(
  rawServiceId: string | undefined,
): string {
  return Array.from(rawServiceId?.trim() ?? '')
    .slice(0, MAX_SERVICE_ID_LENGTH)
    .join('')
}

export interface PublishInspectionDemandIntent {
  type: 'PUBLISH_DEMAND'
  serviceId: string
  cityCode?: string
}

export type DetailPrimaryIntent = ReserveServiceIntent | PublishInspectionDemandIntent

export type DetailPrimaryActionKind = DetailPrimaryIntent['type'] | 'CONSULT' | 'NONE'

export const DETAIL_PRIMARY_ACTION_LABELS: Record<DetailPrimaryActionKind, string> = {
  RESERVE_SERVICE: '立即预约',
  PUBLISH_DEMAND: '向这家询价',
  CONSULT: '咨询服务商',
  NONE: '',
}

export function resolveDetailPrimaryAction(
  primaryAction: string,
  demandPublishEnabled: boolean,
): DetailPrimaryActionKind {
  if (primaryAction === 'REQUEST_QUOTE') return demandPublishEnabled ? 'PUBLISH_DEMAND' : 'NONE'
  if (primaryAction === 'CONSULT') return 'CONSULT'
  return primaryAction === 'RESERVE' ? 'RESERVE_SERVICE' : 'NONE'
}

export function createDetailPrimaryIntent(
  kind: DetailPrimaryIntent['type'],
  serviceId: string,
  cityCode?: string,
): DetailPrimaryIntent {
  if (kind === 'RESERVE_SERVICE') return createReservationIntent(serviceId, cityCode)
  return {
    type: 'PUBLISH_DEMAND',
    serviceId: resolveDetailServiceId(serviceId),
    ...(cityCode?.trim() ? { cityCode: cityCode.trim() } : {}),
  }
}

export function createReservationIntent(
  serviceId: string,
  cityCode?: string,
): ReserveServiceIntent {
  return {
    type: 'RESERVE_SERVICE',
    serviceId: resolveDetailServiceId(serviceId),
    ...(cityCode?.trim() ? { cityCode: cityCode.trim() } : {}),
  }
}

// 立即预约 while signed out (F15): the public login first, which comes back to the booking form with
// the same service and city; signed in, straight to the form. The form itself still asks for a login
// when the token runs out midway and restores its draft (booking-draft-store).
export function resolveReservationTargetUrl(
  intent: ReserveServiceIntent,
  signedIn: boolean,
): string {
  const bookingUrl = buildInspectionBookingUrl(intent.serviceId, intent.cityCode)
  return signedIn ? bookingUrl : buildInspectionLoginUrl(bookingUrl)
}
