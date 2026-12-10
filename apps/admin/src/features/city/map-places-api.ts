import type { ApiClient } from '@/core/http/api-client'
import type { Page } from '@/core/ui/use-paged-list'

export interface PlaceInput {
  cityCode: string
  name: string
  address: string
  latitude: number | undefined
  longitude: number | undefined
  sortOrder: number | undefined
  published: boolean
  version: number | null
}
export interface Place extends PlaceInput {
  id: string
  cityName: string
  latitude: number
  longitude: number
  sortOrder: number
  version: number
  sample: boolean
  deletable: boolean
}
export interface PlaceFilters { cityCode: string; keyword: string; status: '' | 'on' | 'off' }

export { newRequestUuid as newPlaceId } from '@/core/http/request-id'

export function createMapPlacesApi(http: ApiClient) {
  const base = '/api/v1/ops/map-places'
  return {
    list(filters: PlaceFilters, page: number, size: number) {
      return http.get<Page<Place>>(base, { cityCode: filters.cityCode, keyword: filters.keyword.trim(),
        published: filters.status === '' ? undefined : filters.status === 'on', page, size })
    },
    save(id: string, values: PlaceInput) { return http.put<Place>(base + '/' + encodeURIComponent(id), values) },
    remove(id: string, version: number) { return http.delete<void>(base + '/' + encodeURIComponent(id), { query: { version } }) },
  }
}
