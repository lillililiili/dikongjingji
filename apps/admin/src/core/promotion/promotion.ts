import qrcode from 'qrcode-generator'
import { paintQr, promotionPath, promotionPayload, promotionPages, type PromotionKind } from '../../../../../packages/promotion-qr'
import { http } from '@/core/http'
import { ApiRequestError } from '@/core/http/api-error'

export interface City { code: string; name: string }
export interface Supply {
  skus: { skuId: string; status: string }[]
  offers: { skuId: string; status: string; cityCode: string | null; cityName: string | null }[]
}

export interface Promotion {
  kind: PromotionKind
  id: string
  name: string
  cityCode?: string | null
  cityName?: string | null
  loadSupply?: () => Promise<Supply>
}

export function productCities(detail: Supply) {
  const skus = new Set(detail.skus.filter(s => s.status === 'ACTIVE').map(s => s.skuId))
  const unique = new Map<string, City>()
  let nationwide = false
  for (const offer of detail.offers) {
    if (offer.status !== 'ACTIVE' || !skus.has(offer.skuId)) continue
    if (offer.cityCode === null) nationwide = true
    else if (offer.cityCode) unique.set(offer.cityCode, { code: offer.cityCode, name: offer.cityName || offer.cityCode })
  }
  return { nationwide, cities: [...unique.values()] }
}

const endpoints = {
  PRODUCT: 'mall/products', MERCHANT: 'mall/merchants', ACTIVITY: 'activities', VENUE: 'venues',
}

// Check the same public page the customer will see, including qualification and city restrictions.
export async function checkDestination(target: Promotion, cityCode: string, signal: AbortSignal) {
  const path = promotionPath(target.kind, target.id, cityCode)
  const url = '/api/v1/' + endpoints[target.kind] + '/' + target.id
  const page = await http.get<Record<string, unknown>>(url, { cityCode }, signal)
  if (page?.[promotionPages[target.kind].id] !== target.id
    || (target.kind === 'PRODUCT' && (!Array.isArray(page.offers) || !page.offers.length))) {
    throw new Error('当前城市没有可公开访问的页面，请核对上架状态和城市。')
  }
  return promotionPayload(path, import.meta.env.VITE_SHARE_BASE_URL)
}

export function promotionError(error: unknown) {
  if (error instanceof ApiRequestError) {
    if ([403, 404, 410].includes(error.status)) return '该页面暂未对外开放，请核对上线状态、资质和城市。'
    return '未能核实客户页面，请重试。'
  }
  return error instanceof Error && /^(请核对|当前城市)/.test(error.message) ? error.message : '二维码生成失败，请重试。'
}

export function promotionImage(text: string) {
  if (!text) throw new Error('缺少二维码内容')
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法绘图')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 1024, 1024)
  ctx.fillStyle = '#101827'
  const offset = paintQr(qrcode(0, 'M'), text, 1024, (x, y, w, h) => ctx.fillRect(x, y, w, h))
  // A lost canvas can still export a valid, fully transparent PNG. Check the first finder square.
  const pixel = ctx.getImageData(offset, offset, 1, 1).data
  if (pixel[3] !== 255 || pixel[0] !== 16) throw new Error('无法导出图片')
  const png = canvas.toDataURL('image/png')
  if (!png.startsWith('data:image/png;')) throw new Error('无法导出图片')
  return png
}

export function promotionFilename(target: Promotion, city: string) {
  const name = target.name.replace(/[^\p{L}\p{N}·_-]+/gu, '_').slice(0, 48)
  return (name || target.id) + '-' + city + '-' + promotionPages[target.kind].subject + '二维码.png'
}
