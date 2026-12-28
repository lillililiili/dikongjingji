import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { refreshCartCount, useRootTabBadgeStore } from './root-tab-badges'

const count = vi.hoisted(() => vi.fn())
vi.mock('@/features/mall/application/cart-preview', () => ({ CART_PREVIEW_ENABLED: true }))
vi.mock('@/features/mall/data/cart-api-client', () => ({ cartApi: { count } }))
vi.mock('@/features/inspection/application/service-flow/booking-auth-context', () => ({
  getBookingAuthContext: () => ({ getAccessToken: () => 'test' }),
}))
vi.mock('@/shared/city/state/current-city', () => ({
  useCurrentCityStore: () => ({ currentCity: { code: '370500' } }),
}))
vi.mock('@/features/message/application/inbox-scope-client', () => ({ currentInboxScope: vi.fn() }))
vi.mock('@/features/message/data/message-api-client', () => ({ messageApi: {} }))

describe('购物车角标与列表同步', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    count.mockReset()
  })

  it.each([0, 3])('keeps the newer item count %i when an earlier request completes', async current => {
    const store = useRootTabBadgeStore()
    let finish!: (value: number) => void
    count.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const pending = refreshCartCount()
    store.setCartCount(current)
    finish(9)
    await pending
    expect(store.cartCount).toBe(current)
  })

  it('keeps a subsequent refresh usable after accepting a list response', async () => {
    const store = useRootTabBadgeStore()
    store.setCartCount(2)
    count.mockResolvedValueOnce(4)
    await refreshCartCount()
    expect(count).toHaveBeenCalledWith('test', '370500')
    expect(store.cartCount).toBe(4)
  })
})
