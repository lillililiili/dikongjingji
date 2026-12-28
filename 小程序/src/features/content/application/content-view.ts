import { padTwo, toBeijingParts } from '../../../shared/time/beijing-time'

import type {
  ContentArticle,
  ContentArticleCard,
  ContentArticleKind,
  ContentAuthorKind,
  DiscoverChannel,
} from '../domain/content'

export interface Tone {
  background: string
  color: string
}

export const DISCOVER_CHANNEL_LABELS: Record<DiscoverChannel, string> = {
  RECOMMEND: '推荐',
  VIDEO: '视频',
  KNOWLEDGE: '资讯',
}

// The line under the tabs (board Discover). 推荐 is sorted by publishing time only: there is no
// editors' pick yet.
export const DISCOVER_CHANNEL_NOTES: Record<DiscoverChannel, string> = {
  RECOMMEND: '内容由城市运营、服务商、商家和用户发布，用户投稿经平台审核，按发布时间排序。',
  VIDEO: '点任意视频进入竖屏播放，上下切换下一条。',
  KNOWLEDGE: '资讯内容仅作入门参考，登记和飞行要求以主管部门的最新规定为准。',
}

export const DISCOVER_EMPTY_TEXT: Record<DiscoverChannel, string> = {
  RECOMMEND: '这个城市还没有发布内容',
  VIDEO: '这个城市还没有视频',
  KNOWLEDGE: '还没有资讯内容',
}

export const CONTENT_KIND_LABELS: Record<ContentArticleKind, string> = {
  KNOWLEDGE: '资讯',
  VIDEO: '视频',
}

// The plain block of an article without a licensed picture: its title on the kind's tint.
export const CONTENT_KIND_TONES: Record<ContentArticleKind, Tone> = {
  KNOWLEDGE: { background: '#e6f0ff', color: '#1d63c4' },
  // A video without a poster: the board's dark cover.
  VIDEO: { background: '#202c42', color: '#ffffff' },
}

const SPONSORED_TONE: Tone = { background: '#fff0e3', color: '#ba470b' }

export function articleCoverTone(article: Pick<ContentArticleCard, 'kind' | 'sponsored'>): Tone {
  return article.sponsored ? SPONSORED_TONE : CONTENT_KIND_TONES[article.kind]
}

// The round initial of the author on a card.
export const AUTHOR_AVATAR_COLORS: Record<ContentAuthorKind, string> = {
  PROVIDER: '#11804a',
  MERCHANT: '#ff6a00',
  PLATFORM: '#1d63c4',
  USER: '#7a5af8',
}

export function authorInitial(name: string): string {
  return Array.from(name.trim())[0] ?? '·'
}

// "10/28", Beijing time.
export function formatContentDay(iso: string): string {
  const parts = toBeijingParts(new Date(iso))
  return `${padTwo(parts.month)}/${padTwo(parts.day)}`
}

// "东营市" → "东营"
export function shortCityName(name: string | null | undefined): string {
  return (name ?? '').trim().replace(/市$/, '')
}

/**
 * "10/28 发布 · 东营" for a city's article, "10/26 发布 · 资讯" for one shown in every city. The city
 * name is the App's current city: an article is only shown in its own city.
 */
export function articleMetaLine(
  article: Pick<ContentArticleCard, 'publishedAt' | 'cityCode' | 'kind'>,
  currentCity: { code: string; name: string } | null,
): string {
  const where = article.cityCode && currentCity?.code === article.cityCode
    ? shortCityName(currentCity.name)
    : CONTENT_KIND_LABELS[article.kind]
  return `${formatContentDay(article.publishedAt)} 发布 · ${where}`
}

const WATERFALL_COLUMN_GAP = 10

function estimateTextWidthEm(text: string): number {
  let width = 0
  for (const ch of Array.from(text)) {
    const code = ch.codePointAt(0) ?? 0
    width += code <= 0x7f ? 0.55 : 1
  }
  return width
}

