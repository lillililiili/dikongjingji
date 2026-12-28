import { describe, expect, it, vi } from 'vitest'

import { pageSearchKeyword } from '@/shared/search/page-search-keyword'
import {
  isRootTabReturnUrl,
  normalizeInspectionReturnUrl,
} from '../../inspection/navigation/inspection-routes'
import {
  ADDRESS_BOOK_PATH,
  CART_TAB_PATH,
  buildAddressBookUrl,
  buildBuyNowCheckoutUrl,
  buildCartCheckoutUrl,
  buildMallCatalogUrl,
  buildMallInquiryQuotesUrl,
  buildMallInquiryUrl,
  buildMallProductUrl,
  buildQuoteCheckoutUrl,
  parseMallCatalogTarget,
  parseMallInquiryTarget,
} from '../navigation/mall-routes'
import pagesJson from '../../../pages.json?raw'
import { getAllPagePaths, getAllPages } from '@/shared/test-utils/pages-config'

describe('mall routes', () => {
  it('links to the original mall page with a keyword or a category and accepts legacy links', () => {
    expect(buildMallCatalogUrl()).toBe('/pages/mall/index')
    expect(buildMallCatalogUrl({ keyword: ' 机器人 & 配件 ', category: 'ROBOT' }))
      .toBe('/pages/mall/index?keyword=' + encodeURIComponent('机器人 & 配件') + '&category=ROBOT')
    expect(parseMallCatalogTarget({ keyword: '机器人 & 配件', category: 'ROBOT' }))
      .toEqual({ keyword: '机器人 & 配件', category: 'ROBOT' })
    expect(parseMallCatalogTarget({ keyword: 'X%20', category: 'invalid' })).toEqual({ keyword: 'X%20', category: null })
    expect(parseMallCatalogTarget(undefined)).toEqual({ keyword: '', category: null })
  })
  it('decodes WeChat scene and model keywords exactly once before catalog parsing', () => {
    const path = '/pages/mall/index'
    for (const word of ['教学', '陪伴', 'X%20 A&B', '100%']) {
      const url = buildMallCatalogUrl({ cityCode: '370500', shelf: 'CITY', keyword: word })
      const encoded = url.split('keyword=')[1]
      const keyword = pageSearchKeyword({ keyword: encoded }, path)
      expect(parseMallCatalogTarget({ keyword }).keyword).toBe(word)
    }
    expect(pageSearchKeyword({ keyword: '100%' }, path)).toBe('100%')
  })

  it('preserves percent escapes in H5 product model searches', () => {
    const path = '/pages/mall/index'
    vi.stubGlobal('window', { location: { hash: '#' + buildMallCatalogUrl({ keyword: 'X%20A&B' }) } })
    try {
      expect(pageSearchKeyword({ keyword: 'X A&B' }, path)).toBe('X%20A&B')
      expect(pageSearchKeyword({ keyword: '原文' }, '/pages/search/index')).toBe('原文')
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('keeps the local shelf and its city when a category or search term changes', () => {
    const route = buildMallCatalogUrl({ shelf: 'LOCAL', cityCode: '370100' })
    expect(route).toBe('/pages/mall/index?shelf=LOCAL&cityCode=370100')
    const target = parseMallCatalogTarget({ shelf: 'LOCAL', cityCode: '370100', keyword: '机器人', category: 'ROBOT' })
    expect(buildMallCatalogUrl(target)).toBe(route + '&keyword=' + encodeURIComponent('机器人') + '&category=ROBOT')
    expect(parseMallCatalogTarget({ cityCode: '370500' })).toEqual({ category: null, keyword: '' })
    expect(parseMallCatalogTarget({ shelf: 'LOCAL', cityCode: '../invalid' }))
      .toMatchObject({ shelf: 'LOCAL', cityCode: undefined })
  })
  it.each(['CITY', 'NATIONWIDE'] as const)('preserves the %s shelf and selected city when a promotion opens the catalog', shelf => {
    const target = parseMallCatalogTarget({ shelf, cityCode: '370100', category: 'ROBOT' })
    expect(target).toEqual({ shelf, cityCode: '370100', category: 'ROBOT', keyword: '' })
    expect(buildMallCatalogUrl({ ...target, category: 'PARTS' })).toBe(`/pages/mall/index?shelf=${shelf}&cityCode=370100&category=PARTS`)
  })
  it('reads a uni-app navigation correctly and canonicalizes its shareable H5 URL', () => {
    const path = '/pages/mall/index'
    const word = '测绘 %20 配件'
    const route = path + '?keyword=' + encodeURIComponent(encodeURIComponent(word))
    const state = { __type__: 'navigateTo', current: route }
    const replaceState = vi.fn()
    vi.stubGlobal('window', {
      location: new URL('https://example.test/#' + route),
      history: { state, replaceState },
    })
    try {
      expect(pageSearchKeyword({ keyword: word }, path)).toBe(word)
      expect(replaceState.mock.calls[0][2].hash).toBe('#' + buildMallCatalogUrl({ keyword: word }))
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('carries only stable ids', () => {
    expect(buildCartCheckoutUrl(['c1', 'c2'], '370500')).toBe('/subpkg/cart/checkout?items=c1,c2&cityCode=370500')
    expect(buildBuyNowCheckoutUrl('o 1', 2, '370500')).toBe('/subpkg/cart/checkout?offerId=o%201&quantity=2&cityCode=370500')
    expect(buildAddressBookUrl(true)).toBe('/subpkg/mine/addresses?select=1')
    expect(buildAddressBookUrl(false)).toBe(ADDRESS_BOOK_PATH)
  })

  // The login page only returns to URLs it knows.
  it('can be returned to after signing in', () => {
    expect(normalizeInspectionReturnUrl(buildMallProductUrl('p1', '370500'))).toBe('/pages/mall/product?productId=p1&cityCode=370500')
    expect(normalizeInspectionReturnUrl(buildBuyNowCheckoutUrl('o1', 2, '370500')))
      .toBe('/subpkg/cart/checkout?offerId=o1&quantity=2&cityCode=370500')
    expect(normalizeInspectionReturnUrl(buildBuyNowCheckoutUrl('o1', 2, '370500', 'PICKUP')))
      .toBe('/subpkg/cart/checkout?offerId=o1&quantity=2&cityCode=370500&delivery=PICKUP')
    expect(normalizeInspectionReturnUrl(buildBuyNowCheckoutUrl('o1', 2, '370500', 'PICKUP', 'p1')))
      .toBe('/subpkg/cart/checkout?offerId=o1&quantity=2&cityCode=370500&delivery=PICKUP&productId=p1')
    // The comma between cart lines comes back encoded; the confirm page decodes it.
    expect(normalizeInspectionReturnUrl(buildCartCheckoutUrl(['c1', 'c2'], '370500')))
      .toBe('/subpkg/cart/checkout?items=c1%2Cc2&cityCode=370500')
    expect(normalizeInspectionReturnUrl(buildAddressBookUrl(true))).toBe('/subpkg/mine/addresses?select=1')
    expect(normalizeInspectionReturnUrl(CART_TAB_PATH)).toBe(CART_TAB_PATH)
    expect(isRootTabReturnUrl(CART_TAB_PATH)).toBe(true)
  })

  it('refuses a confirm page without a city and drops unknown parameters', () => {
    expect(normalizeInspectionReturnUrl('/subpkg/cart/checkout?items=c1')).toBe('/pages/home/index')
    expect(normalizeInspectionReturnUrl('/pages/mall/product?productId=p1&next=https://evil.example'))
      .toBe('/pages/mall/product?productId=p1')
  })
})

describe('goods inquiry routes (F4)', () => {
  it('carries only stable ids and the city', () => {
    expect(buildMallInquiryUrl({ productId: 'p 1', cityCode: '370500' })).toBe('/pages/mall/inquiry?productId=p%201&cityCode=370500')
    expect(buildMallInquiryQuotesUrl('i-1')).toBe('/pages/mall/inquiry-quotes?inquiryId=i-1')
    expect(buildQuoteCheckoutUrl('q-1', 'i-1', '370500')).toBe('/subpkg/cart/checkout?inquiryQuoteId=q-1&inquiryId=i-1&cityCode=370500')
    expect(parseMallInquiryTarget({ productId: ' p1 ', cityCode: '370500' })).toEqual({ productId: 'p1', cityCode: '370500' })
    expect(parseMallInquiryTarget({ productId: 'p1' })).toBeNull()
  })

  it('can be returned to after signing in', () => {
    for (const url of [
      buildMallInquiryUrl({ productId: 'p1', cityCode: '370500' }),
      buildMallInquiryQuotesUrl('i1'),
      buildQuoteCheckoutUrl('q1', 'i1', '370500'),
    ]) {
      expect(normalizeInspectionReturnUrl(url)).toBe(url)
    }
    expect(normalizeInspectionReturnUrl('/pages/mall/inquiry-quotes')).toBe('/pages/home/index')
  })

  it('registers both pages', () => {
    expect(getAllPagePaths(JSON.parse(pagesJson))).toContain('pages/mall/inquiry')
    expect(getAllPagePaths(JSON.parse(pagesJson))).toContain('pages/mall/inquiry-quotes')
  })
})
