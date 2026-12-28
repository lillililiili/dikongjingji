import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { shopSlides } from '@/features/recommend/application/shop-carousel'
import { mallEntries } from '@/features/recommend/application/home-entries'
import { buildMallCatalogUrl, parseMallCatalogTarget, buildBuyNowCheckoutUrl } from '../navigation/mall-routes'
import type { MallProductCard } from '../domain/mall'
import type { CartItem, DeliveryMode } from '../domain/cart'
import { useBuyDelivery, type MallBuyDelivery } from '../presentation/product/buy-delivery'
import { useCartDelivery, type DeliverySelection } from '../application/cart-delivery'

const product: MallProductCard = {
  productId: 'robot', category: 'ROBOT', name: '示例设备', coverImage: { url: '/robot.jpg', alt: '' },
  saleMode: 'BUY', experienceBadge: null, sellerCount: 1,
  price: { fromAmountMinor: 90000, unit: 'ITEM', multiplePrices: false },
}

describe('商城入口与真实商品轮播', () => {
  it('retains city and catalog actions and ignores unknown actions', () => {
    expect(mallEntries(true, true).map(item => item.code)).toEqual(['ROBOT', 'DRONE', 'PARTS', 'RENTAL', 'COURSE'])
    for (const action of ['PRICE_ASC', 'FILTER'] as const) {
      const url = buildMallCatalogUrl({ shelf: 'CITY', cityCode: '370500', action })
      const params = new URLSearchParams(url.split('?')[1])
      expect(parseMallCatalogTarget({ action: params.get('action'), cityCode: params.get('cityCode'), shelf: params.get('shelf') }))
        .toMatchObject({ cityCode: '370500', shelf: 'CITY', action })
    }
    expect(parseMallCatalogTarget({ action: 'bad' }).action).toBeUndefined()
  })
  it('excludes unverifiable offers, duplicates, missing images and caps the slide count', () => {
    expect(shopSlides([])).toEqual([])
    const items = Array.from({ length: 6 }, (_, i) => ({ ...product, productId: String(i) }))
    const slides = shopSlides([
      { ...product, sellerCount: 0 }, { ...product, coverImage: null },
      { ...product, price: { ...product.price, fromAmountMinor: null } },
      items[0], ...items,
    ])
    expect(slides.map(slide => slide.productId)).toEqual(['0', '1', '2', '3'])
  })
  it('distinguishes minimum prices, rental periods and inquiries', () => {
    const slides = shopSlides([product, { ...product, productId: 'rent', saleMode: 'RENT', price: { ...product.price, unit: 'DAY' } },
      { ...product, productId: 'ask', saleMode: 'INQUIRY' },
      { ...product, productId: 'range', price: { ...product.price, multiplePrices: true } }])
    expect(slides.map(slide => slide.action)).toEqual(['¥900', '¥900/天起', '查看询价', '¥900起'])
  })
})

function quote(mode: DeliveryMode): MallBuyDelivery {
  const shippingMinor = mode === 'PICKUP' ? 0 : 800
  return {
    mode, options: [{ mode: 'PICKUP', note: '门店' }, { mode: 'EXPRESS', note: null }],
    goodsMinor: 90000, shippingMinor, payableMinor: 90000 + shippingMinor,
  }
}

const row = (id: string, ...deliveryModes: DeliveryMode[]): CartItem => ({
  cartItemId: id, productId: id, offerId: id, coverImage: null, quantity: 1, productName: id, skuName: id,
  unitAmountMinor: 90000, shippingNote: null, invalidReason: null, deliveryModes,
  merchant: { organizationId: 'm', kind: 'LOCAL_STORE', name: '门店' },
})

