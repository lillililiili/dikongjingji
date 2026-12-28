import type { ContentApi } from '../data/content-api'
import type { ContentArticleCard, ContentRefType } from '../domain/content'
import { buildContentArticleUrl, buildContentVideoUrl } from '../navigation/content-routes'

import { CONTENT_KIND_LABELS, articleCoverTone, type Tone } from './content-view'

export const RELATED_CONTENT_LIMIT = 3

export interface RelatedContentRow {
  articleId: string
  video?: boolean
  // "知识", "知识 · 广告 · 示例": the kind in the board's small blue line, then what the
  // discover page marks on the same card.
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
    const marks = [CONTENT_KIND_LABELS[card.kind]]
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
  if (row.video) return buildContentVideoUrl(row.articleId, cityCode)
  return buildContentArticleUrl(row.articleId, cityCode)
}

/**
 * Reads the rows for an object. Any failure leaves the block out: it is an extra, the page works
 * without it.
 */
export async function loadRelatedContentRows(
  api: Pick<ContentApi, 'loadRelated'>,
  refType: ContentRefType,
  refId: string,
  cityCode: string,
): Promise<RelatedContentRow[]> {
  if (!refId || !cityCode) return []
  try {
    return toRelatedContentRows(await api.loadRelated(refType, refId, cityCode, RELATED_CONTENT_LIMIT))
  } catch {
    return []
  }
}
