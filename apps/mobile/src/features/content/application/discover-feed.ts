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
  loadPage(channel: DiscoverChannel, cityCode: string, page: number): Promise<DiscoverFeedPage>
}

export function createDiscoverFeedSource(apis: {
  content: Pick<ContentApi, 'loadFeed'>
  pageSize?: number
}): DiscoverFeedSource {
  const size = apis.pageSize ?? CONTENT_FEED_PAGE_SIZE
  return {
    async loadPage(channel, cityCode, page) {
      // 直播 is the live module's list; while its tab is hidden nothing asks for it.
      if (channel === 'LIVE') return { entries: [], hasMore: false, topics: [] }
      const feed = await apis.content.loadFeed(channel, cityCode, page, size)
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
  reload(channel: DiscoverChannel, cityCode: string): Promise<void>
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

  return {
    async reload(channel, cityCode) {
      const requested = ++revision
      nextPage = 1
      options.setState({ ...emptyDiscoverFeed(channel, cityCode), status: 'loading' })
      try {
        const result = await options.source.loadPage(channel, cityCode, 1)
        if (requested !== revision) return
        nextPage += 1
        options.setState({
          status: 'ready',
          channel,
          cityCode,
          topics: result.topics,
          entries: result.entries,
          hasMore: result.hasMore,
          loadingMore: false,
          loadMoreFailed: false,
        })
      } catch {
        if (requested !== revision) return
        options.setState({ ...emptyDiscoverFeed(channel, cityCode), status: 'error' })
      }
    },

    async loadMore() {
      const state = options.getState()
      if (state.status !== 'ready' || !state.hasMore || state.loadingMore) return
      const requested = revision
      options.setState({ ...state, loadingMore: true, loadMoreFailed: false })
      try {
        const result = await options.source.loadPage(state.channel, state.cityCode, nextPage)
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
