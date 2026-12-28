import { locateWithUni } from '../../place/data/device-location'
import type { MapAddress, MapPoint } from '../../place/domain/map-place'
import { resolveInspectionApiRequestUrl } from '../../inspection/data/service-flow/uni-booking-http-client'
import { publicRequest, type PublicApiHttpClient } from '../../../shared/http/public-api-request'
import { wgs84ToGcj02 } from '../../../shared/map/map-coordinate'

export interface AddressMapPlace {
  key: string
  name: string
  address: string
  source: string
  /** WGS84 坐标（入库与逆地理编码使用） */
  point: MapPoint
  /** GCJ-02 坐标（高德静态底图中心对齐使用） */
  mapPoint: MapPoint
}

export interface AddressMapSearchResult {
  places: AddressMapPlace[]
  /** GCJ-02 底图中心 */
  center: MapPoint | null
  mapAvailable: boolean
}

export interface AddressMapService {
  locate(): Promise<MapPoint | null>
  search(cityCode: string, keyword: string, savedPoint?: MapPoint | null): Promise<AddressMapSearchResult>
  reverse(point: MapPoint): Promise<MapAddress | null>
  buildPreviewUrl(input: {
    gcjPoint: MapPoint
    zoom: number
    width: number
    height: number
  }): Promise<string>
}

/**
 * 常见城市与省会默认中心（WGS84）：当未开启系统定位且后端处于离线无高德 Key 模式时，
 * 地图仍能准确落到所选城市中心并支持拖动标点。
 */
const CITY_CENTERS_WGS84: Readonly<Record<string, MapPoint>> = {
  '110100': { latitude: 39.9042, longitude: 116.4074 }, // 北京市
  '120100': { latitude: 39.0842, longitude: 117.2010 }, // 天津市
  '130100': { latitude: 38.0428, longitude: 114.5149 }, // 石家庄市
  '140100': { latitude: 37.8706, longitude: 112.5489 }, // 太原市
  '150100': { latitude: 40.8426, longitude: 111.7492 }, // 呼和浩特市
  '210100': { latitude: 41.8057, longitude: 123.4315 }, // 沈阳市
  '210200': { latitude: 38.9140, longitude: 121.6147 }, // 大连市
  '220100': { latitude: 43.8171, longitude: 125.3235 }, // 长春市
  '230100': { latitude: 45.8038, longitude: 126.5349 }, // 哈尔滨市
  '310100': { latitude: 31.2304, longitude: 121.4737 }, // 上海市
  '320100': { latitude: 32.0603, longitude: 118.7969 }, // 南京市
  '320200': { latitude: 31.4912, longitude: 120.3119 }, // 无锡市
  '320500': { latitude: 31.2989, longitude: 120.5853 }, // 苏州市
  '330100': { latitude: 30.2741, longitude: 120.1551 }, // 杭州市
  '330200': { latitude: 29.8683, longitude: 121.5440 }, // 宁波市
  '340100': { latitude: 31.8206, longitude: 117.2272 }, // 合肥市
  '350100': { latitude: 26.0745, longitude: 119.2965 }, // 福州市
  '350200': { latitude: 24.4798, longitude: 118.0894 }, // 厦门市
  '360100': { latitude: 28.6820, longitude: 115.8579 }, // 南昌市
  '370100': { latitude: 36.6512, longitude: 117.1201 }, // 济南市
  '370200': { latitude: 36.0671, longitude: 120.3826 }, // 青岛市
  '370300': { latitude: 36.8135, longitude: 118.0550 }, // 淄博市
  '370500': { latitude: 37.4347, longitude: 118.6749 }, // 东营市
  '370600': { latitude: 37.4638, longitude: 121.4479 }, // 烟台市
  '370700': { latitude: 36.7069, longitude: 119.1618 }, // 潍坊市
  '410100': { latitude: 34.7466, longitude: 113.6253 }, // 郑州市
  '420100': { latitude: 30.5928, longitude: 114.3055 }, // 武汉市
  '430100': { latitude: 28.2282, longitude: 112.9388 }, // 长沙市
  '440100': { latitude: 23.1291, longitude: 113.2644 }, // 广州市
  '440300': { latitude: 22.5431, longitude: 114.0579 }, // 深圳市
  '450100': { latitude: 22.8170, longitude: 108.3665 }, // 南宁市
  '460100': { latitude: 20.0440, longitude: 110.1999 }, // 海口市
  '500100': { latitude: 29.5630, longitude: 106.5516 }, // 重庆市
  '510100': { latitude: 30.5728, longitude: 104.0668 }, // 成都市
  '520100': { latitude: 26.6470, longitude: 106.6302 }, // 贵阳市
  '530100': { latitude: 25.0389, longitude: 102.7183 }, // 昆明市
  '540100': { latitude: 29.6525, longitude: 91.1721 },  // 拉萨市
  '610100': { latitude: 34.3416, longitude: 108.9398 }, // 西安市
  '620100': { latitude: 36.0611, longitude: 103.8343 }, // 兰州市
  '630100': { latitude: 36.6171, longitude: 101.7782 }, // 西宁市
  '640100': { latitude: 38.4872, longitude: 106.2309 }, // 银川市
  '650100': { latitude: 43.8256, longitude: 87.6168 },  // 乌鲁木齐市
}

