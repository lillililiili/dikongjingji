const channels = ['MALL', 'SERVICE', 'ACTIVITY', 'EXPERIENCE'] as const
const categories = ['DRONE', 'ROBOT', 'PARTS', 'RENTAL', 'COURSE'] as const
const detailTypes = ['PRODUCT', 'ACTIVITY', 'VENUE', 'INSPECTION', 'PRO_SERVICE'] as const
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

export type PromotionDestination =
  | { type: 'CHANNEL'; id: typeof channels[number] }
  | { type: 'CATEGORY'; id: typeof categories[number] }
  | { type: typeof detailTypes[number]; id: string }

export function promotionDestination(type: unknown, id: unknown): PromotionDestination | null {
  if (typeof id !== 'string') return null
  if (type === 'CHANNEL') {
    const channel = channels.find(value => value === id)
    return channel ? { type, id: channel } : null
  }
  if (type === 'CATEGORY') {
    const category = categories.find(value => value === id)
    return category ? { type, id: category } : null
  }
  const detail = detailTypes.find(value => value === type)
  return detail && uuid.test(id) ? { type: detail, id } : null
}

export function promotionPreviewPath(type: string, id: string, cityCode: string): string | null {
  const target = promotionDestination(type, id)
  if (!target || !/^\d{6}$/.test(cityCode)) return null
  return `/pages/home/index?promotionType=${target.type}&promotionTarget=${target.id}&cityCode=${cityCode}`
}

export function readHomeCityCode(query: Record<string, unknown> | undefined): string | null {
  const cityCode = query?.cityCode
  return typeof cityCode === 'string' && /^\d{6}$/.test(cityCode) ? cityCode : null
}

export function cityHomePath(cityCode: string): string {
  return `/pages/home/index?cityCode=${encodeURIComponent(cityCode)}`
}

export function readPromotionPreview(query: Record<string, unknown> | undefined) {
  const cityCode = readHomeCityCode(query)
  if (!cityCode) return null
  const target = promotionDestination(query?.promotionType, query?.promotionTarget)
  return target ? { target, cityCode } : null
}
