import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { toMallProductCard, type ProductPageDto } from '@/features/mall/data/mall-api'
import { mallApi } from '@/features/mall/data/mall-api-client'
import type { MallProductPage, MallProductQuery } from '@/features/mall/domain/mall'
import { ApiRequestError, publicRequest } from '@/shared/http/public-api-request'
import type { ProductInterests } from '../application/product-interests'
import { productInterests } from './product-interests-client'

export interface HomeShelfQuery extends MallProductQuery {
  interests?: ProductInterests | null
}

export async function loadHomeProducts(query: HomeShelfQuery, page: number, size: number): Promise<MallProductPage> {
  const interests = query.interests
  if (query.sort !== 'RECOMMENDED' || !interests) return mallApi.loadProducts(query, page, size)
  const isCurrent = () => productInterests.owner() === interests.owner && productInterests.enabled()
  const token = isCurrent() ? getBookingAuthContext().getAccessToken() : null
  if (!token) return mallApi.loadProducts(query, page, size)
  try {
    const dto = await publicRequest<ProductPageDto>({
      url: '/api/v1/mall/recommendations',
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      data: {
        cityCode: query.cityCode, shelf: query.shelf, page, size,
        viewed: interests.viewed, searched: interests.searched,
        ...(interests.engaged?.length ? { engaged: interests.engaged } : {}),
        ...(interests.skipped?.length ? { skipped: interests.skipped } : {}),
      },
    })
    if (!isCurrent()) return mallApi.loadProducts(query, page, size)
    return { hasMore: dto.hasMore, total: dto.total, items: dto.items.map(toMallProductCard) }
  } catch (error) {
    // The public home feed remains available when a session expires or is not a customer login.
    if (error instanceof ApiRequestError && (error.status === 401 || error.status === 403)) {
      return mallApi.loadProducts(query, page, size)
    }
    throw error
  }
}
