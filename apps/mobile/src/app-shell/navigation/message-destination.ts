import {
  buildActivityOrderUrl,
  buildActivityTicketUrl,
  buildActivityWaitlistUrl,
} from '../../features/activity/navigation/activity-routes'
import { buildDemandQuotesUrl } from '../../features/demand/navigation/demand-routes'
import { buildVenueBookingUrl } from '../../features/experience/navigation/experience-routes'
import {
  buildInspectionDeliveryUrl,
  buildInspectionFulfillmentUrl,
  buildInspectionPlanConfirmationUrl,
} from '../../features/inspection/navigation/inspection-routes'
import type { MessageTarget } from '../../features/message/domain/message'
import { PARTNERS_PREVIEW_ENABLED } from '../../features/partners/application/partners-preview'
import { buildNoticeDetailUrl } from '../../features/message/navigation/message-routes'
import { buildSupportChatUrl } from '../../features/support/navigation/support-routes'
import { buildRentalOrderUrl } from '../../features/rental/navigation/rental-routes'
import { buildGoodsOrderUrl } from '../../features/trade/navigation/trade-routes'

// A notification only carries stable ids; the shell turns its target into a route, so the message
// feature never imports another business module, and the page it opens reads the facts itself.
// null: the notification names no page this version knows (a later contract's target) and opens nothing.
export function messageTargetUrl(target: MessageTarget | null): string | null {
  if (!target) return null
  const { type, id, subId } = target
  switch (type) {
    // Someone replied in a conversation: the chat reads its messages and marks them read.
    case 'CONVERSATION': return buildSupportChatUrl(id)
    // A quote came in, or the demand closed without any: its quotes page says which.
    case 'DEMAND': return buildDemandQuotesUrl(id)
    case 'INSPECTION_PLAN': return buildInspectionPlanConfirmationUrl(id)
    case 'INSPECTION_DELIVERY': return subId ? buildInspectionDeliveryUrl(id, subId) : buildInspectionFulfillmentUrl(id)
    case 'INSPECTION_FULFILLMENT': return buildInspectionFulfillmentUrl(id)
    // R6-5 交易物流: shipped, ready for pickup, refunded — the goods order shows which.
    case 'RENTAL_ORDER': return buildRentalOrderUrl(id)
    case 'TRADE_ORDER': return buildGoodsOrderUrl(id)
    // R6-5 活动提醒: a sign-up's tickets, a paid sign-up's order (refunds), a venue booking.
    case 'ACTIVITY_ENROLLMENT': return buildActivityTicketUrl(id)
    case 'ACTIVITY_ORDER': return buildActivityOrderUrl(id)
    case 'VENUE_BOOKING': return buildVenueBookingUrl(id)
    // M20 直播提醒: live was removed on 2026-12-15; an old reminder stays in the list but opens nothing.
    case 'LIVE_ROOM': return null
    // S5-9 系统通知: the announcement's detail reads it itself.
    case 'SYSTEM_NOTICE': return buildNoticeDetailUrl(id)
    // S5-3 候补转正: the waitlist, with the offer's hold and payment.
    case 'CONTEST_ENTRY': return '/pages/activity/cup?view=record&id=' + encodeURIComponent(id)
    case 'PARTNER_REQUEST': return PARTNERS_PREVIEW_ENABLED ? '/pages/partners/index?tab=mine&focus=' + encodeURIComponent(id) : null
    case 'ACTIVITY_WAITLIST': return buildActivityWaitlistUrl(id)
  }
}