const PROVINCE_CAPITAL_BY_PREFIX: Readonly<Record<string, string>> = {
  '11': '110100', '12': '120100', '13': '130100', '14': '140100', '15': '150100',
  '21': '210100', '22': '220100', '23': '230100', '31': '310100', '32': '320100',
  '33': '330100', '34': '340100', '35': '350100', '36': '360100', '37': '370100',
  '41': '410100', '42': '420100', '43': '430100', '44': '440100', '45': '450100',
  '46': '460100', '50': '500100', '51': '510100', '52': '520100', '53': '530100',
  '54': '540100', '61': '610100', '62': '620100', '63': '630100', '64': '640100',
  '65': '650100',
}

export function defaultCityCenterWgs84(cityCode: string): MapPoint {
  const exact = CITY_CENTERS_WGS84[cityCode]
  if (exact) return { ...exact }
  const capitalCode = PROVINCE_CAPITAL_BY_PREFIX[cityCode.slice(0, 2)]
  if (capitalCode && CITY_CENTERS_WGS84[capitalCode]) {
    return { ...CITY_CENTERS_WGS84[capitalCode] }
  }
  return { ...CITY_CENTERS_WGS84['370500'] }
}

/** GCJ-02 -> WGS84 二阶不动点逆变换（误差 < 0.05 米），用于高德底图平移/点击后的落点反算。 */
export function gcj02ToWgs84(gcj: MapPoint): MapPoint {
  const first = wgs84ToGcj02(gcj)
  const approx = {
    latitude: gcj.latitude * 2 - first.latitude,
    longitude: gcj.longitude * 2 - first.longitude,
  }
  const second = wgs84ToGcj02(approx)
  return {
    latitude: Number((approx.latitude - (second.latitude - gcj.latitude)).toFixed(6)),
    longitude: Number((approx.longitude - (second.longitude - gcj.longitude)).toFixed(6)),
  }
}

/**
 * Web Mercator 像素平移换算：将地图视窗上的像素位移（拖动 dx/dy 或点击偏离中心像素）
 * 转换为新的 GCJ-02 地图中心坐标。
 * - 拖动地图向右 (+dx)、向下 (+dy) 时，中心图钉相对地图向左（西）、向上（北）移动：传入 (-dragX, -dragY)。
 * - 点击地图偏离中心 (+clickOffsetX, +clickOffsetY) 时，新中心移向点击点：传入 (+clickOffsetX, +clickOffsetY)。
 */
export function panMercatorPoint(center: MapPoint, pixelDeltaX: number, pixelDeltaY: number, zoom: number): MapPoint {
  const worldPixels = 256 * 2 ** zoom
  const latRad = (Math.max(-85, Math.min(85, center.latitude)) * Math.PI) / 180
  const nextY = Math.asinh(Math.tan(latRad)) - (pixelDeltaY * 2 * Math.PI) / worldPixels
  const nextLat = (Math.atan(Math.sinh(nextY)) * 180) / Math.PI
  const rawLng = center.longitude + (pixelDeltaX * 360) / worldPixels
  const nextLng = ((((rawLng + 180) % 360) + 360) % 360) - 180
  return {
    latitude: Number(Math.max(-85, Math.min(85, nextLat)).toFixed(6)),
    longitude: Number(nextLng.toFixed(6)),
  }
}

interface SearchApiDto {
  mapAvailable?: boolean
  center?: { longitude: number; latitude: number } | null
  places?: Array<{
    name: string
    address: string
    source?: string
    point: { longitude: number; latitude: number }
    mapPoint?: { longitude: number; latitude: number }
  }>
}

