import { businessImage, resolveBusinessMediaUrl } from '../../../shared/http/business-media'
import type { PublicApiHttpClient } from '@/shared/http/public-api-request'

import type {
  ContentArticle,
  ContentArticleCard,
  ContentArticleKind,
  ContentAuthor,
  ContentAuthorKind,
  ContentBlock,
  ContentBlockImage,
  ContentBlockType,
  ContentFeedChannel,
  ContentFeedPage,
  ContentImage,
  ContentRef,
  ContentRefType,
  ContentVideoOrientation,
  ContentVideoSummary,
} from '../domain/content'

interface MediaDto {
  url: string
  alt: string
}

export interface AuthorDto {
  kind: ContentAuthorKind
  organizationId: string | null
  name: string
  avatarUrl?: string | null
  bio?: string | null
}

interface VideoSummaryDto {
  durationSeconds: number
  orientation: ContentVideoOrientation
}

interface ArticleCardDto {
  newsCategory?: string | null
  newsSource?: string | null
  likeCount?: number
  articleId: string
  kind: ContentArticleKind | 'CASE'
  title: string
  author: AuthorDto
  // 1.2.0; older answers (and test stubs) leave it out.
  video?: VideoSummaryDto | null
  sponsored: boolean
  cityCode: string | null
  coverImage: MediaDto | null
  sample: boolean
  publishedAt: string
}

interface FeedDto {
  channel: ContentFeedChannel
  cityCode: string
  page: number
  size: number
  total: number
  hasMore: boolean
  items: ArticleCardDto[]
}

interface BlockImageDto {
  url: string | null
  alt: string
  caption: string | null
}

interface BlockDto {
  type: ContentBlockType
  text: string | null
  items: Array<{ title: string; text: string | null }>
  // 1.3.0; older answers (and test stubs) leave it out.
  image?: BlockImageDto | null
}

interface ArticleDto extends ArticleCardDto {
  blocks: BlockDto[]
  refs: Array<{ type: ContentRefType; refId: string; title: string }>
}

interface RelatedDto {
  refType: ContentRefType
  refId: string
  items: ArticleCardDto[]
}

export interface NewsFilter {
  newsCategory?: string
  spotlight?: 'LIVE' | 'PREVIEW'
}

export interface ContentApi {
  loadAuthorVideos(videoId: string, cityCode: string, page: number, size: number): Promise<ContentFeedPage>
  loadFeed(channel: ContentFeedChannel, cityCode: string, page: number, size: number,
    keyword?: string, leadArticleId?: string, filter?: NewsFilter): Promise<ContentFeedPage>
  loadArticle(articleId: string, cityCode: string): Promise<ContentArticle>
  // 1.1.0 (R6-3): the articles that mention an object, newest first.
  loadRelated(refType: ContentRefType, refId: string, cityCode: string, limit: number, includeVideos?: boolean): Promise<ContentArticleCard[]>
}

const BLOCK_TYPES: readonly ContentBlockType[] = ['PARAGRAPH', 'HEADING', 'FACTS', 'STEPS', 'LIST', 'TIP', 'NOTICE', 'IMAGE']
const REF_TYPES: readonly ContentRefType[] = ['INSPECTION_SERVICE', 'PRO_SERVICE', 'PRODUCT', 'ACTIVITY', 'VENUE']

// The server only hands out HTTPS pictures; this keeps a bad row away from an <image> anyway.
export function toImage(media: MediaDto | null): ContentImage | null {
  return businessImage(media)
}

const ORIENTATIONS: readonly ContentVideoOrientation[] = ['PORTRAIT', 'LANDSCAPE']

// A video card without a usable duration or shape has nothing to badge; the card still opens.
export function toVideoSummary(dto: VideoSummaryDto | null | undefined): ContentVideoSummary | null {
  if (!dto || !Number.isInteger(dto.durationSeconds) || dto.durationSeconds < 1) return null
  return {
    durationSeconds: dto.durationSeconds,
    orientation: ORIENTATIONS.includes(dto.orientation) ? dto.orientation : 'PORTRAIT',
  }
}

export function toAuthor(dto: AuthorDto): ContentAuthor {
  // A provider or merchant without its organization cannot open a page or a conversation.
  const organizationId = dto.kind === 'PLATFORM' || dto.kind === 'USER' ? null : dto.organizationId?.trim() || null
  const author: ContentAuthor = { kind: dto.kind, organizationId, name: dto.name.trim() }
  if (dto.kind === 'USER') {
    const avatarUrl = resolveBusinessMediaUrl(dto.avatarUrl)
    const bio = dto.bio?.trim()
    if (avatarUrl) author.avatarUrl = avatarUrl
    if (bio) author.bio = bio
  }
  return author
}

