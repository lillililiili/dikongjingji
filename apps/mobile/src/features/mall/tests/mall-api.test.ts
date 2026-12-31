import { describe, expect, it, vi } from 'vitest'

import { createMallApi } from '../data/mall-api'

const PRODUCT_ID = 'c2000000-0000-4000-8000-000000000101'

function apiReturning(body: unknown) {
  const request = vi.fn().mockResolvedValue(body)
  return { api: createMallApi({ request }), request }
}

const CARD = {
  productId: PRODUCT_ID,
  category: 'ROBOT',
  name: '编程机器人探索套装',
  coverImage: { url: 'http://insecure.example/a.jpg', alt: '封面' },
  saleMode: 'BUY',
  experienceBadge: 'ONLINE_EXPERIENCE',
  price: { fromAmountMinor: 129900, unit: 'ITEM', multiplePrices: true },
  sellerCount: 3,
}

describe('mall api', () => {
  it('keeps combined filters on the server and returns summaries with their original units', async () => {
    const specs = [{ label: '飞行时间', value: '25', unit: '分钟', comparable: true }]
    const facets = { brands: ['甲乙'], scenes: ['旅行航拍'], fulfilledFrom: ['东营仓'],
      parameters: [{ label: '飞行时间', values: ['25分钟'] }] }
    const { api, request } = apiReturning({
      items: [{ ...CARD, brand: '甲乙', model: 'A-1', scenes: ['旅行航拍'], specs }], total: 1, hasMore: false, facets,
    })
    const result = await api.loadProducts({
      cityCode: '370500', shelf: 'CITY', category: 'DRONE', sort: 'PRICE_ASC', keyword: 'A-1', includeFacets: true,
      filters: { saleModes: ['BUY'], experienceBadges: [], merchantKinds: [], minPriceYuan: 0, maxPriceYuan: 3000,
        scene: '旅行航拍', brand: '甲乙', fulfilledFrom: '东营仓', parameter: '飞行时间', value: '25分钟' },
    }, 1, 10)
    const url = new URL(request.mock.calls[0]![0].url, 'https://example.invalid')
    const params: Record<string, string> = {}
    url.searchParams.forEach((value, key) => { params[key] = value })
    expect(params).toMatchObject({
      cityCode: '370500', scene: '旅行航拍', brand: '甲乙', keyword: 'A-1', fulfilledFrom: '东营仓',
      parameter: '飞行时间', value: '25分钟', sort: 'PRICE_ASC', minPriceMinor: '0', maxPriceMinor: '300000',
      page: '1', size: '10', saleModes: 'BUY', includeFacets: 'true',
    })
    expect(result.items[0]).toMatchObject({ model: 'A-1', specs })
    expect(result.facets).toMatchObject(facets)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('asks for the default order without a sort parameter', async () => {
    const { api, request } = apiReturning({ page: 1, size: 10, total: 1, hasMore: false, items: [CARD] })

    const page = await api.loadProducts({ cityCode: '370500', category: null, sort: 'DEFAULT' }, 1, 10)

    expect(request).toHaveBeenCalledWith({
      method: 'GET',
      url: '/api/v1/mall/products?cityCode=370500&page=1&size=10',
    })
    expect(page.total).toBe(1)
    expect(page.items[0]).toEqual({
      productId: PRODUCT_ID,
      category: 'ROBOT',
      name: '编程机器人探索套装',
      coverImage: null,
      saleMode: 'BUY',
      experienceBadge: 'ONLINE_EXPERIENCE',
      price: { fromAmountMinor: 129900, unit: 'ITEM', multiplePrices: true },
      sellerCount: 3,
    })
  })

  it('sends the category and a price sort when they are chosen', async () => {
    const { api, request } = apiReturning({ page: 2, size: 10, total: 0, hasMore: false, items: [] })

    await api.loadProducts({ cityCode: '370500', category: 'RENTAL', sort: 'PRICE_DESC' }, 2, 10)

    expect(request.mock.calls[0][0].url)
      .toBe('/api/v1/mall/products?cityCode=370500&category=RENTAL&sort=PRICE_DESC&page=2&size=10')
  })

  it.each(['CITY', 'LOCAL', 'NATIONWIDE'] as const)('asks the server for the %s shelf in the selected city', async (shelf) => {
    const { api, request } = apiReturning({ page: 1, size: 4, total: 0, hasMore: false, items: [] })
    await api.loadProducts({ cityCode: '370100', category: 'PARTS', sort: 'DEFAULT', shelf }, 1, 4)
    expect(request.mock.calls[0][0].url)
      .toBe(`/api/v1/mall/products?cityCode=370100&shelf=${shelf}&category=PARTS&page=1&size=4`)
  })

  it('loads a product by stable ids and flattens each offer merchant', async () => {
    const { api, request } = apiReturning({
      productId: PRODUCT_ID,
      category: 'ROBOT',
      name: '编程机器人探索套装',
      summary: '图形化编程入门',
      coverImage: null,
      saleMode: 'BUY',
      experienceBadge: null,
      offers: [{
        offerId: 'o1',
        skuId: 's1',
        skuName: '标准版',
        merchant: { organizationId: 'm1', name: '示例机器人商家', kind: 'FACTORY_DIRECT' },
        amountMinor: 129900,
        currency: 'CNY',
        unit: 'ITEM',
        deliveryNote: '东营现货',
        shippingNote: null,
        fulfilledFrom: '示例机器人商家 东营仓',
        onlinePayment: true,
      }],
      specs: [{ label: '适用年龄', value: '8 岁以上' }],
      packItems: [{ name: '机器人主机', quantity: 1 }],
    })

    const product = await api.loadProduct(PRODUCT_ID, '370500')

    expect(request).toHaveBeenCalledWith({
      method: 'GET',
      url: `/api/v1/mall/products/${PRODUCT_ID}?cityCode=370500`,
    })
    expect(product.offers[0]).toEqual({
      offerId: 'o1',
      skuId: 's1',
      skuName: '标准版',
      merchantId: 'm1',
      merchantName: '示例机器人商家',
      merchantKind: 'FACTORY_DIRECT',
      amountMinor: 129900,
      unit: 'ITEM',
      deliveryNote: '东营现货',
      shippingNote: null,
      fulfilledFrom: '示例机器人商家 东营仓',
      onlinePayment: true,
      stockQuantity: null,
      // An older server (before catalog 1.4.0) says nothing of them: the rows are left out.
      invoiceIssuer: null,
      aftersaleParty: null,
    })
    expect(product.noReasonReturn).toBe(false)
    expect(product.specs).toEqual([{ label: '适用年龄', value: '8 岁以上' }])
    expect(product.packItems).toEqual([{ name: '机器人主机', quantity: 1 }])
    // An older server (catalog 1.2.0) sends none of the 1.3.0 fields: the page keeps its old shape.
    expect(product.sellingPoints).toEqual([])
    expect(product.skus).toEqual([])
    expect(product.gallery).toEqual([])
    expect(product.introBlocks).toEqual([])
  })

  it('maps the 1.3.0 selling points, specs, pictures, intro and stock', async () => {
    const offer = {
      skuName: '标准套装',
      merchant: { organizationId: 'm1', name: '示例机器人商家', kind: 'FACTORY_DIRECT' },
      currency: 'CNY',
      unit: 'ITEM',
      deliveryNote: null,
      shippingNote: null,
      fulfilledFrom: null,
      onlinePayment: true,
    }
    const { api } = apiReturning({
      productId: PRODUCT_ID,
      category: 'ROBOT',
      name: '编程机器人探索套装',
      summary: null,
      coverImage: null,
      saleMode: 'BUY',
      experienceBadge: 'ONLINE_EXPERIENCE',
      offers: [
        {
          ...offer, offerId: 'o1', skuId: 's1', amountMinor: 129900, stockQuantity: 12,
          giftCourses: [
            { courseId: 'gift1', title: '编程入门', listed: true, priceAmountMinor: 1290, validityDays: 365 },
            { courseId: 'gift2', title: '旧版课程', listed: false, priceAmountMinor: null, validityDays: null },
          ],
        },
        { ...offer, offerId: 'o2', skuId: 's2', skuName: '教室套装', amountMinor: 738000, stockQuantity: 0 },
        { ...offer, offerId: 'o3', skuId: 's1', amountMinor: 135000, stockQuantity: -1 },
      ],
      specs: [],
      packItems: [],
      sellingPoints: [' 图形化编程 ', '避障练习', '  '],
      skus: [{ skuId: 's1', name: '标准套装' }, { skuId: 's2', name: '教室套装' }, { skuId: 's3', name: '扩展传感器包' }],
      gallery: [{ url: 'https://cdn.example/1.jpg', alt: '正面' }, { url: 'http://cdn.example/2.jpg', alt: '侧面' }],
      introBlocks: [
        { type: 'TEXT', text: '图形化编程入门', image: null },
        { type: 'TEXT', text: '   ', image: null },
        { type: 'IMAGE', text: null, image: { url: 'https://cdn.example/3.jpg', alt: '课堂' } },
        { type: 'IMAGE', text: '不安全', image: { url: 'http://cdn.example/4.jpg', alt: '' } },
      ],
    })

    const product = await api.loadProduct(PRODUCT_ID, '370500')

    expect(product.offers.map((item) => item.stockQuantity)).toEqual([12, 0, null])
    expect(product.offers[0]?.giftCourses).toMatchObject([{ courseId: 'gift1', priceAmountMinor: 1290 }])
    expect(product.offers[1]?.giftCourses).toBeUndefined()
    expect(product.sellingPoints).toEqual(['图形化编程', '避障练习'])
    expect(product.skus).toEqual([
      { skuId: 's1', name: '标准套装' },
      { skuId: 's2', name: '教室套装' },
      { skuId: 's3', name: '扩展传感器包' },
    ])
    expect(product.gallery).toEqual([{ url: 'https://cdn.example/1.jpg', alt: '正面' }])
    expect(product.introBlocks).toEqual([
      { type: 'TEXT', text: '图形化编程入门' },
      { type: 'IMAGE', text: null, image: { url: 'https://cdn.example/3.jpg', alt: '课堂' } },
    ])
  })

  it('sends the keyword, repeats multi-value filters and converts yuan to minor units', async () => {
    const request = vi.fn().mockResolvedValue({ page: 1, size: 10, total: 0, hasMore: false, items: [] })
    const api = createMallApi({ request })

    await api.loadProducts({
      cityCode: '370500',
      category: null,
      sort: 'DEFAULT',
      keyword: '  编程 100% ',
      filters: {
        saleModes: ['BUY', 'RENT'],
        experienceBadges: [],
        merchantKinds: ['LOCAL_STORE'],
        minPriceYuan: 100,
        maxPriceYuan: null,
      },
    }, 1, 10)

    expect(request.mock.calls[0][0].url).toBe(
      '/api/v1/mall/products?cityCode=370500&keyword=%E7%BC%96%E7%A8%8B%20100%25'
      + '&saleModes=BUY&saleModes=RENT&merchantKinds=LOCAL_STORE&minPriceMinor=10000&page=1&size=10',
    )
  })

  it('keeps a rental deposit per offer, including zero, separate from the daily rent', async () => {
    const { api } = apiReturning({
      productId: PRODUCT_ID, saleMode: 'RENT', category: 'RENTAL', coverImage: null, specs: [], packItems: [],
      offers: [50050, 0, null, undefined, -1, 2.5].map((rentalDepositMinor, index) => ({
        offerId: 'offer-' + index, skuId: 'sku-' + index, skuName: '规格' + index,
        merchant: { organizationId: 'm1', name: '租赁商家', kind: 'LOCAL_STORE' },
        rentalMode: index % 2 ? 'DIRECT' : 'INQUIRY', amountMinor: 18000, unit: 'DAY',
        rentalDepositMinor,
      })),
    })
    const { offers } = await api.loadProduct(PRODUCT_ID, '370100')
    expect(offers.map(offer => offer.rentalDepositMinor)).toEqual([50050, 0, null, null, null, null])
    expect(offers.every(offer => offer.amountMinor === 18000)).toBe(true)
  })

  it('maps the 1.4.0 trade terms: 开票方, 售后责任方 and 七天无理由', async () => {
    const { api } = apiReturning({
      productId: PRODUCT_ID,
      category: 'ROBOT',
      name: '编程机器人探索套装',
      summary: null,
      coverImage: null,
      saleMode: 'BUY',
      experienceBadge: null,
      offers: [{
        offerId: 'o1',
        skuId: 's1',
        skuName: '标准套装',
        merchant: { organizationId: 'm1', name: '示例机器人商家', kind: 'FACTORY_DIRECT' },
        amountMinor: 129900,
        currency: 'CNY',
        unit: 'ITEM',
        deliveryNote: null,
        shippingNote: null,
        fulfilledFrom: null,
        onlinePayment: true,
        stockQuantity: null,
        invoiceIssuer: '示例机器人商家',
        aftersaleParty: ' 示例机器人商家 · 厂家保修 ',
      }],
      specs: [],
      packItems: [],
      noReasonReturn: true,
    })

    const product = await api.loadProduct(PRODUCT_ID, '370500')

    expect(product.offers[0].invoiceIssuer).toBe('示例机器人商家')
    expect(product.offers[0].aftersaleParty).toBe('示例机器人商家 · 厂家保修')
    expect(product.noReasonReturn).toBe(true)
  })

  it('lists one merchant’s products with merchantId (1.4.0, the merchant page’s 在售 tab)', async () => {
    const { api, request } = apiReturning({ page: 1, size: 10, total: 0, hasMore: false, items: [] })

    await api.loadProducts({ cityCode: '370500', category: null, sort: 'DEFAULT', merchantId: 'c1000000-0000-4000-8000-000000000001' }, 1, 10)

    expect(request.mock.calls[0][0].url)
      .toBe('/api/v1/mall/products?cityCode=370500&merchantId=c1000000-0000-4000-8000-000000000001&page=1&size=10')
  })
})
