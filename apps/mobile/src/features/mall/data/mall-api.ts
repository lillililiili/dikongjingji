import { businessImage } from '../../../shared/http/business-media'
import type { PublicApiHttpClient } from '@/shared/http/public-api-request'

import type {
  MallCategory,
  MallSelection,
  MallFacets,
  MallExperienceBadge,
  MallGiftCourse,
  MallImage,
  MallIntroBlock,
  MallListPrice,
  MallMerchantKind,
  MallPackItem,
  MallPriceUnit,
  MallProductCard,
  MallProductDetail,
  MallProductPage,
  MallProductQuery,
  MallSaleMode,
  MallSku,
  MallSpec,
} from '../domain/mall'

interface MediaAssetDto {
  url: string
  alt: string
}

export interface ProductCardDto extends MallSelection {
  specs?: MallSpec[]
  productId: string
  category: MallCategory
  name: string
  coverImage: MediaAssetDto | null
  saleMode: MallSaleMode
  experienceBadge: MallExperienceBadge | null
  price: MallListPrice
  sellerCount: number
}

export interface ProductPageDto {
  facets?: Omit<MallFacets, 'sceneCovers'> & { sceneCovers?: Record<string, MediaAssetDto> } | null
  page: number
  size: number
  total: number
  hasMore: boolean
  items: ProductCardDto[]
}

interface ProductDetailDto extends MallSelection {
  productId: string
  category: MallCategory
  name: string
  summary: string | null
  coverImage: MediaAssetDto | null
  saleMode: MallSaleMode
  experienceBadge: MallExperienceBadge | null
  offers: {
    offerId: string
    skuId: string
    skuName: string
    merchant: { organizationId: string; name: string; kind: MallMerchantKind }
    amountMinor: number | null
    currency: string
    unit: MallPriceUnit
    deliveryNote: string | null
    shippingNote: string | null
    fulfilledFrom: string | null
    onlinePayment?: boolean
    giftCourses?: (MallGiftCourse & { listed: boolean })[] | null
    // catalog 1.3.0; absent on an older server.
    rentalMode?: 'DIRECT' | 'INQUIRY' | null
    rentalDepositMinor?: number | null
    stockQuantity?: number | null
    // catalog 1.4.0; absent on an older server.
    invoiceIssuer?: string | null
    aftersaleParty?: string | null
  }[]
  specs: MallSpec[]
  packItems: MallPackItem[]
  // catalog 1.3.0; absent on an older server.
  sellingPoints?: string[]
  skus?: MallSku[]
  gallery?: (MediaAssetDto | null)[]
  introBlocks?: IntroBlockDto[]
  // catalog 1.4.0; absent on an older server.
  noReasonReturn?: boolean
}

interface IntroBlockDto {
  type: 'TEXT' | 'IMAGE'
  text: string | null
  image: MediaAssetDto | null
}

export interface MallApi {
  loadProducts(query: MallProductQuery, page: number, size: number): Promise<MallProductPage>
  loadProduct(productId: string, cityCode: string): Promise<MallProductDetail>
}

// The server already filters images to HTTPS; this keeps a bad row from reaching an <image> tag anyway.
function toImage(asset: MediaAssetDto | null): MallImage | null {
  return businessImage(asset)
}

// A paragraph needs its text and a picture an HTTPS image; anything else is dropped rather than shown
// as an empty block.
function toIntroBlock(block: IntroBlockDto): MallIntroBlock | null {
  if (block.type === 'TEXT') {
    const text = block.text?.trim() ?? ''
    return text ? { type: 'TEXT', text } : null
  }
  if (block.type === 'IMAGE') {
    const image = toImage(block.image)
    return image ? { type: 'IMAGE', text: block.text?.trim() || null, image } : null
  }
  return null
}