describe('规格与配送预览', () => {
  afterEach(() => { vi.useRealTimers() })
  it('changes 908 to 900, carries pickup to confirmation, then allows express again', async () => {
    const scope = effectScope()
    const state = scope.run(() => useBuyDelivery(async (_, __, mode) => quote(mode ?? 'EXPRESS')))!
    state.refresh('sku', 1)
    await nextTick()
    expect(state.delivery.value?.payableMinor).toBe(90800)
    state.refresh('sku', 1, 'PICKUP')
    expect(state.pending.value).toBe(true)
    await nextTick()
    expect(state.delivery.value).toMatchObject({ shippingMinor: 0, payableMinor: 90000 })
    expect(buildBuyNowCheckoutUrl('sku', 1, '370500', state.chosenMode.value)).toContain('&delivery=PICKUP')
    state.refresh('sku', 1, 'EXPRESS')
    await nextTick()
    expect(state.delivery.value?.payableMinor).toBe(90800)
    scope.stop()
  })
  it('invalidates a late offer before the quantity debounce and cancels work on close', async () => {
    vi.useFakeTimers()
    const scope = effectScope()
    let finish!: (result: MallBuyDelivery) => void
    const load = vi.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve })).mockResolvedValue(quote('PICKUP'))
    const state = scope.run(() => useBuyDelivery(load))!
    state.refresh('old', 1)
    state.refresh('new', 2, 'PICKUP', true)
    finish(quote('EXPRESS'))
    await nextTick()
    expect(state.pending.value).toBe(true)
    expect(state.chosenMode.value).toBe('PICKUP')
    await vi.advanceTimersByTimeAsync(300)
    expect(load).toHaveBeenLastCalledWith('new', 2, 'PICKUP')
    expect(state.delivery.value?.payableMinor).toBe(90000)
    state.refresh('new', 3, 'PICKUP', true)
    scope.stop()
    await vi.runAllTimersAsync()
    expect(load).toHaveBeenCalledTimes(2)
  })
  it('recovers from a failed quote and accepts only the server-selected alternative', async () => {
    const scope = effectScope()
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(quote('EXPRESS'))
    const state = scope.run(() => useBuyDelivery(load))!
    state.refresh('sku', 1, 'PICKUP')
    await vi.waitFor(() => expect(state.failed.value).toBe(true))
    state.refresh('sku', 1)
    await vi.waitFor(() => expect(state.pending.value).toBe(false))
    expect(state.chosenMode.value).toBe('EXPRESS')
    expect(state.failed.value).toBe(false)
    scope.stop()
  })
  it('does not promise shared pickup when addresses differ or when a previous selection resolves late', async () => {
    vi.useFakeTimers()
    const scope = effectScope()
    const selection = ref<DeliverySelection>({
      token: 'test', cityCode: '370500', items: [row('a', 'PICKUP'), row('b', 'PICKUP')],
    })
    let finish!: (result: unknown) => void
    const preview = vi.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce({ deliveryOptions: [] }).mockResolvedValueOnce({ deliveryOptions: [{ mode: 'PICKUP' }] })
    const state = scope.run(() => useCartDelivery(() => ({ ...selection.value, items: [...selection.value.items] }), { preview }))!
    await vi.advanceTimersByTimeAsync(250)
    selection.value.items = [row('a', 'PICKUP'), row('c', 'PICKUP')]
    await nextTick()
    finish({ deliveryOptions: [{ mode: 'PICKUP' }] })
    await vi.advanceTimersByTimeAsync(250)
    expect(preview).toHaveBeenLastCalledWith('test', expect.objectContaining({ source: { kind: 'CART', cartItemIds: ['a', 'c'] } }))
    expect(state.tag.value).toBe('')
    expect(state.blocked.value).toBe(true)
    selection.value.items = [row('a', 'PICKUP'), row('d', 'PICKUP')]
    await vi.advanceTimersByTimeAsync(260)
    expect(state.tag.value).toBe('到店自提')
    expect(state.blocked.value).toBe(false)
    selection.value.items = [row('a', 'PICKUP'), row('d', 'EXPRESS')]
    await nextTick()
    expect(state.blocked.value).toBe(true)
    selection.value.items = [row('d', 'EXPRESS')]
    await nextTick()
    expect(state.blocked.value).toBe(false)
    expect(state.tag.value).toBe('')
    expect(preview).toHaveBeenCalledTimes(3)
    scope.stop()
  })
})
