// Mirrors contracts/openapi-mall-catalog.yaml. Prices and seller counts are worked out by the server for the city.

export const MALL_CATEGORIES = ['DRONE', 'ROBOT', 'PARTS', 'RENTAL', 'COURSE'] as const
export type MallCategory = typeof MALL_CATEGORIES[number]
export const MALL_KEYWORD_MAX = 50

export type MallProductSort = 'DEFAULT' | 'PRICE_ASC' | 'PRICE_DESC' | 'RECOMMENDED'

export type MallSaleMode = 'BUY' | 'RENT' | 'INQUIRY'

export type MallExperienceBadge = 'ONLINE_EXPERIENCE' | 'VENUE_DISPLAY'

export type MallPriceUnit = 'ITEM' | 'DAY' | 'HALF_DAY'

export type MallMerchantKind = 'FACTORY_DIRECT' | 'AUTHORIZED_DEALER' | 'LOCAL_STORE'

export interface MallImage {
  url: string
  alt: string
}

export interface MallListPrice {
  fromAmountMinor: number | null
  unit: MallPriceUnit
  multiplePrices: boolean
}

export interface MallSelection {
  brand?: string | null
  model?: string | null
  scenes?: string[]
}

export interface MallFacets {
  brands: string[]
  scenes: string[]
  sceneCovers?: Record<string, MallImage>
  parameters: { label: string; values: string[] }[]
  fulfilledFrom: string[]
}

export interface MallProductCard extends MallSelection {
  specs?: MallSpec[]
  productId: string
  category: MallCategory
  name: string
  coverImage: MallImage | null
  saleMode: MallSaleMode
  experienceBadge: MallExperienceBadge | null
  price: MallListPrice
  sellerCount: number
}

// What the filter sheet can narrow by. Empty lists and null prices mean "any".
// Prices are whole yuan, as typed; the API client converts them to minor units.
export interface MallFilters {
  brand?: string
  scene?: string
  fulfilledFrom?: string
  parameter?: string
  value?: string
  saleModes: MallSaleMode[]
  experienceBadges: MallExperienceBadge[]
  merchantKinds: MallMerchantKind[]
  minPriceYuan: number | null
  maxPriceYuan: number | null
}

export type MallShelf = 'CITY' | 'LOCAL' | 'NATIONWIDE'

export interface MallProductQuery {
  includeFacets?: boolean
  cityCode: string
  shelf?: MallShelf
  category: MallCategory | null
  sort: MallProductSort
  /** Trimmed; empty for no search. */
  keyword?: string
  filters?: MallFilters
  // (catalog 1.4.0) Only this merchant's offers count: the 在售 tab of the merchant page.
  merchantId?: string
}

export interface MallGiftCourse {
  courseId: string
  title: string
  priceAmountMinor: number | null
  validityDays: number | null
}

export interface MallOffer {
  giftCourses?: readonly MallGiftCourse[]
  rentalMode?: 'DIRECT' | 'INQUIRY'
  /** 每台线下押金（分）。未约定与明确免押（0）分开显示。 */
  rentalDepositMinor?: number | null
  offerId: string
  skuId: string
  skuName: string
  // The selling (or lessor, or quoting) organization: the counterpart of 咨询.
  merchantId: string
  merchantName: string
  merchantKind: MallMerchantKind
  amountMinor: number | null
  unit: MallPriceUnit
  deliveryNote: string | null
  shippingNote: string | null
  fulfilledFrom: string | null
  // (catalog 1.2.0) The merchant can take payment online. Buying, renting and ordering by quote all
  // pay the merchant online, so an offer without it is shown but not preselected or chosen.
  onlinePayment: boolean
  // (catalog 1.3.0) Pieces this merchant has for this spec in the city. null: not tracked (no count is
  // shown); 0: sold out, the spec cannot be chosen and the cart refuses it.
  stockQuantity: number | null
  // (catalog 1.4.0) 开票方 and 售后责任方: the offer's own, else the merchant profile's, else the
  // merchant's name; null only when none is known (the row is then left out).
  invoiceIssuer: string | null
  aftersaleParty: string | null
}

// (catalog 1.3.0) One active spec of the product, whether or not a merchant here sells it.
export interface MallSku {
  skuId: string
  name: string
}

// (catalog 1.3.0) One block of 图文介绍: a paragraph, or a picture with an optional caption.
export type MallIntroBlock =
  | { type: 'TEXT'; text: string }
  | { type: 'IMAGE'; text: string | null; image: MallImage }

export interface MallSpec {
  unit?: string | null
  comparable?: boolean
  label: string
  value: string
}

export interface MallPackItem {
  name: string
  quantity: number
}

export interface MallProductDetail extends MallSelection {
  productId: string
  category: MallCategory
  name: string
  summary: string | null
  coverImage: MallImage | null
  saleMode: MallSaleMode
  experienceBadge: MallExperienceBadge | null
  offers: MallOffer[]
  specs: MallSpec[]
  packItems: MallPackItem[]
  // (catalog 1.3.0) Empty when an older server does not send them: the page then keeps one row per
  // offer and a single-spec 规格与数量 sheet, as before.
  sellingPoints: string[]
  skus: MallSku[]
  gallery: MallImage[]
  introBlocks: MallIntroBlock[]
  // (catalog 1.4.0) Takes 7-day no-reason returns (unopened), the platform default; false when the
  // operator marked it 不支持七天无理由. An older server that does not say reads as false, so the page
  // never promises it without the server saying so.
  noReasonReturn: boolean
}

export interface MallProductPage {
  facets?: MallFacets | null
  hasMore: boolean
  total: number
  items: MallProductCard[]
}

export const MALL_PAGE_SIZE = 10
