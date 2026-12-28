import type { MallProductCard } from '@/features/mall/domain/mall'
import { formatMallCardPrice, formatMallSellers } from '@/features/mall/presentation/shared/mall-format'

// Reuse the first page of the current shelf. Never infer scenes or availability from the title.
export function shopSlides(items: readonly MallProductCard[]) {
  const seen = new Set<string>()
  const slides = []
  for (const item of items) {
    const url = item.coverImage?.url.trim()
    if (!item.productId.trim() || seen.has(item.productId) || !item.name.trim() || !url || !(item.sellerCount > 0)) continue
    const amount = item.price.fromAmountMinor
    if (item.saleMode !== 'INQUIRY' && (amount == null || !Number.isSafeInteger(amount) || amount < 0)) continue
    seen.add(item.productId)
    const price = formatMallCardPrice(item)
    slides.push({
      productId: item.productId, name: item.name, url, sellers: formatMallSellers(item),
      action: item.saleMode === 'INQUIRY' ? '查看询价' : price.amount + price.unit + price.from,
    })
    if (slides.length === 4) break
  }
  return slides
}
