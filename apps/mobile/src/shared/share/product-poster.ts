import qrcode from 'qrcode-generator'
import { paintQr, promotionPayload } from '../../../../../packages/promotion-qr'
import { APP_NAME } from '../app-brand'
import type { ShareTarget } from './share-link'

export const WIDTH = 900
const MAX_PHOTO = WIDTH - 96
const BODY = 708
export const HEIGHT = BODY + MAX_PHOTO
export const CANVAS_ID = 'product-share-artwork'
type Surface = Pick<UniApp.CanvasContext, 'fillStyle' | 'font' | 'fillRect' | 'fillText'>
type Cover = { width: number; height: number; draw: (x: number, y: number, w: number, h: number) => void }

export function posterLines(value: string, units: number, limit = 1): string[] {
  const lines: string[] = []
  let line = ''
  let used = 0
  for (const ch of Array.from(value.replace(/\s+/g, ' ').trim())) {
    const cost = /[ -~]/.test(ch) ? 0.65 : 1
    if (used + cost > units) {
      if (lines.length + 1 === limit) return [...lines, Array.from(line).slice(0, -1).join('') + '…']
      lines.push(line)
      line = ''
      used = 0
    }
    line += ch
    used += cost
  }
  if (line) lines.push(line)
  return lines
}

function coverHeight(width: number, height: number) {
  return Math.min(MAX_PHOTO, Math.round(MAX_PHOTO * height / width))
}

export function drawPoster(ctx: Surface, target: ShareTarget, subtitle: string | null, cover?: Cover) {
  const link = promotionPayload(target.path, import.meta.env.VITE_SHARE_BASE_URL)
  const photoHeight = cover ? coverHeight(cover.width, cover.height) : 0
  const top = 112 + photoHeight
  const height = BODY + photoHeight
  function rect(color: string, x: number, y: number, width: number, h: number) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, width, h)
  }
  function label(text: string, x: number, y: number, size: number, color: string, bold = false, width = 804) {
    ctx.font = (bold ? 'bold ' : '') + size + 'px sans-serif'
    ctx.fillStyle = color
    ctx.fillText(text, x, y, width)
  }

  const ink = '#1e2c44'
  const orange = '#f56200'
  const gray = '#53647b'
  rect('#ffffff', 0, 0, WIDTH, height)
  rect(orange, 0, 0, WIDTH, 10)
  label(APP_NAME, 48, 78, 46, ink, true)
  rect(orange, 258, 38, 6, 44)
  label('商品分享', 290, 74, 32, gray)
  if (target.productMode) label(target.productMode, 782, 74, 32, orange, true)

  if (cover) {
    const scale = Math.min(MAX_PHOTO / cover.width, MAX_PHOTO / cover.height)
    const width = Math.round(cover.width * scale)
    const h = Math.round(cover.height * scale)
    cover.draw(Math.round((WIDTH - width) / 2), 112, width, h)
  }

  const title = posterLines(target.title, 15, 2)
  title.forEach((line, index) => label(line, 48, top + 82 + index * 66, 52, ink, true))
  if (subtitle) label(subtitle, 48, top + 101 + title.length * 66, 44, '#da5000', true)
  rect('#e3e8ef', 48, top + 274, 804, 2)
  if (target.owner) label(posterLines(target.owner, 15)[0] || '', 48, top + 350, 31, gray, false, 462)
  label(`打开${APP_NAME} App`, 48, top + 425, 40, ink, true, 472)
  label('首页扫一扫查看商品', 48, top + 483, 36, ink)
  label('价格及供给以商品页为准', 48, top + 549, 27, gray)
  ctx.fillStyle = '#101827'
  paintQr(qrcode(0, 'M'), link, 312, (x, y, w, h) => ctx.fillRect(556 + x, top + 278 + y, w, h))
  return height
}

function timeout<T>(task: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('生成图片超时')), ms)
    task.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

export interface PosterResult { src: string; hasCover: boolean; height: number }

export async function createPoster(target: ShareTarget, subtitle: string | null, component: object): Promise<PosterResult> {
  // #ifdef H5
  return browserPoster(target, subtitle)
  // #endif
  // #ifndef H5
  return nativePoster(target, subtitle, component)
  // #endif
}

// #ifdef H5
async function browserPoster(target: ShareTarget, subtitle: string | null): Promise<PosterResult> {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = BODY
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('浏览器无法生成图片')
  function exportPng(context: CanvasRenderingContext2D) {
    if (context.getImageData(0, 0, 1, 1).data[3] !== 255) throw new Error('画布不可用')
    const png = context.canvas.toDataURL('image/png')
    if (!png.startsWith('data:image/png;')) throw new Error('无法导出海报')
    return png
  }
  if (target.imageUrl) {
    const photo = new Image()
    photo.crossOrigin = 'anonymous'
    try {
      photo.src = target.imageUrl
      await timeout(photo.decode(), 8000)
      canvas.height = BODY + coverHeight(photo.naturalWidth, photo.naturalHeight)
      drawPoster(ctx as Surface, target, subtitle, {
        width: photo.naturalWidth, height: photo.naturalHeight,
        draw: (x, y, w, h) => ctx.drawImage(photo, x, y, w, h),
      })
      return { src: exportPng(ctx), hasCover: true, height: canvas.height }
    } catch {
      // A cross-origin image without CORS may be displayable yet not exportable.
      canvas.height = BODY
    }
  }
  drawPoster(ctx as Surface, target, subtitle)
  return { src: exportPng(ctx), hasCover: false, height: canvas.height }
}
// #endif

// #ifndef H5
export async function nativePoster(target: ShareTarget, subtitle: string | null, component: object): Promise<PosterResult> {
  const context = uni.createCanvasContext(CANVAS_ID, component)
  const photoInfo = target.imageUrl ? await timeout(new Promise<UniApp.GetImageInfoSuccessData>((resolve, reject) => {
    uni.getImageInfo({ src: target.imageUrl!, success: resolve, fail: reject })
  }), 8000).catch(() => null) : null
  const image = photoInfo && photoInfo.width && photoInfo.height && photoInfo.path ? photoInfo : null
  const resultHeight = drawPoster(context, target, subtitle, image ? {
    width: image.width, height: image.height,
    draw: (x, y, w, h) => context.drawImage(image.path, x, y, w, h),
  } : undefined)
  const src = await timeout(new Promise<string>((resolve, reject) => {
    context.draw(false, () => {
      uni.canvasToTempFilePath({
        canvasId: CANVAS_ID, width: WIDTH, height: resultHeight, destWidth: WIDTH, destHeight: resultHeight,
        fileType: 'png', success: res => resolve(res.tempFilePath), fail: reject,
      }, component)
    })
  }), 10000)
  if (!src) throw new Error('没有生成海报')
  return { src, hasCover: !!image, height: resultHeight }
}
// #endif

export function savePoster(src: string, name: string): Promise<void> {
  // #ifdef H5
  const anchor = document.createElement('a')
  anchor.download = (name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 54) || '商品') + '-分享海报.png'
  anchor.href = src
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  return Promise.resolve()
  // #endif
  // #ifndef H5
  return saveNativePoster(src)
  // #endif
}

// #ifndef H5
export function saveNativePoster(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    uni.saveImageToPhotosAlbum({ filePath: src, success: () => resolve(), fail: reject })
  })
}
// #endif
