import { wgs84ToGcj02 } from '@/shared/map/map-coordinate'
import type { MapPoint } from '../domain/map-place'

// The sketch map has one fixed scale: one CSS pixel is this many metres on the ground.
export const METRES_PER_PIXEL = 2
const METRES_PER_DEGREE = 111_320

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

/** Web Mercator 像素平移换算：将底图像素位移转换为新的 GCJ-02 中心坐标。 */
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

/**
 * The point under the pin after the map was dragged by (dx, dy) pixels: dragging the map right
 * moves the pin west, dragging it down moves the pin north.
 */
export function movePoint(point: MapPoint, dx: number, dy: number, metresPerPixel = METRES_PER_PIXEL): MapPoint {
  const latitude = point.latitude + (dy * metresPerPixel) / METRES_PER_DEGREE
  const cos = Math.cos((point.latitude * Math.PI) / 180)
  const longitude = point.longitude - (dx * metresPerPixel) / (METRES_PER_DEGREE * Math.max(cos, 0.01))
  return {
    latitude: Math.min(90, Math.max(-90, Number(latitude.toFixed(6)))),
    longitude: Math.min(180, Math.max(-180, Number(longitude.toFixed(6)))),
  }
}

// Straight-line distance in metres (haversine).
export function distanceMetres(a: MapPoint, b: MapPoint): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180
  const dLat = radians(b.latitude - a.latitude)
  const dLng = radians(b.longitude - a.longitude)
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

// "120 米", "2.4 公里", "24 公里"
export function formatDistance(metres: number): string {
  if (metres < 1000) return `${Math.max(10, Math.round(metres / 10) * 10)} 米`
  const km = metres / 1000
  return km < 10 ? `${km.toFixed(1)} 公里` : `${Math.round(km)} 公里`
}

// "37.43470, 118.67490": the pin's place when no address is chosen yet.
export function formatPoint(point: MapPoint): string {
  return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`
}
