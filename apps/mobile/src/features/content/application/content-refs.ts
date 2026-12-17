import { resolveBusinessMediaUrl } from '../../../shared/http/business-media'
import type { ActivityApi } from '../../activity/data/activity-api'
import {
  formatActivityPrice,
  isPerPersonPrice,
} from '../../activity/presentation/shared/activity-format'
import type { ActivityDetail } from '../../activity/domain/activity'
import type { ExperienceApi } from '../../experience/data/experience-api'
import { formatVenuePrice } from '../../experience/presentation/shared/experience-format'
import type { InspectionServiceDetail } from '../../inspection/domain/inspection-service-detail'
import type { MallApi } from '../../mall/data/mall-api'
import type { MallProductDetail } from '../../mall/domain/mall'
import type { ProServiceApi } from '../../proservice/data/proservice-api'
import { formatProServicePrice, formatProServiceYuan } from '../../proservice/application/proservice-view'
import type { ContentRef, ContentRefType } from '../domain/content'
import { contentRefTargetUrl } from '../navigation/content-routes'
import type { Tone } from './content-view'

// The modules an article's mentions are read from, each with its own API.
export interface ContentLinkedApis {
  inspection: { loadDetail(serviceId: string, cityCode: string): Promise<InspectionServiceDetail> }
  proService: Pick<ProServiceApi, 'loadService'>
  mall: Pick<MallApi, 'loadProduct'>
  activity: Pick<ActivityApi, 'loadDetail'>
  experience: Pick<ExperienceApi, 'loadVenue'>
}

export interface PriceView {
  // "¥1,299", "免费", "按项目报价".
  amount: string
  // "/天 起", "/人", "起" or ''.
  unit: string
}

/** One card of 内容中提到, made from what its own module says now. */
export interface ContentRefView {
  key: string
  type: ContentRefType
  refId: string
  tag: string
  tagTone: Tone
  // A uni-icons line icon for the tile when there is no picture.
  icon: string
  title: string
  price: PriceView | null
  actionLabel: string
  // Services carry the orange button (board ContentArticle); goods, activities and venues a plain one.
  primary: boolean
  imageUrl: string | null
  // The picture is drawn whole on a tint (a product cut-out, an illustration) instead of cropped.
  imageContain?: boolean
  // An illustration: smaller, on the orange tint.
  imagePadded?: boolean
  url: string
}

const TONES = {
  service: { background: '#e6f0ff', color: '#1d63c4' },
  goods: { background: '#fff0e3', color: '#ba470b' },
  activity: { background: '#eee7ff', color: '#6a4fe0' },
  venue: { background: '#e2f6ed', color: '#11804a' },
} satisfies Record<string, Tone>

const MALL_UNITS = { ITEM: '', DAY: '/天', HALF_DAY: '/半天' } as const

function productView(product: MallProductDetail): Omit<ContentRefView, 'key' | 'type' | 'refId' | 'url'> {
  const rent = product.saleMode === 'RENT'
  const priced = product.offers.filter((offer) => offer.amountMinor !== null)
  const lowest = priced.reduce<(typeof priced)[number] | null>(
    (best, offer) => (best === null || (offer.amountMinor ?? 0) < (best.amountMinor ?? 0) ? offer : best),
    null,
  )
  const several = new Set(priced.map((offer) => offer.amountMinor)).size > 1
  let price: PriceView | null = null
  if (product.saleMode === 'INQUIRY' || !lowest || lowest.amountMinor === null) {
    price = { amount: '询价', unit: '' }
  } else {
    const unit = MALL_UNITS[lowest.unit]
    price = { amount: formatProServiceYuan(lowest.amountMinor), unit: `${unit}${several || rent ? ' 起' : ''}`.trim() }
  }
  return {
    tag: rent ? '租赁' : '商品',
    tagTone: TONES.goods,
    icon: rent ? 'calendar' : 'shop',
    title: product.name,
    price,
    actionLabel: rent ? '看设备' : '看商品',
    primary: false,
    imageUrl: resolveBusinessMediaUrl(product.coverImage?.url),
  }
}

function activityPrice(detail: Pick<ActivityDetail, 'price'>): PriceView {
  return { amount: formatActivityPrice(detail.price), unit: isPerPersonPrice(detail.price) ? '/人' : '' }
}

async function resolveOne(ref: ContentRef, cityCode: string, apis: ContentLinkedApis): Promise<ContentRefView> {
  const base = { key: `${ref.type}:${ref.refId}`, type: ref.type, refId: ref.refId, url: contentRefTargetUrl(ref, cityCode) }
  switch (ref.type) {
    case 'INSPECTION_SERVICE': {
      const service = await apis.inspection.loadDetail(ref.refId, cityCode)
      return {
        ...base,
        tag: '服务',
        tagTone: TONES.service,
        icon: 'eye',
        title: service.title,
        price: service.priceAmountMinor === null
          ? { amount: '按项目报价', unit: '' }
          : { amount: formatProServiceYuan(service.priceAmountMinor), unit: service.priceUnitLabel },
        actionLabel: '看服务',
        primary: true,
        // The detail falls back to a bundled stand-in picture; only a picture from the server counts.
        imageUrl: resolveBusinessMediaUrl(service.heroImageUrl),
      }
    }
    case 'PRO_SERVICE': {
      const service = await apis.proService.loadService(ref.refId, cityCode)
      const price = formatProServicePrice(service.price)
      return {
        ...base,
        tag: '服务',
        tagTone: TONES.service,
        icon: 'gear',
        title: service.title,
        price: { amount: price.amount, unit: price.unit },
        actionLabel: '看服务',
        primary: true,
        imageUrl: resolveBusinessMediaUrl(service.coverUrl),
      }
    }
    case 'PRODUCT':
      return { ...base, ...productView(await apis.mall.loadProduct(ref.refId, cityCode)) }
    case 'ACTIVITY': {
      const activity = await apis.activity.loadDetail(ref.refId, cityCode)
      return {
        ...base,
        tag: '活动',
        tagTone: TONES.activity,
        icon: 'flag',
        title: activity.title,
        price: activityPrice(activity),
        actionLabel: activity.enrollmentStatus === 'OPEN' ? '去报名' : '看活动',
        primary: false,
        imageUrl: resolveBusinessMediaUrl(activity.coverImage?.url),
      }
    }
    case 'VENUE': {
      const venue = await apis.experience.loadVenue(ref.refId, cityCode)
      const prices = venue.projects.map((project) => project.priceAmountMinor)
      const lowest = prices.length ? Math.min(...prices) : null
      return {
        ...base,
        tag: '场馆',
        tagTone: TONES.venue,
        icon: 'location',
        title: venue.name,
        price: lowest === null
          ? null
          : { amount: formatVenuePrice(lowest), unit: lowest > 0 && new Set(prices).size > 1 ? '起' : '' },
        actionLabel: '看场馆',
        primary: false,
        imageUrl: resolveBusinessMediaUrl(venue.coverImage?.url),
      }
    }
  }
}

/**
 * 内容中提到: every mention read from its own module in the article's city, in the article's order.
 * One that cannot be read (taken down, not sold in this city, or the request failed) is left out.
 */
export async function resolveContentRefs(
  refs: readonly ContentRef[],
  cityCode: string,
  apis: ContentLinkedApis,
): Promise<ContentRefView[]> {
  const results = await Promise.allSettled(refs.map((ref) => resolveOne(ref, cityCode, apis)))
  return results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
}
