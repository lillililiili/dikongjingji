import { defineStore } from 'pinia'

import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { socialApi } from '@/features/content/data/social-api'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { CART_PREVIEW_ENABLED } from '@/features/mall/application/cart-preview'
import { cartApi } from '@/features/mall/data/cart-api-client'
import { currentInboxScope } from '@/features/message/application/inbox-scope-client'
import { messageApi } from '@/features/message/data/message-api-client'
import { useCurrentCityStore } from '@/shared/city/state/current-city'

// The numbers on the bottom tabs. Only real counts are shown: a tab without one has no badge.
export const useRootTabBadgeStore = defineStore('root-tab-badges', {
  state: () => ({
    noticeUnread: 0,
    interactionUnread: 0,
    // Kinds of goods in the cart that can be bought in the current city (prototype board Cart).
    cartCount: 0,
  }),
  getters: {
    messageUnread: state => state.noticeUnread + state.interactionUnread,
  },
  actions: {
    setMessageUnread(count: number): void {
      this.setNoticeUnread(count)
      this.setInteractionUnread(0)
    },
    setNoticeUnread(count: number): void {
      refreshRevision++
      this.noticeUnread = Math.max(0, count)
    },
    setInteractionUnread(count: number): void {
      socialRevision++
      this.interactionUnread = Math.max(0, count)
    },
    setCartCount(count: number): void {
      this.cartCount = Math.max(0, count)
    },
  },
})

let refreshRevision = 0
let socialRevision = 0

/**
 * Asks the server how many notifications the signed-in account has not read. A guest, a rejected
 * login or a failed request shows no badge rather than an old number.
 */
export async function refreshMessageUnread(): Promise<void> {
  const store = useRootTabBadgeStore()
  const requested = ++refreshRevision
  const token = getBookingAuthContext().getAccessToken()
  if (!token) {
    store.setMessageUnread(0)
    return
  }
  const socialRequest = ++socialRevision
  const [messages, interactions] = await Promise.allSettled([
    messageApi.loadUnreadCount(token, currentInboxScope()),
    CONTENT_PREVIEW_ENABLED ? socialApi.notifications(token, 1, 1) : null,
  ])
  if (token !== getBookingAuthContext().getAccessToken()) return
  if (requested === refreshRevision) store.setNoticeUnread(messages.status === 'fulfilled' ? messages.value : 0)
  if (socialRequest === socialRevision) {
    store.setInteractionUnread(interactions.status === 'fulfilled' ? interactions.value?.unread ?? 0 : 0)
  }
}

let cartRevision = 0

/** The cart tab's number. Preview builds only: the public build has no cart yet. */
export async function refreshCartCount(): Promise<void> {
  const store = useRootTabBadgeStore()
  if (!CART_PREVIEW_ENABLED) return
  const requested = ++cartRevision
  const token = getBookingAuthContext().getAccessToken()
  const cityCode = useCurrentCityStore().currentCity?.code
  if (!token || !cityCode) {
    store.setCartCount(0)
    return
  }
  try {
    const count = await cartApi.count(token, cityCode)
    if (requested === cartRevision) store.setCartCount(count)
  } catch {
    if (requested === cartRevision) store.setCartCount(0)
  }
}
