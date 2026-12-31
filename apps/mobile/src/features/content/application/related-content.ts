import type { ContentApi } from '../data/content-api'
import type { ContentArticleCard, ContentRefType } from '../domain/content'
import { buildContentArticleUrl, buildContentVideoUrl } from '../navigation/content-routes'

import { CONTENT_KIND_LABELS, articleCoverTone, newsLabel, type Tone } from './content-view'

// 商品页请求图文和作品。其他引用方继续走只含图文的默认接口。

export const RELATED_CONTENT_LIMIT = 3

export interface RelatedContentRow {
  articleId: string
  video?: boolean
  kindLine: string
  title: string
  // Missing covers use the content type’s tint.
  image: { url: string; alt: string; cutout: boolean } | null
  tone: Tone
}

export function toRelatedContentRows(
  cards: readonly ContentArticleCard[],
): RelatedContentRow[] {
  return cards.map((card) => {
    const marks = [card.kind === 'VIDEO' ? CONTENT_KIND_LABELS.VIDEO : newsLabel(card.newsCategory)]
    if (card.sponsored) marks.push('广告')
    if (card.sample) marks.push('示例')
    const image = card.coverImage
      ? { url: card.coverImage.url, alt: card.coverImage.alt, cutout: false }
      : null
    return {
      articleId: card.articleId,
      video: card.kind === 'VIDEO',
      kindLine: marks.join(' · '),
      title: card.title,
      image,
      tone: articleCoverTone(card),
    }
  })
}

export function relatedContentArticleUrl(row: Pick<RelatedContentRow, 'articleId' | 'video'>, cityCode: string): string {
  return row.video ? buildContentVideoUrl(row.articleId, cityCode) : buildContentArticleUrl(row.articleId, cityCode)
}

/** 空结果不占位，读取失败由独立模块提供重试，不影响商品主流程。 */
export async function loadRelatedContentRows(
  api: Pick<ContentApi, 'loadRelated'>,
  refType: ContentRefType,
  refId: string,
  cityCode: string,
): Promise<RelatedContentRow[]> {
  if (!refId || !cityCode) return []
  const cards = await api.loadRelated(refType, refId, cityCode, RELATED_CONTENT_LIMIT, refType === 'PRODUCT')
  return toRelatedContentRows(cards)
}
