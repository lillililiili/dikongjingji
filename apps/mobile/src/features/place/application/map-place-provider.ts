import type { LocationAttemptResult, MapAddress, MapPlace, MapPoint } from '../domain/map-place'

export interface MapSearchResponse {
  places: MapPlace[]
  /** WGS84 城市中心坐标（后端或高德行政区中心返回时提供） */
  center: MapPoint | null
  mapAvailable: boolean
}

export interface MapPlaceProvider {
  list(city: { code: string }, keyword: string, point: MapPoint | null): Promise<MapPlace[]>
  locate(): Promise<MapPoint | null>
  locateWithReason?(): Promise<LocationAttemptResult>
  // The address of a spot (WGS84), or null when the server has none to give (204).
  reverse(point: MapPoint): Promise<MapAddress | null>
  /** 合并本城常用地点与高德 POI 搜索，并返回地图底图可用状态与城市中心 */
  searchMap?(city: { code: string }, keyword: string, point: MapPoint | null): Promise<MapSearchResponse>
  /** 生成高德静态道路底图预览地址（GCJ-02 中心坐标） */
  buildPreviewUrl?(input: { gcjPoint: MapPoint; zoom: number; width: number; height: number }): Promise<string>
}
