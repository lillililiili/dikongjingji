import { describe, expect, it, vi } from 'vitest'
import { promotionPreviewPath, readPromotionPreview } from '../../../../../../packages/home-carousel/destination'
import { loadHomeCarousel } from '../data/home-carousel-api'

const id = 'c2000000-0000-4000-8000-000000000101'
const city = '370500'
const card = {
  id: 'first', layout: 'CARD', title: '编程机器人探索套装', description: '', tag: '',
  actionLabel: '查看商品', imageUrl: 'https://media.example.test/product.webp', imageAlt: '查看编程机器人',
  tone: 'MINT', focusX: 82, focusY: 24, targetType: 'PRODUCT', targetId: id,
}

describe('published home promotions', () => {
  it('keeps the pinned hero and falls back to server order when it is withdrawn', async () => {
    const other = { ...card, id: 'other' }
    const request = vi.fn()
      .mockResolvedValueOnce({ items: [{ ...card, pinned: true }, other] })
      .mockResolvedValueOnce({ items: [other] })
      .mockResolvedValueOnce({ items: [] })
    const first = await loadHomeCarousel(city, true, request)
    expect(first.slides.map(item => item.id)).toEqual(['first', 'other'])
    expect(first.slides[0].pinned).toBe(true)
    expect((await loadHomeCarousel(city, true, request)).slides.map(item => item.id)).toEqual(['other'])
    expect((await loadHomeCarousel('370100', true, request)).slides).toEqual([])
  })
  it('requests the enriched city feed and routes a product in the selected city', async () => {
    const request = vi.fn().mockResolvedValue({ items: [card] })
    const { slides: [slide] } = await loadHomeCarousel(city, true, request)
    expect(request).toHaveBeenCalledWith({ method: 'GET', url: '/api/v1/home/carousel?cityCode=370500&format=2' })
    expect(slide).toMatchObject({
      layout: 'CARD', imageUrl: card.imageUrl, focusX: 82, focusY: 24, nationwide: true,
      target: { type: 'PAGE', url: '/pages/mall/product?productId=' + id + '&cityCode=370500' },
    })
  })

  it.each([
    ['ACTIVITY', '/pages/activity/detail?activityId='],
    ['VENUE', '/pages/venue/detail?venueId='],
    ['INSPECTION', '/pages/service/inspection/detail?serviceId='],
    ['PRO_SERVICE', '/pages/proservice/detail?serviceId='],
  ])('opens a %s poster in its real detail page', async (targetType, prefix) => {
    const request = vi.fn().mockResolvedValue({ items: [{ ...card, layout: 'POSTER', targetType }] })
    const { slides: [slide] } = await loadHomeCarousel('370100', true, request)
    expect(slide).toMatchObject({
      layout: 'POSTER', imageAlt: card.imageAlt, nationwide: false,
      target: { type: 'PAGE', url: prefix + id + '&cityCode=370100' },
    })
  })

  it('respects disabled release features and ignores an invalid destination without losing its neighbors', async () => {
    const request = vi.fn().mockResolvedValue({ items: [
      card,
      { ...card, targetType: 'CATEGORY', targetId: 'ROBOT' },
      { ...card, targetType: 'INSPECTION' },
      { ...card, targetType: 'CHANNEL', targetId: '/other' },
      { ...card, targetType: 'PRODUCT', targetId: 'unrecognized' },
    ] })
    const { slides: preview } = await loadHomeCarousel(city, true, request)
    expect(preview).toHaveLength(3)
    expect(preview[1].target).toEqual({ type: 'CHANNEL', channel: 'MALL', mallCategory: 'ROBOT' })
    const { slides: released } = await loadHomeCarousel(city, false, request)
    expect(released).toHaveLength(1)
    expect(released[0].target).toMatchObject({ url: '/pages/service/inspection/detail?serviceId=' + id + '&cityCode=370500' })
  })

  it('schedules the next city publication even when the current list is empty and the phone clock differs', async () => {
    const request = vi.fn().mockResolvedValue({
      items: [], serverTime: '2040-01-01T23:59:58Z', nextChangeAt: '2040-01-02T00:00:00Z',
    })
    expect(await loadHomeCarousel(city, true, request)).toEqual({ slides: [], refreshAfterMs: 2_000 })
    request.mockResolvedValue({ items: [], nextChangeAt: null })
    expect((await loadHomeCarousel(city, true, request)).refreshAfterMs).toBeNull()
  })

  it('honors mobile deep-link guidance only for a recognized destination and city', () => {
    expect(promotionPreviewPath('CATEGORY', 'ROBOT', city)).toBe('/pages/home/index?promotionType=CATEGORY&promotionTarget=ROBOT&cityCode=370500')
    expect(readPromotionPreview({ promotionType: 'VENUE', promotionTarget: id, cityCode: city }))
      .toEqual({ target: { type: 'VENUE', id }, cityCode: city })
    expect(readPromotionPreview({ promotionType: 'CHANNEL', promotionTarget: 'RECOMMEND', cityCode: city })).toBeNull()
    expect(promotionPreviewPath('PRODUCT', id, 'invalid')).toBeNull()
    expect(promotionPreviewPath('CATEGORY', 'ALL', city)).toBeNull()
  })
})
