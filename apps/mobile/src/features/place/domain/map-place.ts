// 地图选点 (board MapPick). Coordinates are WGS84 (SRID 4326), as the server stores them.
export interface MapPoint {
  latitude: number
  longitude: number
}

export interface MapPlace {
  placeId: string
  name: string
  address: string
  point: MapPoint
  /** GCJ-02 绘图坐标（与高德静态底图对齐；缺省时由客户端按 WGS84 换算） */
  mapPoint?: MapPoint
  /** 地点来源说明（如“常用地点”“高德地图”） */
  source?: string
  // Supplied by the database for development examples.
  sample: boolean
}

export type LocationFailReason =
  | 'permission_denied'
  | 'insecure_context'
  | 'position_unavailable'
  | 'timeout'
  | 'unsupported'

export type LocationAttemptResult =
  | { ok: true; point: MapPoint }
  | { ok: false; reason: LocationFailReason }

// The address of a dropped pin, from the server's reverse geocoding (the provider is behind the
// server; cityCode only when the city is in the platform directory).
export interface MapAddress {
  formattedAddress: string
  cityCode: string | null
  province: string | null
  city: string | null
  district: string | null
  street: string | null
}

// What the picker hands back to the form that opened it.
export interface PickedPlace {
  name: string
  address: string
  point: MapPoint | null
}

// Who opened the picker: the two forms with a 地图选点 (boards InspBooking, Demand).
export type MapPickPurpose = 'INSPECTION' | 'DEMAND'

export const MAP_PICK_TITLES: Record<MapPickPurpose, string> = {
  INSPECTION: '选择巡检地点',
  DEMAND: '选择服务地点',
}

// Board MapPick, the 巡检地点 frame.
export const MAP_PICK_TIPS: Record<MapPickPurpose, string> = {
  INSPECTION: '选中的位置将填入预约页的巡检地点',
  DEMAND: '',
}

export const MAP_ADDRESS_MAX = 120
