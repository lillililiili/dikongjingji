import type { HomeEntryTarget } from './home-channels'
import { contentRefTargetUrl } from '../../features/content/navigation/content-routes'
import type { PromotionDestination } from '../../../../../packages/home-carousel/destination'

export type HomeCarouselTone = 'SKY' | 'SUN' | 'VIOLET' | 'MINT'

export interface HomeCarouselSlide {
  id: string
  layout: 'LEGACY' | 'CARD' | 'POSTER'
  tag: string
  title: string
  description: string
  actionLabel: string
  imageUrl: string
  imageAlt: string
  tone: HomeCarouselTone
  focusX: number
  focusY: number
  target: HomeEntryTarget
  nationwide: boolean
}

export const HOME_CAROUSEL_INTERVAL_MS = 5500

export function homeCarouselTarget(destination: PromotionDestination, cityCode: string): HomeEntryTarget {
  if (destination.type === 'CHANNEL') return { type: 'CHANNEL', channel: destination.id }
  if (destination.type === 'CATEGORY') return { type: 'CHANNEL', channel: 'MALL', mallCategory: destination.id }
  const availability = {
    PRODUCT: __RELEASE_FEATURE_MALL__, ACTIVITY: __RELEASE_FEATURE_ACTIVITY__, VENUE: __RELEASE_FEATURE_EXPERIENCE__,
    PRO_SERVICE: __RELEASE_FEATURE_PROSERVICE__, INSPECTION: true,
  }
  const type = destination.type === 'INSPECTION' ? 'INSPECTION_SERVICE' : destination.type
  return {
    type: 'PAGE',
    url: contentRefTargetUrl({ type, refId: destination.id }, cityCode),
    publiclyAvailable: availability[destination.type],
  }
}

export function availableInClosedCity(destination: PromotionDestination): boolean {
  return destination.type === 'PRODUCT' || destination.type === 'CATEGORY'
    || (destination.type === 'CHANNEL' && (destination.id === 'MALL' || destination.id === 'EXPERIENCE'))
}
