import type { ContentApi } from '../data/content-api'
import {
  CONTENT_FEED_PAGE_SIZE,
  type ContentTopicCard,
  type DiscoverChannel,
  type ContentArticleCard,
} from '../domain/content'

export interface DiscoverFeedPage {
  entries: ContentArticleCard[]
  hasMore: boolean
  topics: ContentTopicCard[]
}

export interface DiscoverFeedSource {
  loadPage(channel: DiscoverChannel, cityCode: string, page: number, leadArticleId?: string): Promise<DiscoverFeedPage>
}

export function createDiscoverFeedSource(apis: {
  content: Pick<ContentApi, 'loadFeed'>
  pageSize?: number
  keyword?: string
}): DiscoverFeedSource {
  const size = apis.pageSize ?? CONTENT_FEED_PAGE_SIZE
  return {
    async loadPage(channel, cityCode, page, leadArticleId) {
      const pin = channel === 'KNOWLEDGE' && !apis.keyword && page > 1 ? leadArticleId : undefined
      const feed = await apis.content.loadFeed(channel, cityCode, page, size, apis.keyword, pin)
      return {
        entries: feed.items,
        hasMore: feed.hasMore,
        topics: page === 1 ? feed.topics : [],
      }
    },
  }
}

export type DiscoverFeedStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface DiscoverFeedState {
  status: DiscoverFeedStatus
  channel: DiscoverChannel
  cityCode: string
  topics: ContentTopicCard[]
  entries: ContentArticleCard[]
  hasMore: boolean
  loadingMore: boolean
  // Loading the next page failed; the first page failing is status 'error'.
  loadMoreFailed: boolean
}

export function emptyDiscoverFeed(channel: DiscoverChannel, cityCode: string): DiscoverFeedState {
  return {
    status: 'idle',
    channel,
    cityCode,
    topics: [],
    entries: [],
    hasMore: false,
    loadingMore: false,
    loadMoreFailed: false,
  }
}

export interface DiscoverFeedLoader {
  reload(channel: DiscoverChannel, cityCode: string, keepVisiblePages?: boolean): Promise<void>
  loadMore(): Promise<void>
}

/**
 * Loads a discover channel page by page. Every reload (a channel tab, a city change, 重新加载) gets
 * a new revision and an answer for an older one is dropped, so tapping 知识 and then 推荐 quickly
 * never leaves 知识's list under the 推荐 tab.
 */
export function createDiscoverFeedLoader(options: {
  source: DiscoverFeedSource
  getState(): DiscoverFeedState
  setState(state: DiscoverFeedState): void
}): DiscoverFeedLoader {
  let revision = 0
  let nextPage = 1
  let refreshing: number | null = null

  return {
    async reload(channel, cityCode, keepVisiblePages = false) {
      const requested = ++revision
      const current = options.getState()
      const keep = keepVisiblePages
        && current.status === 'ready'
        && current.channel === channel
        && current.cityCode === cityCode
      const pagesToRead = keep ? Math.max(1, nextPage - (current.loadingMore ? 0 : 1)) : 1
      refreshing = requested
      if (!keep) {
        nextPage = 1
        options.setState({ ...emptyDiscoverFeed(channel, cityCode), status: 'loading' })
      }
      try {
        const entries = new Map<string, ContentArticleCard>()
        let leadArticleId: string | undefined
        let topics: ContentTopicCard[] = []
        let hasMore = true
        let pageNumber = 1
        for (; pageNumber <= pagesToRead && hasMore; pageNumber += 1) {
          const result = await options.source.loadPage(channel, cityCode, pageNumber, leadArticleId)
          if (requested !== revision) return
          if (pageNumber === 1) {
            topics = result.topics
            if (channel === 'KNOWLEDGE') leadArticleId = result.entries[0]?.articleId
          }
          for (const entry of result.entries) entries.set(entry.articleId, entry)
          hasMore = result.hasMore
        }
        nextPage = pageNumber
        options.setState({
          status: 'ready',
          channel,
          cityCode,
          topics,
          entries: [...entries.values()],
          hasMore,
          loadingMore: false,
          loadMoreFailed: false,
        })
      } catch {
        if (requested !== revision) return
        if (keep) {
          options.setState({ ...current, loadingMore: false })
          return
        }
        options.setState({ ...emptyDiscoverFeed(channel, cityCode), status: 'error' })
      } finally {
        if (refreshing === requested) refreshing = null
      }
    },

    async loadMore() {
      const state = options.getState()
      if (state.status !== 'ready' || !state.hasMore || state.loadingMore || refreshing === revision) return
      const requested = revision
      options.setState({ ...state, loadingMore: true, loadMoreFailed: false })
      try {
        const lead = state.channel === 'KNOWLEDGE' ? state.entries[0]?.articleId : undefined
        const result = await options.source.loadPage(state.channel, state.cityCode, nextPage, lead)
        if (requested !== revision) return
        nextPage += 1
        // Something published between two requests shifts the pages; keep one copy of each.
        const known = new Set(state.entries.map((entry) => entry.articleId))
        options.setState({
          ...state,
          entries: [...state.entries, ...result.entries.filter((entry) => !known.has(entry.articleId))],
          hasMore: result.hasMore,
          loadingMore: false,
          loadMoreFailed: false,
        })
      } catch {
        if (requested !== revision) return
        options.setState({ ...state, loadingMore: false, loadMoreFailed: true })
      }
    },
  }
}
