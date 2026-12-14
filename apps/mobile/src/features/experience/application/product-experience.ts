import type { ExperienceApi } from '../data/experience-api'
import type { ProductExperiences } from '../domain/experience'
import { buildVenueDetailUrl, buildVenueDevicesUrl } from '../navigation/experience-routes'

import { resolveExperienceIntent } from './experience-intent'

// 先体验，再决定 on a product page (R6-2, boards PdFull and PdRental): the ways this product can be
// tried before buying, read from the experience module by the product's stable id. The mall page
// only shows what this returns; it does not know experience items or venues.

export type ProductExperienceWay = 'RECORDED_DEMO' | 'VENUE'

export interface ProductExperienceTarget {
  targetId: string
  title: string
  meta: string | null
}

export interface ProductExperiencePill {
  way: ProductExperienceWay
  label: string
  targets: ProductExperienceTarget[]
}

export interface ProductExperienceView {
  pills: ProductExperiencePill[]
  // "东营低空与机器人体验馆有这款设备" (board PdRental); null when no venue of the city has it.
  venueNote: string | null
  // The venue whose 馆内展示设备 the note links to.
  venueId: string | null
}

/** The block of a product, or null when there is no way to try it here (block and button hidden). */
export function toProductExperienceView(data: ProductExperiences): ProductExperienceView | null {
  const venue = data.venues[0] ?? null
  const groups: ProductExperiencePill[] = [
    {
      way: 'RECORDED_DEMO', label: '看演示',
      targets: data.experiences.filter(item => item.type === 'RECORDED_DEMO')
        .map(item => ({ targetId: item.experienceId, title: item.title, meta: item.summary })),
    },
    {
      way: 'VENUE', label: '预约到馆',
      targets: data.venues.map(place => ({ targetId: place.venueId, title: place.name, meta: place.deviceName })),
    },
  ]
  const pills = groups.filter(group => group.targets.length > 0)
  if (pills.length === 0) return null
  return {
    pills,
    venueNote: venue ? venueNoteOf(venue.name, data.venues.length) : null,
    venueId: venue?.venueId ?? null,
  }
}

function venueNoteOf(firstName: string, count: number): string {
  return count > 1 ? `${firstName}等 ${count} 处有这款设备` : `${firstName}有这款设备`
}

export type ProductExperienceAction =
  | { kind: 'NAVIGATE'; url: string }
  | { kind: 'NONE' }

export function resolveProductExperienceTarget(
  way: ProductExperienceWay,
  targetId: string,
  cityCode: string,
  previewEnabled: boolean,
): ProductExperienceAction {
  if (way === 'VENUE') return { kind: 'NAVIGATE', url: buildVenueDetailUrl(targetId, cityCode) }
  const resolution = resolveExperienceIntent(
    { type: 'OPEN_EXPERIENCE', experienceId: targetId, experienceType: way },
    previewEnabled,
  )
  if (resolution.action === 'NAVIGATE') return { kind: 'NAVIGATE', url: resolution.url }
  return { kind: 'NONE' }
}

/** 馆内展示设备 of the venue in the note. */
export function productExperienceVenueDevicesUrl(view: ProductExperienceView, cityCode: string): string | null {
  return view.venueId ? buildVenueDevicesUrl(view.venueId, cityCode) : null
}

/**
 * Reads the block of a product. Any failure hides the block: trying first is an extra, the product
 * page works without it.
 */
export async function loadProductExperienceView(
  api: Pick<ExperienceApi, 'loadProductExperiences'>,
  productId: string,
  cityCode: string,
): Promise<ProductExperienceView | null> {
  if (!productId || !cityCode) return null
  try {
    return toProductExperienceView(await api.loadProductExperiences(productId, cityCode))
  } catch {
    return null
  }
}
