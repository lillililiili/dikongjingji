import type { ApiClient } from '@/core/http/api-client'
import {
  ACTIVITY_TYPE_OPTIONS,
  createActivityApi,
  labelOf,
} from '@/features/activity/activity-api'
import {
  categoryLabel,
  createCatalogApi,
  saleModeLabel,
} from '@/features/catalog/catalog-api'
import { createInspectionCatalogApi } from '@/features/inspection-catalog/inspection-catalog-api'
import { createProServiceApi, type ProServiceType } from '@/features/proservice/proservice-api'
import { createVenueApi } from '@/features/venue/venue-api'

import type { RefType } from './content-api'

export interface RefTargetOption {
  id: string
  name: string
  detail: string | null
}

export type CityVisibility = 'visible' | 'invisible' | 'unknown'

const PROMOTION_TARGET_TYPES: Record<RefType, 'PRODUCT' | 'ACTIVITY' | 'VENUE' | 'INSPECTION' | 'PRO_SERVICE'> = {
  PRODUCT: 'PRODUCT',
  ACTIVITY: 'ACTIVITY',
  VENUE: 'VENUE',
  INSPECTION_SERVICE: 'INSPECTION',
  PRO_SERVICE: 'PRO_SERVICE',
}

const PRO_SERVICE_TYPE_LABELS: Record<ProServiceType, string> = {
  AERIAL: '航拍服务',
  SURVEY: '测绘服务',
  MAINTENANCE: '设备维护',
  TECH_SUPPORT: '技术支持',
}

/** 服务端 PromotionTargetMapper 每次最多返回 30 条。 */
const PROMOTION_TARGET_LIMIT = 30

export function createRefTargetApi(http: ApiClient) {
  const catalog = createCatalogApi(http)
  const activities = createActivityApi(http)
  const venues = createVenueApi(http)
  const inspections = createInspectionCatalogApi(http)
  const proServices = createProServiceApi(http)

  async function searchGlobalPublished(type: RefType, keyword: string): Promise<RefTargetOption[]> {
    switch (type) {
      case 'PRODUCT': {
        const page = await catalog.list({ keyword, category: '', saleMode: '', status: 'PUBLISHED' }, 1, 20)
        return page.items.map((item) => ({
          id: item.productId,
          name: item.name,
          detail: `${categoryLabel(item.category)} · ${saleModeLabel(item.saleMode)}`,
        }))
      }
      case 'ACTIVITY': {
        const page = await activities.list({ keyword, cityCode: '', type: '', status: 'PUBLISHED' }, 1, 20)
        return page.items.map((item) => ({
          id: item.activityId,
          name: item.title,
          detail: `${labelOf(ACTIVITY_TYPE_OPTIONS, item.type)} · ${item.cityName ?? item.cityCode}`,
        }))
      }
      case 'VENUE': {
        const page = await venues.list({ keyword, cityCode: '', status: 'PUBLISHED' }, 1, 20)
        return page.items.map((item) => ({
          id: item.venueId,
          name: item.name,
          detail: item.operatorName || item.cityCode,
        }))
      }
      case 'INSPECTION_SERVICE': {
        const page = await inspections.list({ keyword, categoryCode: '', status: 'ACTIVE' }, 1, 20)
        return page.items.map((item) => ({
          id: item.serviceId,
          name: item.title,
          detail: item.categoryName ?? item.providerName,
        }))
      }
      case 'PRO_SERVICE': {
        const page = await proServices.list({ keyword, type: '', status: 'PUBLISHED' }, 1, 20)
        return page.items.map((item) => ({
          id: item.serviceId,
          name: item.title,
          detail: PRO_SERVICE_TYPE_LABELS[item.type] ?? item.type,
        }))
      }
    }
  }

  async function resolveCanonicalName(type: RefType, id: string): Promise<string | null> {
    switch (type) {
      case 'PRODUCT':
        return (await catalog.detail(id)).product.name
      case 'ACTIVITY':
        return (await activities.detail(id)).title
      case 'VENUE':
        return (await venues.get(id)).name
      case 'INSPECTION_SERVICE':
        return (await inspections.detail(id)).title
      case 'PRO_SERVICE':
        return (await proServices.detail(id)).title
    }
  }

  async function search(type: RefType, cityCode: string, keyword: string): Promise<RefTargetOption[]> {
    const q = keyword.trim()
    const city = cityCode.trim()
    if (!city) return searchGlobalPublished(type, q)
    const response = await http.get<{ items: Array<{ id: string, name: string, detail: string | null }> }>(
      '/api/v1/ops/home/promotions/targets',
      { cityCode: city, type: PROMOTION_TARGET_TYPES[type], q },
    )
    return response.items.map((item) => ({ id: item.id, name: item.name, detail: item.detail }))
  }

  /**
   * 核对已关联的 UUID 在所选城市的客户 App 是否真实可见：
   * 先复用无关键词候选（不足 30 条即已覆盖全城全部可见对象）；满 30 条时再用真实对象名称精确复查，避免误报。
   */
  async function checkCityVisibility(
    type: RefType,
    cityCode: string,
    refId: string,
    prefetchedEmptyQuery?: RefTargetOption[],
  ): Promise<CityVisibility> {
    const city = cityCode.trim()
    const targetId = refId.trim().toLowerCase()
    if (!city || !targetId) return 'unknown'
    try {
      const firstBatch = prefetchedEmptyQuery ?? await search(type, city, '')
      if (firstBatch.some((item) => item.id.toLowerCase() === targetId)) return 'visible'
      if (firstBatch.length < PROMOTION_TARGET_LIMIT) return 'invisible'
      let canonicalName: string | null
      try {
        canonicalName = await resolveCanonicalName(type, targetId)
      } catch {
        return 'invisible'
      }
      if (!canonicalName?.trim()) return 'invisible'
      const matched = await search(type, city, canonicalName)
      return matched.some((item) => item.id.toLowerCase() === targetId) ? 'visible' : 'invisible'
    } catch {
      return 'unknown'
    }
  }

  return { search, checkCityVisibility }
}

export type RefTargetApi = ReturnType<typeof createRefTargetApi>