// A stock count is a whole number from 0 up; anything else is treated as not tracked.
function toStock(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

// Also used by the home recommend block, which receives the same card shape.
function toFacets(raw: NonNullable<ProductPageDto['facets']>): MallFacets {
  const sceneCovers: Record<string, MallImage> = {}
  for (const [name, asset] of Object.entries(raw.sceneCovers ?? {})) {
    const cover = toImage(asset)
    if (cover) sceneCovers[name] = cover
  }
  return { ...raw, sceneCovers }
}

export function toMallProductCard(item: ProductCardDto): MallProductCard {
  return {
    brand: item.brand,
    model: item.model,
    scenes: item.scenes,
    specs: item.specs,
    productId: item.productId,
    category: item.category,
    name: item.name,
    coverImage: toImage(item.coverImage),
    saleMode: item.saleMode,
    experienceBadge: item.experienceBadge,
    price: { ...item.price },
    sellerCount: item.sellerCount,
  }
}

type QueryValue = string | number | null | readonly string[]

// A list becomes the same key repeated, which is how the server reads multi-value filters.
function toQueryString(parameters: Record<string, QueryValue>): string {
  return Object.entries(parameters)
    .flatMap(([key, value]): [string, string | number][] => {
      if (value === null) return []
      if (typeof value === 'string' || typeof value === 'number') return [[key, value]]
      return value.map((item): [string, string] => [key, item])
    })
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&')
}

const yuanToMinor = (yuan: number | null | undefined): number | null =>
  yuan === null || yuan === undefined ? null : yuan * 100

export function createMallApi(http: PublicApiHttpClient): MallApi {
  return {
    async loadProducts(query, page, size) {
      const dto = await http.request<ProductPageDto>({
        method: 'GET',
        url: `/api/v1/mall/products?${toQueryString({
          cityCode: query.cityCode,
          shelf: query.shelf ?? null,
          category: query.category,
          merchantId: query.merchantId?.trim() || null,
          keyword: query.keyword?.trim() || null,
          includeFacets: query.includeFacets ? 'true' : null,
          scene: query.filters?.scene || null,
          brand: query.filters?.brand || null,
          fulfilledFrom: query.filters?.fulfilledFrom || null,
          parameter: query.filters?.value && query.filters.parameter || null,
          value: query.filters?.parameter && query.filters.value || null,
          saleModes: query.filters?.saleModes ?? [],
          experienceBadges: query.filters?.experienceBadges ?? [],
          merchantKinds: query.filters?.merchantKinds ?? [],
          minPriceMinor: yuanToMinor(query.filters?.minPriceYuan),
          maxPriceMinor: yuanToMinor(query.filters?.maxPriceYuan),
          // DEFAULT is the server default, so the URL stays short for the common case.
          sort: query.sort === 'DEFAULT' ? null : query.sort,
          page,
          size,
        })}`,
      })
      return {
        ...(dto.facets ? { facets: toFacets(dto.facets) } : {}),
        hasMore: dto.hasMore,
        total: dto.total,
        items: dto.items.map(toMallProductCard),
      }
    },

    async loadProduct(productId, cityCode) {
      const dto = await http.request<ProductDetailDto>({
        method: 'GET',
        url: `/api/v1/mall/products/${encodeURIComponent(productId)}?${toQueryString({ cityCode })}`,
      })
      return {
        brand: dto.brand,
        model: dto.model,
        scenes: dto.scenes,
        productId: dto.productId,
        category: dto.category,
        name: dto.name,
        summary: dto.summary,
        coverImage: toImage(dto.coverImage),
        saleMode: dto.saleMode,
        experienceBadge: dto.experienceBadge,
        offers: dto.offers.map((offer) => ({
          offerId: offer.offerId,
          skuId: offer.skuId,
          skuName: offer.skuName,
          merchantId: offer.merchant.organizationId,
          merchantName: offer.merchant.name,
          merchantKind: offer.merchant.kind,
          amountMinor: offer.amountMinor,
          unit: offer.unit,
          deliveryNote: offer.deliveryNote,
          shippingNote: offer.shippingNote,
          fulfilledFrom: offer.fulfilledFrom,
          // Only an explicit true counts: an older server that does not say is treated as unable.
          onlinePayment: offer.onlinePayment === true,
          ...(dto.saleMode !== 'RENT' && Array.isArray(offer.giftCourses) ? {
            giftCourses: offer.giftCourses.filter((c) =>
              c?.listed === true && typeof c.courseId === 'string' && c.courseId && typeof c.title === 'string' && c.title.trim(),
            ),
          } : {}),
          ...(offer.rentalMode ? { rentalMode: offer.rentalMode } : {}),
          ...(dto.saleMode === 'RENT' ? {
            rentalDepositMinor: offer.rentalDepositMinor != null && Number.isSafeInteger(offer.rentalDepositMinor)
              && offer.rentalDepositMinor >= 0 ? offer.rentalDepositMinor : null,
          } : {}),
          stockQuantity: toStock(offer.stockQuantity),
          invoiceIssuer: offer.invoiceIssuer?.trim() || null,
          aftersaleParty: offer.aftersaleParty?.trim() || null,
        })),
        specs: dto.specs.map(spec => ({ ...spec })),
        packItems: dto.packItems.map((item) => ({ name: item.name, quantity: item.quantity })),
        sellingPoints: (dto.sellingPoints ?? []).map((point) => point.trim()).filter((point) => point !== ''),
        skus: (dto.skus ?? []).map((sku) => ({ skuId: sku.skuId, name: sku.name })),
        gallery: (dto.gallery ?? []).map(toImage).filter((image): image is MallImage => image !== null),
        introBlocks: (dto.introBlocks ?? []).map(toIntroBlock)
          .filter((block): block is MallIntroBlock => block !== null),
        noReasonReturn: dto.noReasonReturn === true,
      }
    },
  }
}
