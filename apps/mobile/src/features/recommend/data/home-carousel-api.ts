import type { HomeCarouselSlide } from '../../../app-shell/navigation/home-carousel'
import { isHomeEntryTargetVisible, type HomeEntryTarget } from '../../../app-shell/navigation/home-channels'
import { resolveBusinessMediaUrl } from '../../../shared/http/business-media'
import { publicRequest } from '../../../shared/http/public-api-request'

type CarouselTarget = 'MALL' | 'SERVICE' | 'ACTIVITY' | 'EXPERIENCE'
interface CarouselItem extends Omit<HomeCarouselSlide, 'target'> {
  target: CarouselTarget
}

const targets: Record<CarouselTarget, HomeEntryTarget> = {
  MALL: { type: 'CHANNEL', channel: 'MALL' },
  SERVICE: { type: 'CHANNEL', channel: 'SERVICE' },
  ACTIVITY: { type: 'CHANNEL', channel: 'ACTIVITY' },
  EXPERIENCE: { type: 'CHANNEL', channel: 'EXPERIENCE' },
}

export async function loadHomeCarousel(
  cityCode: string,
  preview: boolean,
  request: typeof publicRequest = publicRequest,
): Promise<HomeCarouselSlide[]> {
  if (!Object.values(targets).some(target => isHomeEntryTargetVisible(target, preview))) return []
  const { items } = await request<{ items: CarouselItem[] }>({
    method: 'GET',
    url: `/api/v1/home/carousel?cityCode=${encodeURIComponent(cityCode)}`,
  })
  return items.flatMap(item => {
    const target = targets[item.target]
    if (!target || !isHomeEntryTargetVisible(target, preview)) return []
    const imageUrl = resolveBusinessMediaUrl(item.imageUrl, undefined, preview)
    return imageUrl ? [{ ...item, imageUrl, target }] : []
  })
}