/**
 * Estimates a card's rendered height (px) on the 390-wide Discover board so the waterfall can
 * place the next card in the shorter column without waiting for async DOM layout.
 */
export function estimateWaterfallCardHeight(
  card: Pick<ContentArticleCard, 'kind' | 'title' | 'video' | 'coverImage' | 'sample'>,
): number {
  const titleEm = estimateTextWidthEm(card.title.trim())
  if (card.kind === 'VIDEO') {
    const cover = card.video?.orientation === 'LANDSCAPE' ? 200 : 236
    const lines = Math.min(2, Math.max(1, Math.ceil(titleEm / 11)))
    return cover + 8 + lines * 20 + 34
  }
  if (card.coverImage) {
    const lines = Math.min(2, Math.max(1, Math.ceil(titleEm / 11)))
    return 120 + 8 + lines * 20 + 36
  }
  // Plain tint block without a cover picture: title sits inside the min-height 120px cover.
  const plainLines = Math.max(1, Math.ceil(titleEm / 10))
  const cover = Math.max(120, 34 + plainLines * 22 + 12)
  return cover + 36
}

/**
 * Two columns of the waterfall: places each item into the shorter column when an item height
 * estimator is given (ties go to the left column), or alternates in turn by default.
 */
export function splitColumns<T>(
  items: readonly T[],
  estimateHeight?: (item: T) => number,
  gap: number = WATERFALL_COLUMN_GAP,
): [T[], T[]] {
  const left: T[] = []
  const right: T[] = []
  if (!estimateHeight) {
    items.forEach((item, index) => (index % 2 === 0 ? left : right).push(item))
    return [left, right]
  }
  let leftHeight = 0
  let rightHeight = 0
  for (const item of items) {
    const height = Math.max(1, estimateHeight(item))
    if (leftHeight <= rightHeight) {
      left.push(item)
      leftHeight += (left.length > 1 ? gap : 0) + height
    } else {
      right.push(item)
      rightHeight += (right.length > 1 ? gap : 0) + height
    }
  }
  return [left, right]
}

export function splitWaterfallColumns(
  items: readonly ContentArticleCard[],
): [ContentArticleCard[], ContentArticleCard[]] {
  return splitColumns(items, estimateWaterfallCardHeight, WATERFALL_COLUMN_GAP)
}

// 推荐 and 视频 use two columns. 资讯 uses rows.
export function isWaterfallChannel(channel: DiscoverChannel): boolean {
  return channel === 'RECOMMEND' || channel === 'VIDEO'
}

/** (1.3.0) A picture block as the article page draws it. */
export interface ArticleFigureView {
  url: string
  alt: string
  caption: string | null
}

export function articleFigures(article: Pick<ContentArticle, 'blocks'>): Array<ArticleFigureView | null> {
  return article.blocks.map((block) => {
    if (block.type !== 'IMAGE' || !block.image) return null
    const url = block.image.url
    return url ? { url, alt: block.image.alt, caption: block.image.caption } : null
  })
}

export const NEWS_SECTIONS = ['全部', '行业', '新品', '政策', '测评', '技术'] as const
export type NewsSection = typeof NEWS_SECTIONS[number]

// UI-only fallback from the prototype. No category is persisted on the article.
export function newsSection(title: string): NewsSection {
  if (/政策|规定|监管|空域|法规|登记|执照|合规|禁飞|标准|许可|通知|申报/.test(title)) return '政策'
  if (/测评|评测|实测|对比|体验|选购|试飞|试用/.test(title)) return '测评'
  if (/新品|发布|首发|亮相|上新|开箱|上市/.test(title)) return '新品'
  if (/技术|教程|怎样|如何|技巧|入门|指南|操作|经验|怎么|拍摄|设置|参数|维护|科普|新手|须知|避障/.test(title)) return '技术'
  return '行业'
}
