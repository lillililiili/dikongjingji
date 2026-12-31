import type { MallProductDetail } from '../domain/mall'

export function productPictures(product: Pick<MallProductDetail, 'coverImage' | 'gallery'> | null): string[] {
  if (!product) return []
  const urls = [product.coverImage?.url, ...(product.gallery ?? []).map(image => image.url)]
  return [...new Set(urls.filter((url): url is string => Boolean(url)))]
}
