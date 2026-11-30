import type { MapAddress, MapPlace, MapPoint } from '../domain/map-place'

export interface MapPlaceProvider {
  list(city: { code: string }, keyword: string, point: MapPoint | null): Promise<MapPlace[]>
  locate(): Promise<MapPoint | null>
  // The address of a spot (WGS84), or null when the server has none to give (204).
  reverse(point: MapPoint): Promise<MapAddress | null>
}
