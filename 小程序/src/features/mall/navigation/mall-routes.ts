import { MALL_CATEGORIES, MALL_KEYWORD_MAX, type MallCategory, type MallShelf } from '../domain/mall'

export const MALL_CATALOG_PATH = '/pages/mall/index'
export const MALL_PRODUCT_PATH = '/pages/mall/product'

export type MallCatalogAction = 'PRICE_ASC' | 'FILTER'

export interface MallCatalogTarget {
  action?: MallCatalogAction
  keyword?: string
  category?: MallCategory | null
  shelf?: MallShelf
  cityCode?: string
}

function catalogCityCode(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{6}$/.test(value) ? value : undefined
}

export function buildMallCatalogUrl(target: MallCatalogTarget = {}): string {
  const params: string[] = []
  if (target.shelf) {
    params.push(`shelf=${target.shelf}`)
    const code = catalogCityCode(target.cityCode)
    if (code) params.push(`cityCode=${code}`)
  }
  const word = target.keyword?.trim().slice(0, MALL_KEYWORD_MAX)
  if (word) params.push(`keyword=${encodeURIComponent(word)}`)
  if (target.category) params.push(`category=${target.category}`)
  if (target.action) params.push('action=' + target.action)
  return params.length ? `${MALL_CATALOG_PATH}?${params.join('&')}` : MALL_CATALOG_PATH
}

export function parseMallCatalogTarget(query: Record<string, unknown> | undefined): MallCatalogTarget & { category: MallCategory | null; keyword: string } {
  const action = query?.action === 'PRICE_ASC' || query?.action === 'FILTER' ? { action: query.action as MallCatalogAction } : {}
  const category = MALL_CATEGORIES.find(code => code === query?.category) ?? null
  // pageSearchKeyword normalizes onLoad encoding before parsing. Preserve literal '%' in model numbers.
  const keyword = typeof query?.keyword === 'string' ? query.keyword.trim().slice(0, MALL_KEYWORD_MAX) : ''
  const shelf = query?.shelf
  if (shelf === 'LOCAL' || shelf === 'NATIONWIDE' || shelf === 'CITY') {
    return { ...action, category, keyword, shelf: shelf as MallShelf, cityCode: catalogCityCode(query?.cityCode) }
  }
  return { ...action, category, keyword }
}

// Only stable ids travel in the URL; the page reads everything else from the server.
export function buildMallProductUrl(productId: string, cityCode: string): string {
  return `${MALL_PRODUCT_PATH}?productId=${encodeURIComponent(productId)}`
    + `&cityCode=${encodeURIComponent(cityCode)}`
}

// 商家主页（S5-2，画板 Merchant）：商品详情的“查看商家主页与资质 ›”和底栏“商家”进来。
export const MALL_MERCHANT_PATH = '/pages/mall/merchant'

export function buildMallMerchantUrl(merchantId: string, cityCode: string): string {
  return `${MALL_MERCHANT_PATH}?merchantId=${encodeURIComponent(merchantId)}`
    + `&cityCode=${encodeURIComponent(cityCode)}`
}

export function parseMallMerchantTarget(query: Record<string, unknown> | undefined): { merchantId: string; cityCode: string } | null {
  const read = (key: string) => (typeof query?.[key] === 'string' ? (query[key] as string).trim() : '')
  const target = { merchantId: read('merchantId'), cityCode: read('cityCode') }
  return target.merchantId && target.cityCode ? target : null
}

export const CART_TAB_PATH = '/pages/cart/index'
export const MALL_CHECKOUT_PATH = '/subpkg/cart/checkout'
export const ADDRESS_BOOK_PATH = '/subpkg/mine/addresses'

// Cart lines travel as their stable ids; the confirm page reads prices and stock again.
export function buildCartCheckoutUrl(cartItemIds: string[], cityCode: string): string {
  return `${MALL_CHECKOUT_PATH}?items=${cartItemIds.map(encodeURIComponent).join(',')}`
    + `&cityCode=${encodeURIComponent(cityCode)}`
}

// `delivery`: the mode picked on 规格与数量, which the confirm page starts from when the offer has it.
export function buildBuyNowCheckoutUrl(
  offerId: string,
  quantity: number,
  cityCode: string,
  delivery: 'EXPRESS' | 'PICKUP' | null = null,
  productId?: string | null,
): string {
  return `${MALL_CHECKOUT_PATH}?offerId=${encodeURIComponent(offerId)}&quantity=${quantity}`
    + `&cityCode=${encodeURIComponent(cityCode)}`
    + (delivery ? `&delivery=${delivery}` : '')
    + (productId ? `&productId=${encodeURIComponent(productId)}` : '')
}

/**
 * The confirm page of a chosen inquiry quote (F4): quantity and price come from the quote. The
 * inquiry id travels too, so a quote that can no longer be ordered leads back to its quotes page.
 */
export function buildQuoteCheckoutUrl(inquiryQuoteId: string, inquiryId: string, cityCode: string): string {
  return `${MALL_CHECKOUT_PATH}?inquiryQuoteId=${encodeURIComponent(inquiryQuoteId)}`
    + `&inquiryId=${encodeURIComponent(inquiryId)}&cityCode=${encodeURIComponent(cityCode)}`
}

export const MALL_INQUIRY_PATH = '/pages/mall/inquiry'
export const MALL_INQUIRY_QUOTES_PATH = '/pages/mall/inquiry-quotes'

export interface MallInquiryTarget {
  productId: string
  // The delivery city: the inquiry goes to the merchants selling the product there.
  cityCode: string
}

// The inquiry form of an inquiry product (F4); the form reads the product and its merchants again.
export function buildMallInquiryUrl(target: MallInquiryTarget): string {
  return `${MALL_INQUIRY_PATH}?productId=${encodeURIComponent(target.productId)}`
    + `&cityCode=${encodeURIComponent(target.cityCode)}`
}

export function parseMallInquiryTarget(query: Record<string, unknown> | undefined): MallInquiryTarget | null {
  const read = (key: string) => (typeof query?.[key] === 'string' ? (query[key] as string).trim() : '')
  const target = { productId: read('productId'), cityCode: read('cityCode') }
  return target.productId && target.cityCode ? target : null
}

export function buildMallInquiryQuotesUrl(inquiryId: string): string {
  return `${MALL_INQUIRY_QUOTES_PATH}?inquiryId=${encodeURIComponent(inquiryId)}`
}

// select=1: tapping an address uses it for the order being confirmed and goes back.
export function buildAddressBookUrl(forCheckout: boolean): string {
  return forCheckout ? `${ADDRESS_BOOK_PATH}?select=1` : ADDRESS_BOOK_PATH
}