export function toContentArticleCard(dto: ArticleCardDto): ContentArticleCard {
  return {
    articleId: dto.articleId,
    kind: dto.kind === 'CASE' ? 'KNOWLEDGE' : dto.kind,
    title: dto.title,
    author: toAuthor(dto.author),
    video: dto.kind === 'VIDEO' ? toVideoSummary(dto.video) : null,
    // Merchants' content is always an advertisement, whatever a row says.
    sponsored: dto.sponsored || dto.author.kind === 'MERCHANT',
    cityCode: dto.cityCode?.trim() || null,
    coverImage: toImage(dto.coverImage),
    sample: dto.sample,
    publishedAt: dto.publishedAt,
    ...(dto.newsCategory ? { newsCategory: dto.newsCategory } : {}),
    ...(dto.newsSource?.trim() ? { newsSource: dto.newsSource.trim() } : {}),
    ...(typeof dto.likeCount === 'number' && Number.isSafeInteger(dto.likeCount) && dto.likeCount >= 0
      ? { likeCount: dto.likeCount } : {}),
  }
}

// Preserve the description even when a picture has no usable URL.
function toBlockImage(dto: BlockImageDto | null | undefined): ContentBlockImage | null {
  if (!dto) return null
  const url = resolveBusinessMediaUrl(dto.url)
  return { url, alt: dto.alt?.trim() || '', caption: dto.caption?.trim() || null }
}

// A block of a type this App does not know yet is left out rather than shown wrongly; so is an
// empty one. A picture block counts when it has its picture fields.
export function toBlocks(dto: readonly BlockDto[]): ContentBlock[] {
  return dto
    .filter((block) => BLOCK_TYPES.includes(block.type))
    .map((block) => ({
      type: block.type,
      text: block.type === 'IMAGE' ? null : block.text?.trim() || null,
      items: (block.items ?? [])
        .filter((item) => item.title.trim())
        .map((item) => ({ title: item.title.trim(), text: item.text?.trim() || null })),
      image: block.type === 'IMAGE' ? toBlockImage(block.image) : null,
    }))
    .filter((block) => block.text !== null || block.items.length > 0 || block.image !== null)
}

export function toRefs(dto: ArticleDto['refs']): ContentRef[] {
  const seen = new Set<string>()
  return dto
    .filter((ref) => REF_TYPES.includes(ref.type))
    .filter((ref) => {
      const key = `${ref.type}:${ref.refId}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map((ref) => ({ type: ref.type, refId: ref.refId, title: ref.title }))
}

function query(parameters: Record<string, string | number>): string {
  return Object.entries(parameters).map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`).join('&')
}

export function createContentApi(http: PublicApiHttpClient): ContentApi {
  return {
    async loadAuthorVideos(videoId, cityCode, page, size) {
      const dto = await http.request<FeedDto>({
        method: 'GET',
        url: `/api/v1/content/videos/${encodeURIComponent(videoId)}/author-videos?${query({ cityCode, page, size })}`,
      })
      return { total: dto.total, hasMore: dto.hasMore, items: dto.items.map(toContentArticleCard) }
    },

    async loadFeed(channel, cityCode, page, size, keyword, leadArticleId, filter) {
      const params = {
        cityCode, channel, page, size,
        ...(keyword ? { keyword } : {}),
        ...(leadArticleId ? { leadArticleId } : {}),
        ...(filter?.newsCategory ? { newsCategory: filter.newsCategory } : {}),
        ...(filter?.spotlight ? { spotlight: filter.spotlight } : {}),
      }
      const dto = await http.request<FeedDto>({
        method: 'GET',
        url: `/api/v1/content/feed?${query(params)}`,
      })
      return {
        hasMore: dto.hasMore,
        total: dto.total,
        items: dto.items.map(toContentArticleCard),
      }
    },

    async loadArticle(articleId, cityCode) {
      const dto = await http.request<ArticleDto>({
        method: 'GET',
        url: `/api/v1/content/articles/${encodeURIComponent(articleId)}?${query({ cityCode })}`,
      })
      return { ...toContentArticleCard(dto), blocks: toBlocks(dto.blocks), refs: toRefs(dto.refs) }
    },

    async loadRelated(refType, refId, cityCode, limit, includeVideos) {
      const dto = await http.request<RelatedDto>({
        method: 'GET',
        url: `/api/v1/content/related?${query({ refType, refId, cityCode, limit, ...(includeVideos ? { includeVideos: 'true' } : {}) })}`,
      })
      const seen = new Set<string>()
      return dto.items
        .filter((item) => {
          if (seen.has(item.articleId)) return false
          seen.add(item.articleId)
          return true
        })
        .map(toContentArticleCard)
    },
  }
}