interface LegacyPlaceRow {
  placeId: string
  name: string
  address: string
  latitude: number
  longitude: number
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function toMapAddress(row: unknown): MapAddress | null {
  if (!row || typeof row !== 'object') return null
  const data = row as Record<string, unknown>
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

async function locateDeviceOrBrowser(): Promise<MapPoint | null> {
  // #ifdef H5
  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    const browserPoint = await new Promise<MapPoint | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
        () => resolve(null),
        { timeout: 5500, maximumAge: 30000 },
      )
    }).catch(() => null)
    if (browserPoint) return browserPoint
  }
  // #endif
  return locateWithUni()
}

export function createAddressMapService(http: PublicApiHttpClient): AddressMapService {
  return {
    locate: locateDeviceOrBrowser,

    async search(cityCode, keyword, savedPoint) {
      const cleanCity = cityCode.trim()
      const cleanKeyword = keyword.trim().slice(0, 80)
      if (!/^[0-9]{6}$/.test(cleanCity)) {
        return { places: [], center: null, mapAvailable: false }
      }
      const params = [`cityCode=${encodeURIComponent(cleanCity)}`]
      if (cleanKeyword) params.push(`keyword=${encodeURIComponent(cleanKeyword)}`)
      if (savedPoint) {
        params.push(`longitude=${savedPoint.longitude}`, `latitude=${savedPoint.latitude}`)
      }
      try {
        const dto = await http.request<SearchApiDto>({
          method: 'GET',
          url: `/api/v1/platform/map/search?${params.join('&')}`,
        })
        const places: AddressMapPlace[] = (dto.places ?? []).map((item, index) => {
          const wgs: MapPoint = {
            latitude: item.point.latitude,
            longitude: item.point.longitude,
          }
          const gcj: MapPoint = item.mapPoint
            ? { latitude: item.mapPoint.latitude, longitude: item.mapPoint.longitude }
            : wgs84ToGcj02(wgs)
          return {
            key: `${item.source ?? 'place'}-${index}-${item.name}-${wgs.latitude}-${wgs.longitude}`,
            name: item.name,
            address: item.address ?? '',
            source: item.source ?? '地点',
            point: wgs,
            mapPoint: gcj,
          }
        })
        const center = dto.center
          ? { latitude: dto.center.latitude, longitude: dto.center.longitude }
          : savedPoint
            ? wgs84ToGcj02(savedPoint)
            : places[0]?.mapPoint ?? wgs84ToGcj02(defaultCityCenterWgs84(cleanCity))
        return {
          places,
          center,
          mapAvailable: Boolean(dto.mapAvailable),
        }
      } catch {
        // 兼容尚未重启旧版后端时的已发布常用地点接口。
        const legacyQuery = [`cityCode=${encodeURIComponent(cleanCity)}`]
        if (cleanKeyword) legacyQuery.push(`keyword=${encodeURIComponent(cleanKeyword.slice(0, 40))}`)
        if (savedPoint) {
          legacyQuery.push(`latitude=${savedPoint.latitude}`, `longitude=${savedPoint.longitude}`)
        }
        const rows = await http.request<LegacyPlaceRow[]>({
          method: 'GET',
          url: `/api/v1/platform/map-places?${legacyQuery.join('&')}`,
        }).catch(() => [])
        const places: AddressMapPlace[] = rows.map((row) => {
          const wgs = { latitude: row.latitude, longitude: row.longitude }
          return {
            key: row.placeId,
            name: row.name,
            address: row.address,
            source: '常用地点',
            point: wgs,
            mapPoint: wgs84ToGcj02(wgs),
          }
        })
        const center = savedPoint
          ? wgs84ToGcj02(savedPoint)
          : places[0]?.mapPoint ?? wgs84ToGcj02(defaultCityCenterWgs84(cleanCity))
        return { places, center, mapAvailable: true }
      }
    },

    async reverse(point) {
      try {
        const row = await http.request<unknown>({
          method: 'GET',
          url: `/api/v1/platform/map/regeo?longitude=${point.longitude}&latitude=${point.latitude}`,
        })
        return toMapAddress(row)
      } catch {
        return null
      }
    },

    async buildPreviewUrl({ gcjPoint, zoom, width, height }) {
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
      return resolveInspectionApiRequestUrl(`/api/v1/platform/map/preview?${query}`)
    },
  }
}

export const addressMapService = createAddressMapService({ request: publicRequest })
