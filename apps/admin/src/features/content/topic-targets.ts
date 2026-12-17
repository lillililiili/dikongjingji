import { http } from '@/core/http'
import { ApiRequestError } from '@/core/http/api-error'
import type { Page } from '@/core/ui/use-paged-list'
import { ACTIVITY_TYPE_OPTIONS, createActivityApi, labelOf } from '@/features/activity/activity-api'
import { categoryLabel, createCatalogApi, type MallCategory } from '@/features/catalog/catalog-api'
import { createVenueApi } from '@/features/venue/venue-api'

import { createContentOpsApi, type ArticleKind } from './content-api'
import { ARTICLE_KIND_LABELS, type TopicSelection } from './content-rules'

export type TopicKind = 'ACTIVITY' | 'VENUE' | 'ARTICLE' | 'PRODUCT'
export interface TopicOption { id: string, name: string, detail: string }
type Merchant = NonNullable<TopicSelection['merchant']>
export interface TopicDetail { name: string, unavailable?: boolean, merchants?: Merchant[] }
interface ArticleCard { articleId: string, title: string, kind: ArticleKind | 'VIDEO', author: { name: string } }
interface ProductCard { productId: string, name: string, category: MallCategory, sellerCount: number }

const activities = createActivityApi(http)
const venues = createVenueApi(http)
const catalog = createCatalogApi(http)
const content = createContentOpsApi(http)

export async function searchTopicTargets(kind: TopicKind, cityCode: string, keyword: string, page: number):
  Promise<{ items: TopicOption[], hasMore: boolean }> {
  const size = 20
  switch (kind) {
    case 'ACTIVITY': {
      const result = await activities.list({ keyword, cityCode, type: '', status: 'PUBLISHED' }, page, size)
      return {
        hasMore: result.hasMore,
        items: result.items.map(a => ({
          id: a.activityId, name: a.title,
          detail: [labelOf(ACTIVITY_TYPE_OPTIONS, a.type), a.organizer.name].filter(Boolean).join(' · '),
        })),
      }
    }
    case 'VENUE': {
      const result = await venues.list({ keyword, cityCode, status: 'PUBLISHED' }, page, size)
      return {
        hasMore: result.hasMore,
        items: result.items.map(v => ({ id: v.venueId, name: v.name, detail: v.operatorName })),
      }
    }
    case 'ARTICLE': {
      // 分开查案例与知识，包含全国知识，避免推荐流的视频占满一页。
      const pages = await Promise.all(['CASE', 'KNOWLEDGE'].map(channel =>
        http.get<Page<ArticleCard>>('/api/v1/content/feed', { cityCode, channel, keyword, page, size })))
      return {
        hasMore: pages.some(p => p.hasMore),
        items: pages.flatMap(p => p.items).flatMap(a => a.kind === 'VIDEO' ? [] : [{
          id: a.articleId, name: a.title, detail: `${ARTICLE_KIND_LABELS[a.kind]} · ${a.author.name}`,
        }]),
      }
    }
    case 'PRODUCT': {
      const result = await http.get<Page<ProductCard>>('/api/v1/mall/products', { cityCode, keyword, page, size })
      return {
        hasMore: result.hasMore,
        items: result.items.map(p => ({
          id: p.productId, name: p.name, detail: `${categoryLabel(p.category)} · ${p.sellerCount} 家在售`,
        })),
      }
    }
  }
}

// 专题只存关联编号。先按 App 的城市可见性读取，失效后尝试从运营详情还原原名。
export async function readTopicTarget(kind: TopicKind, cityCode: string, id: string): Promise<TopicDetail> {
  const key = encodeURIComponent(id)
  try {
    switch (kind) {
      case 'ACTIVITY':
        return { name: (await http.get<{ title: string }>(`/api/v1/activities/${key}`, { cityCode })).title }
      case 'VENUE':
        return { name: (await http.get<{ name: string }>(`/api/v1/venues/${key}`, { cityCode })).name }
      case 'ARTICLE':
        return { name: (await http.get<{ title: string }>(`/api/v1/content/articles/${key}`, { cityCode })).title }
      case 'PRODUCT': {
        const product = await http.get<{ name: string, offers: Array<{ merchant: Merchant }> }>(
          `/api/v1/mall/products/${key}`, { cityCode })
        const merchants = new Map(product.offers.map(({ merchant }) => [merchant.organizationId, merchant]))
        return { name: product.name, merchants: [...merchants.values()] }
      }
    }
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 404) throw error
  }
  try {
    const name = await ({
      ACTIVITY: async () => (await activities.detail(id)).title,
      VENUE: async () => (await venues.get(id)).name,
      ARTICLE: async () => (await content.article(id)).title,
      PRODUCT: async () => (await catalog.detail(id)).product.name,
    })[kind]()
    return { name, unavailable: true }
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 404) throw error
    return { name: '原记录不存在', unavailable: true }
  }
}
