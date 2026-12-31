// Article and video references resolve through their own modules by type and stable ID.

export type ContentArticleKind = 'KNOWLEDGE' | 'VIDEO'

// USER：用户投稿，先审后发。个人关注按公开作品解析作者，与机构关注分开。
export type ContentAuthorKind = 'PROVIDER' | 'MERCHANT' | 'PLATFORM' | 'USER'

// The content channels of the server.
export type ContentFeedChannel = 'RECOMMEND' | 'CASE' | 'KNOWLEDGE' | 'VIDEO'

// Only legacy clients request CASE. Display those articles as knowledge.
export type DiscoverChannel = Exclude<ContentFeedChannel, 'CASE'>

export const DISCOVER_CHANNELS: readonly DiscoverChannel[] = ['RECOMMEND', 'VIDEO', 'KNOWLEDGE']

export type ContentBlockType = 'PARAGRAPH' | 'HEADING' | 'FACTS' | 'STEPS' | 'LIST' | 'TIP' | 'NOTICE' | 'IMAGE'

export type ContentRefType = 'INSPECTION_SERVICE' | 'PRO_SERVICE' | 'PRODUCT' | 'ACTIVITY' | 'VENUE'

export interface ContentImage {
  url: string
  alt: string
}

export interface ContentAuthor {
  kind: ContentAuthorKind
  // The provider's or merchant's organization; null for the platform and for users.
  organizationId: string | null
  name: string
  avatarUrl?: string
  bio?: string
}

export type ContentVideoOrientation = 'PORTRAIT' | 'LANDSCAPE'

// What a video card shows besides the article fields: the duration badge and the shape.
export interface ContentVideoSummary {
  durationSeconds: number
  orientation: ContentVideoOrientation
}

export interface ContentArticleCard {
  // 旧版本没有资讯元数据时仍可阅读，不能把缺失的点赞量填成 0。
  newsCategory?: string
  newsSource?: string
  likeCount?: number
  // The video's id on a video card.
  articleId: string
  kind: ContentArticleKind
  title: string
  author: ContentAuthor
  // Only on a video card.
  video: ContentVideoSummary | null
  // 广告: everything a merchant publishes.
  sponsored: boolean
  // null: shown in every city (knowledge only).
  cityCode: string | null
  coverImage: ContentImage | null
  sample: boolean
  publishedAt: string
}

export interface ContentFeedPage {
  hasMore: boolean
  total: number
  items: ContentArticleCard[]
}

export interface ContentBlockItem {
  title: string
  text: string | null
}

// An IMAGE block carries its own media reference; a missing URL leaves the figure empty.
export interface ContentBlockImage {
  url: string | null
  alt: string
  caption: string | null
}

export interface ContentBlock {
  type: ContentBlockType
  text: string | null
  items: ContentBlockItem[]
  // Only on an IMAGE block.
  image: ContentBlockImage | null
}

export interface ContentRef {
  type: ContentRefType
  refId: string
  // The name typed in when the article was written; the page shows the real one it reads.
  title: string
}

export interface ContentArticle extends ContentArticleCard {
  blocks: ContentBlock[]
  refs: ContentRef[]
}

export const CONTENT_FEED_PAGE_SIZE = 10

// ---- 1.2.0 videos ----

export type ContentVideoFeed = 'RECOMMEND' | 'FOLLOWING'

export type ContentCommentReportReason = 'AD_SPAM' | 'ABUSE' | 'ILLEGAL' | 'OTHER'

export const CONTENT_COMMENT_REPORT_REASONS: readonly ContentCommentReportReason[] = ['AD_SPAM', 'ABUSE', 'ILLEGAL', 'OTHER']

// A video: its detail page and one entry of the vertical stream. playUrl is the server's controlled
// HTTPS address, null when there is none (preview builds then play a bundled sample).
export interface ContentVideo {
  videoId: string
  title: string
  author: ContentAuthor
  sponsored: boolean
  cityCode: string
  coverImage: ContentImage | null
  sample: boolean
  publishedAt: string
  durationSeconds: number
  orientation: ContentVideoOrientation
  playUrl: string | null
  caption: string | null
  tags: string[]
  // 内容中提到; the first one is the video's entry (the card above the caption in the stream).
  refs: ContentRef[]
  likeCount: number
  commentCount: number
  // The signed-in account's own marks; false when nobody is signed in.
  liked: boolean
  followingAuthor: boolean
}

export interface ContentVideoPage {
  feed: ContentVideoFeed
  items: ContentVideo[]
  // null: nothing before these.
  prevCursor?: string | null
  // null: nothing after these.
  nextCursor: string | null
  // 1.7.0: true on FOLLOWING when the signed-in account follows at least one active author (even in other cities).
  hasFollowedAuthors?: boolean
}

export interface ContentComment {
  commentId: string
  videoId: string
  // The masked display name, or the publishing organization's name (byAuthor).
  authorName: string
  byAuthor: boolean
  mine: boolean
  text: string
  createdAt: string
}

export interface ContentCommentPage {
  total: number
  hasMore: boolean
  items: ContentComment[]
}

export const CONTENT_VIDEO_STREAM_SIZE = 10
export const CONTENT_COMMENT_PAGE_SIZE = 20
export const CONTENT_COMMENT_LIMIT = 200
