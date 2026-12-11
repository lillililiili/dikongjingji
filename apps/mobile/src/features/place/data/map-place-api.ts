import { resolvePublicApiUrl, type PublicApiHttpClient } from '@/shared/http/public-api-request'
import { wgs84ToGcj02 } from '@/shared/map/map-coordinate'
import type { MapPlaceProvider, MapSearchResponse } from '../application/map-place-provider'
import { gcj02ToWgs84 } from '../application/map-projection'
import type { MapAddress, MapPlace, MapPoint } from '../domain/map-place'
import { locateDeviceWithReason, locateWithUni } from './device-location'

type PlaceRow = Omit<MapPlace, 'point' | 'mapPoint' | 'source'> & MapPoint

interface SearchApiDto {
  mapAvailable?: boolean
  center?: { longitude: number; latitude: number } | null
  places?: Array<{
    name: string
    address?: string
    source?: string
    point: { longitude: number; latitude: number }
    mapPoint?: { longitude: number; latitude: number }
  }>
}

type AddressRow = Partial<Record<keyof MapAddress, unknown>>

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

// 204 No Content reaches here as an empty body: no address.
function toAddress(row: unknown): MapAddress | null {
  if (!row || typeof row !== 'object') return null
  const data = row as AddressRow
  const formattedAddress = optionalText(data.formattedAddress)
  if (!formattedAddress) return null
  const cityCode = optionalText(data.cityCode)
  return {
    formattedAddress,
    cityCode: cityCode && /^[0-9]{6}$/.test(cityCode) ? cityCode : null,
    province: optionalText(data.province),
    city: optionalText(data.city),
    district: optionalText(data.district),
    street: optionalText(data.street),
  }
}

function dedupeKey(name: string, address: string): string {
  return `${name.trim()}::${address.trim()}`
}

export function createMapPlaceProvider(http: PublicApiHttpClient): MapPlaceProvider {
  async function list(city: { code: string }, keyword: string, point: MapPoint | null): Promise<MapPlace[]> {
    const query = [`cityCode=${encodeURIComponent(city.code)}`]
    if (keyword) query.push(`keyword=${encodeURIComponent(keyword.slice(0, 40))}`)
    if (point) query.push(`latitude=${point.latitude}`, `longitude=${point.longitude}`)
    const rows = await http.request<PlaceRow[]>({ method: 'GET', url: `/api/v1/platform/map-places?${query.join('&')}` })
    return rows.map(({ placeId, name, address, latitude, longitude, sample }) => ({
      placeId,
      name,
      address,
      sample,
      point: { latitude, longitude },
    }))
  }

  return {
    locate: locateWithUni,
    locateWithReason: locateDeviceWithReason,
    list,
    async searchMap(city, keyword, point): Promise<MapSearchResponse> {
      const cleanKeyword = keyword.trim().slice(0, 80)
      const searchQuery = [`cityCode=${encodeURIComponent(city.code)}`]
      if (cleanKeyword) searchQuery.push(`keyword=${encodeURIComponent(cleanKeyword)}`)
      if (point && Math.abs(point.latitude) <= 85) {
        searchQuery.push(`longitude=${point.longitude}`, `latitude=${point.latitude}`)
      }

      const [localSettled, mapSettled] = await Promise.allSettled([
        list(city, cleanKeyword, point),
        http.request<SearchApiDto>({ method: 'GET', url: `/api/v1/platform/map/search?${searchQuery.join('&')}` }),
      ])

      if (localSettled.status === 'rejected' && mapSettled.status === 'rejected') {
        throw localSettled.reason
      }

      const merged: MapPlace[] = []
      const seen = new Set<string>()

      if (localSettled.status === 'fulfilled') {
        for (const item of localSettled.value) {
          seen.add(dedupeKey(item.name, item.address))
          merged.push({
            ...item,
            source: '常用地点',
            mapPoint: wgs84ToGcj02(item.point),
          })
        }
      }

      let centerWgs: MapPoint | null = null
      let mapAvailable = false

      if (mapSettled.status === 'fulfilled' && mapSettled.value && typeof mapSettled.value === 'object') {
        const dto = mapSettled.value
        mapAvailable = Boolean(dto.mapAvailable)
        if (dto.center && Number.isFinite(dto.center.latitude) && Number.isFinite(dto.center.longitude)) {
          centerWgs = gcj02ToWgs84({ latitude: dto.center.latitude, longitude: dto.center.longitude })
        }
        let poiIndex = 0
        for (const raw of dto.places ?? []) {
          if (!raw || !raw.name || !raw.point) continue
          const address = raw.address ?? ''
          const key = dedupeKey(raw.name, address)
          if (seen.has(key)) continue
          seen.add(key)
          const wgs: MapPoint = { latitude: raw.point.latitude, longitude: raw.point.longitude }
          const gcj: MapPoint = raw.mapPoint
            ? { latitude: raw.mapPoint.latitude, longitude: raw.mapPoint.longitude }
            : wgs84ToGcj02(wgs)
          merged.push({
            placeId: `amap:poi-${poiIndex++}`,
            name: raw.name,
            address,
            sample: false,
            source: raw.source || '高德地图',
            point: wgs,
            mapPoint: gcj,
          })
        }
      }

      return {
        places: merged,
        center: centerWgs ?? merged[0]?.point ?? null,
        mapAvailable,
      }
    },
    async reverse(point) {
      const row = await http.request<unknown>({
        method: 'GET',
        url: `/api/v1/platform/map/regeo?longitude=${point.longitude}&latitude=${point.latitude}`,
      })
      return toAddress(row)
    },
    buildPreviewUrl({ gcjPoint, zoom, width, height }) {
      const clampedWidth = Math.max(64, Math.min(1024, Math.round(width)))
      const clampedHeight = Math.max(64, Math.min(1024, Math.round(height)))
      const clampedZoom = Math.max(3, Math.min(17, Math.round(zoom)))
      const query = [
        `longitude=${gcjPoint.longitude.toFixed(6)}`,
        `latitude=${gcjPoint.latitude.toFixed(6)}`,
        `zoom=${clampedZoom}`,
        `width=${clampedWidth}`,
        `height=${clampedHeight}`,
      ].join('&')
      return resolvePublicApiUrl(`/api/v1/platform/map/preview?${query}`)
    },
  }
}
