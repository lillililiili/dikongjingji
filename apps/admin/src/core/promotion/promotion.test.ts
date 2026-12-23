import { describe, expect, it, vi } from 'vitest'
import { promotionPath, promotionPayload, paintQr } from '../../../../../packages/promotion-qr'
import { productCities, promotionImage } from './promotion'
import qrcode from 'qrcode-generator'

const id = 'c2000000-0000-4000-8000-000000000101'

describe('推广码', () => {
  it('不同对象使用公开页面，忽略任何额外参数', () => {
    const city = '370100'
    for (const [kind, prefix] of [
      ['PRODUCT', 'mall/product?productId'], ['MERCHANT', 'mall/merchant?merchantId'],
      ['ACTIVITY', 'activity/detail?activityId'], ['VENUE', 'venue/detail?venueId'],
    ] as const) {
      const path = promotionPath(kind, id, city)
      expect(path).toBe('/pages/' + prefix + '=' + id + '&cityCode=370100')
      expect(promotionPayload(path, '')).toBe(path)
      expect(promotionPayload(path, 'https://customer.test/app/')).toBe('https://customer.test/app/#' + path)
    }
    expect(() => promotionPath('PRODUCT', id + '&token=abc', city)).toThrow()
    expect(() => promotionPath('MERCHANT', id, '')).toThrow()
    expect(() => promotionPayload('/pages/trade/cashier', '')).toThrow()
    expect(() => promotionPayload(promotionPath('PRODUCT', id, city), 'https://user:pass@host')).toThrow()
  })

  it('过滤停用规格和供给并去重，全国供给允许选城市', () => {
    const sku = { skuId: 's', status: 'ACTIVE' }
    const offer = { ...sku, cityCode: '370100', cityName: '济南' }
    const data = { skus: [sku], offers: [offer, offer, { ...offer, status: 'DISABLED', cityCode: null }, { ...offer, skuId: 'missing', cityCode: null }] }
    expect(productCities(data)).toEqual({ nationwide: false, cities: [{ code: '370100', name: '济南' }] })
    expect(productCities({ ...data, offers: [{ ...offer, cityCode: null }] }).nationwide).toBe(true)
    expect(productCities({ ...data, skus: [] }).cities).toEqual([])
  })

  it('浏览器画布丢失时不让用户下载空白码', () => {
    const canvas = {
      getContext: () => ({ fillRect: vi.fn(), getImageData: () => ({ data: [0, 0, 0, 0] }) }),
      toDataURL: () => 'data:image/png;base64,blank',
    }
    const create = vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement)
    try {
      expect(() => promotionImage(promotionPath('PRODUCT', id, '370100'))).toThrow('无法导出图片')
    } finally {
      create.mockRestore()
    }
  })

  it('以整像素绘制并在四边留下至少四个模块白边', () => {
    const code = qrcode(0, 'M')
    let count = 0
    paintQr(code, promotionPath('PRODUCT', id, '370100'), 1000, (x, y, w, h) => {
      expect(Math.min(x, y, 1000 - x - w, 1000 - y - h)).toBeGreaterThanOrEqual(4 * h)
      expect([x, y, w, h].every(Number.isInteger)).toBe(true)
      count++
    })
    expect(count).toBeGreaterThan(100)
    expect(() => promotionImage('')).toThrow()
  })
})
