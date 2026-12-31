import { buildActivityDetailUrl } from '../../activity/navigation/activity-routes'
import { buildVenueDetailUrl } from '../../experience/navigation/experience-routes'
import { buildInspectionDetailUrl } from '../../inspection/navigation/inspection-routes'
import { MALL_PREVIEW_ENABLED } from '../../mall/application/mall-preview'
import { buildMallMerchantUrl, buildMallProductUrl } from '../../mall/navigation/mall-routes'
import { buildProServiceDetailUrl, buildProviderPageUrl } from '../../proservice/navigation/proservice-routes'

import type { ContentAuthor, ContentRefType, ContentVideo, ContentVideoFeed } from '../domain/content'

export const CONTENT_ARTICLE_PATH = '/pages/content/article'
// 1.2.0: a video's detail (board ContentVideo) and the vertical stream (board VideoFeed).
export const CONTENT_VIDEO_PATH = '/pages/content/video'
export const CONTENT_VIDEO_AUTHOR_PATH = '/pages/content/author'
export const CONTENT_VIDEO_FEED_PATH = '/pages/content/video-feed'

// Only the stable id and the city travel; the page reads the article again.
export function buildContentArticleUrl(articleId: string, cityCode: string): string {
  return `${CONTENT_ARTICLE_PATH}?articleId=${encodeURIComponent(articleId)}&cityCode=${encodeURIComponent(cityCode)}`
}

export function buildPersonalAuthorUrl(articleId: string, cityCode: string): string {
  return CONTENT_VIDEO_AUTHOR_PATH + '?articleId=' + encodeURIComponent(articleId) + '&cityCode=' + encodeURIComponent(cityCode)
}

export function buildContentVideoUrl(videoId: string, cityCode: string): string {
  return `${CONTENT_VIDEO_PATH}?videoId=${encodeURIComponent(videoId)}&cityCode=${encodeURIComponent(cityCode)}`
}

/** The stream in a city, starting at the tapped video when there is one. 推荐 is the default. */
export function buildContentVideoFeedUrl(
  cityCode: string,
  startVideoId: string | null = null,
  feed: ContentVideoFeed = 'RECOMMEND',
): string {
  const parts = [`cityCode=${encodeURIComponent(cityCode)}`]
  if (startVideoId) parts.push(`videoId=${encodeURIComponent(startVideoId)}`)
  if (feed === 'FOLLOWING') parts.push('feed=FOLLOWING')
  return `${CONTENT_VIDEO_FEED_PATH}?${parts.join('&')}`
}

function read(query: Record<string, unknown> | undefined, key: string): string {
  const value = query?.[key]
  if (typeof value !== 'string') return ''
  // H5 hands the query over decoded; an App deep link may still carry %-escapes.
  try {
    return decodeURIComponent(value).trim()
  } catch {
    return value.trim()
  }
}

export function parseContentArticleTarget(query: Record<string, unknown> | undefined) {
  return { articleId: read(query, 'articleId'), cityCode: read(query, 'cityCode') }
}

export function parseContentVideoTarget(query: Record<string, unknown> | undefined) {
  return { videoId: read(query, 'videoId'), cityCode: read(query, 'cityCode') }
}

export function parseContentVideoFeedTarget(query: Record<string, unknown> | undefined): {
  cityCode: string
  startVideoId: string | null
  feed: ContentVideoFeed
} {
  return {
    cityCode: read(query, 'cityCode'),
    startVideoId: read(query, 'videoId') || null,
    feed: read(query, 'feed') === 'FOLLOWING' ? 'FOLLOWING' : 'RECOMMEND',
  }
}

/**
 * The real page of something an article mentions (内容中提到), by its type and stable id, in the
 * city the article is read in. These are the routes the modules already have.
 */
export function contentRefTargetUrl(ref: { type: ContentRefType; refId: string }, cityCode: string): string {
  switch (ref.type) {
    case 'INSPECTION_SERVICE': return buildInspectionDetailUrl(ref.refId, cityCode)
    case 'PRO_SERVICE': return buildProServiceDetailUrl(ref.refId, cityCode)
    case 'PRODUCT': return buildMallProductUrl(ref.refId, cityCode)
    case 'ACTIVITY': return buildActivityDetailUrl(ref.refId, cityCode)
    case 'VENUE': return buildVenueDetailUrl(ref.refId, cityCode)
  }
}

/**
 * Where 主页 leads for an author: a provider opens its provider page, a merchant opens its
 * merchant page when the mall switch is open, and the platform shows no 主页.
 */
export type ContentAuthorHome =
  | { kind: 'PAGE'; url: string }
  | { kind: 'NOTICE'; message: string }
  | { kind: 'NONE' }

export function videoAuthorHome(video: Pick<ContentVideo, 'videoId' | 'author'>, cityCode: string): ContentAuthorHome {
  if (video.author.kind !== 'USER') return contentAuthorHome(video.author, cityCode)
  // 打码名不唯一，只传公开的入口视频，由服务端核对可见性和作者归属。
  return {
    kind: 'PAGE',
    url: `${CONTENT_VIDEO_AUTHOR_PATH}?videoId=${encodeURIComponent(video.videoId)}&cityCode=${encodeURIComponent(cityCode)}`,
  }
}

export function contentAuthorHome(
  author: ContentAuthor,
  cityCode: string,
  mallEnabled: boolean = MALL_PREVIEW_ENABLED,
): ContentAuthorHome {
  if (author.kind === 'PROVIDER' && author.organizationId) {
    return { kind: 'PAGE', url: buildProviderPageUrl(author.organizationId, cityCode) }
  }
  if (author.kind === 'MERCHANT' && author.organizationId) {
    return mallEnabled
      ? { kind: 'PAGE', url: buildMallMerchantUrl(author.organizationId, cityCode) }
      : { kind: 'NONE' }
  }
  return { kind: 'NONE' }
}
