import { toMallProductCard, type ProductCardDto } from '@/features/mall/data/mall-api'
import { MALL_CATEGORIES, type MallProductCard } from '@/features/mall/domain/mall'
import { rewriteDemoMedia } from '@/shared/http/media-url'
import { resolvePublicApiUrl } from '@/shared/http/public-api-request'

export interface PhotoMatches {
  same: MallProductCard[]
  similar: MallProductCard[]
}

export class PhotoSearchFailure extends Error {
  constructor(readonly status: number) { super('商品识别失败') }
}

function toCard(item: ProductCardDto): MallProductCard {
  if (!item?.productId || !item.name || !MALL_CATEGORIES.includes(item.category)
    || !item.price || !(item.price.fromAmountMinor === null || Number.isFinite(item.price.fromAmountMinor))) {
    throw new PhotoSearchFailure(502)
  }
  return toMallProductCard(item)
}

function readMatches(data: string, url: string): PhotoMatches {
  const body = rewriteDemoMedia<{ same: ProductCardDto[]; similar: ProductCardDto[] }>(
    typeof data === 'string' ? JSON.parse(data) : data, url,
  )
  if (!Array.isArray(body?.same) || !Array.isArray(body?.similar)) throw new PhotoSearchFailure(502)
  return { same: body.same.map(toCard), similar: body.similar.map(toCard) }
}

// 只提交当前选定的一张图片，不附带登录凭据。接口地址解析期间也可以取消。
export function searchProductImage(filePath: string, cityCode: string) {
  let task: UniApp.UploadTask | undefined
  let cancelled = false
  const result = resolvePublicApiUrl(`/api/v1/mall/image-search?cityCode=${encodeURIComponent(cityCode)}`)
    .then((url) => new Promise<PhotoMatches>((resolve, reject) => {
      if (cancelled) { reject(new PhotoSearchFailure(0)); return }
      task = uni.uploadFile({
        url, name: 'file', filePath, timeout: 45000,
        success({ statusCode, data }) {
          if (statusCode !== 200) { reject(new PhotoSearchFailure(statusCode)); return }
          try {
            resolve(readMatches(data, url))
          } catch {
            reject(new PhotoSearchFailure(502))
          }
        },
        fail: () => reject(new PhotoSearchFailure(0)),
      })
    }))
  return { result, abort() { cancelled = true; task?.abort() } }
}
