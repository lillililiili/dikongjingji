import type { PublicApiHttpClient } from '@/shared/http/public-api-request'
import type { MapPlaceProvider } from '../application/map-place-provider'
import type { MapAddress, MapPlace, MapPoint } from '../domain/map-place'
import { locateWithUni } from './device-location'

type PlaceRow = Omit<MapPlace, 'point'> & MapPoint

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

export function createMapPlaceProvider(http: PublicApiHttpClient): MapPlaceProvider {
  return {
    locate: locateWithUni,
    async list(city, keyword, point) {
      const query = [`cityCode=${encodeURIComponent(city.code)}`]
      if (keyword) query.push(`keyword=${encodeURIComponent(keyword)}`)
      if (point) query.push(`latitude=${point.latitude}`, `longitude=${point.longitude}`)
      const rows = await http.request<PlaceRow[]>({ method: 'GET', url: `/api/v1/platform/map-places?${query.join('&')}` })
      return rows.map(({ placeId, name, address, latitude, longitude, sample }) => ({
        placeId, name, address, sample, point: { latitude, longitude },
      }))
    },
    async reverse(point) {
      const row = await http.request<unknown>({
        method: 'GET',
        url: `/api/v1/platform/map/regeo?longitude=${point.longitude}&latitude=${point.latitude}`,
      })
      return toAddress(row)
    },
  }
}
