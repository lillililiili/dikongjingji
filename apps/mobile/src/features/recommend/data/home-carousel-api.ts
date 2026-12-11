import { promotionDestination } from '../../../../../../packages/home-carousel/destination'
import { availableInClosedCity, homeCarouselTarget, type HomeCarouselSlide } from '../../../app-shell/navigation/home-carousel'
import { isHomeEntryTargetVisible } from '../../../app-shell/navigation/home-channels'
import { resolveBusinessMediaUrl } from '../../../shared/http/business-media'
import { publicRequest } from '../../../shared/http/public-api-request'

interface LegacySlide {
  id: string
  target: string
  tag: string
  titleLines: string[]
  descriptionLines: string[]
  actionLabel: string
  imageUrl: string
  imageAlt: string
  tone: HomeCarouselSlide['tone']
}

interface Promotion extends Omit<HomeCarouselSlide, 'target' | 'nationwide'> {
  targetType: string
  targetId: string
}

function normalizeLegacy(slide: LegacySlide): Promotion {
  return {
    id: slide.id, layout: 'LEGACY', tag: slide.tag, title: slide.titleLines.join('\n'),
    description: slide.descriptionLines.join('\n'), actionLabel: slide.actionLabel,
    imageUrl: slide.imageUrl, imageAlt: slide.imageAlt, tone: slide.tone,
    focusX: 50, focusY: 50, targetType: 'CHANNEL', targetId: slide.target,
  }
}

export async function loadHomeCarousel(
  cityCode: string,
  preview: boolean,
  request: typeof publicRequest = publicRequest,
): Promise<{ slides: HomeCarouselSlide[]; refreshAfterMs: number | null }> {
  const { items, serverTime, nextChangeAt } = await request<{
    items: (LegacySlide | Promotion)[]
    serverTime?: string
    nextChangeAt?: string | null
  }>({
    method: 'GET',
    url: `/api/v1/home/carousel?cityCode=${encodeURIComponent(cityCode)}&format=2`,
  })
  const slides = items.flatMap(raw => {
    // Older servers ignore format=2 and still return split lines and a channel code.
    if (!raw || typeof raw !== 'object' || !('layout' in raw || (Array.isArray(raw.titleLines) && Array.isArray(raw.descriptionLines)))) return []
    const slide = 'layout' in raw ? raw : normalizeLegacy(raw)
    if (!['LEGACY', 'CARD', 'POSTER'].includes(slide.layout)) return []
    const destination = promotionDestination(slide.targetType, slide.targetId)
    if (!destination) return []
    const target = homeCarouselTarget(destination, cityCode)
    if (!isHomeEntryTargetVisible(target, preview)) return []
    const imageUrl = resolveBusinessMediaUrl(slide.imageUrl, undefined, preview)
    return imageUrl ? [{ ...slide, imageUrl, target, nationwide: availableInClosedCity(destination) }] : []
  })
  // Use the server clock so a phone with a wrong date still follows the published schedule.
  const interval = serverTime && nextChangeAt ? Date.parse(nextChangeAt) - Date.parse(serverTime) : NaN
  return { slides, refreshAfterMs: Number.isFinite(interval) && interval > 0 ? interval : null }
}
