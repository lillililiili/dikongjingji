// A promotion always opens public customer content. Never encode a management URL or credentials.
export const promotionPages = {
  PRODUCT: { path: '/pages/mall/product', id: 'productId', subject: '商品' },
  MERCHANT: { path: '/pages/mall/merchant', id: 'merchantId', subject: '店铺' },
  ACTIVITY: { path: '/pages/activity/detail', id: 'activityId', subject: '活动' },
  VENUE: { path: '/pages/venue/detail', id: 'venueId', subject: '场馆' },
} as const
export type PromotionKind = keyof typeof promotionPages

export function promotionPath(kind: PromotionKind, id: string, city: string): string {
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id) || !/^[A-Z0-9]{4,16}$/.test(city)) {
    throw new Error('请核对页面编号和城市')
  }
  const page = promotionPages[kind]
  return page.path + '?' + page.id + '=' + id + '&cityCode=' + city
}

// A bare path works with the in-app scanner even in an offline demo. A published H5 base
// must match the scanner configuration on both sides. No management origin fallback.
export function promotionPayload(path: string, base?: string): string {
  const parts = /^([^?]+)\?(\w+)=([^&]+)&cityCode=([^&]+)$/.exec(path)
  const key = (Object.keys(promotionPages) as PromotionKind[]).find(k => promotionPages[k].path === parts?.[1])
  if (!key || !parts || promotionPath(key, parts[3]!, parts[4]!) !== path) throw new Error('推广页面无效')
  const root = base?.trim().replace(/\/+$/, '')
  if (!root) return path
  if (!/^https?:\/\/[a-zA-Z0-9.-]+(?::\d{1,5})?(?:\/[a-zA-Z0-9._~%/-]*)?$/.test(root)
    || root.length + 2 + path.length > 600) throw new Error('请核对客户分享地址配置')
  return root + '/#' + path
}

// Each workspace owns its QR dependency. Use integer modules and a four-module quiet zone
// in both renderers, batching adjacent dark pixels for the native canvas bridge.
interface QrCode {
  addData(value: string): void
  make(): void
  getModuleCount(): number
  isDark(row: number, col: number): boolean
}

export function paintQr(code: QrCode, text: string, size: number,
  fill: (x: number, y: number, width: number, height: number) => void): number {
  if (!text || text.length > 600 || /[^\x21-\x7e]/.test(text)) throw new Error('二维码内容无效')
  code.addData(text)
  code.make()
  const n = code.getModuleCount()
  const unit = Math.floor(size / (n + 8))
  if (unit < 2) throw new Error('二维码过密，请缩短分享地址')
  const offset = Math.floor((size - n * unit) / 2)
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n;) {
      if (!code.isDark(row, col)) { col++; continue }
      const start = col
      while (col < n && code.isDark(row, col)) col++
      fill(offset + start * unit, offset + row * unit, (col - start) * unit, unit)
    }
  }
  return offset
}
