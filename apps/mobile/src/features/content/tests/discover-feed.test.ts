import { describe, expect, it } from 'vitest'

import {
  createDiscoverFeedLoader,
  createDiscoverFeedSource,
  emptyDiscoverFeed,
  type DiscoverFeedPage,
  type DiscoverFeedSource,
  type DiscoverFeedState,
} from '../application/discover-feed'
import type { ContentApi } from '../data/content-api'
import type { ContentFeedPage } from '../domain/content'
import { CITY, articleCard } from './content-fixtures'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function articleEntry(id: string) {
  return articleCard({ articleId: id })
}

function harness(source: DiscoverFeedSource) {
  let state: DiscoverFeedState = emptyDiscoverFeed('RECOMMEND', CITY)
  const loader = createDiscoverFeedLoader({
    source,
    getState: () => state,
    setState: (next) => { state = next },
  })
  return { loader, state: () => state }
}

describe('discover feed source', () => {
  it('reads 推荐 / 视频 / 知识 from the content feed, with topics on the first page only', async () => {
    const calls: Array<Parameters<ContentApi['loadFeed']>> = []
    const page: ContentFeedPage = {
      hasMore: true,
      total: 3,
      topics: [{
        topicId: 't1',
        title: '黄河口低空体验季',
        subtitle: null,
        publisher: { kind: 'PLATFORM', organizationId: null, name: '东营城市运营中心' },
        startsOn: '2026-11-01',
        endsOn: '2026-11-30',
        coverImage: null,
        sample: true,
      }],
      items: [articleCard()],
    }
    const source = createDiscoverFeedSource({
      content: { loadFeed: async (...args) => { calls.push(args); return page } },
      pageSize: 4,
    })

    const first = await source.loadPage('RECOMMEND', CITY, 1)
    const second = await source.loadPage('KNOWLEDGE', CITY, 2)

    await source.loadPage('VIDEO', CITY, 1)
    expect(calls).toEqual([
      ['RECOMMEND', CITY, 1, 4, undefined, undefined],
      ['KNOWLEDGE', CITY, 2, 4, undefined, undefined],
      ['VIDEO', CITY, 1, 4, undefined, undefined],
    ])
    expect(first.topics).toHaveLength(1)
    expect(first.entries).toEqual(page.items)
    expect(second.topics).toEqual([])
  })

  it('keeps the search word when fetching the next page in a discovery channel', async () => {
    const calls: Array<Parameters<ContentApi['loadFeed']>> = []
    const source = createDiscoverFeedSource({
      content: { loadFeed: async (...args) => {
        calls.push(args)
        return { items: [], total: 0, hasMore: false, topics: [] }
      } },
      pageSize: 4,
      keyword: '机器人',
    })
    await source.loadPage('VIDEO', CITY, 1)
    await source.loadPage('VIDEO', CITY, 2)
    await source.loadPage('KNOWLEDGE', CITY, 2, 'first-match')
    expect(calls).toEqual([
      ['VIDEO', CITY, 1, 4, '机器人', undefined],
      ['VIDEO', CITY, 2, 4, '机器人', undefined],
      ['KNOWLEDGE', CITY, 2, 4, '机器人', undefined],
    ])
  })

  it('pins the first knowledge article only until refresh or city change', async () => {
    const pins: Array<string | undefined> = []
    let first = 'initial'
    const { loader } = harness(createDiscoverFeedSource({
      content: { async loadFeed(_channel, _city, page, _size, _keyword, pin) {
        pins.push(pin)
        return { items: [articleEntry(page === 1 ? first : 'another')], total: 2, hasMore: page < 2, topics: [] }
      } },
      pageSize: 1,
    }))
    await loader.reload('KNOWLEDGE', CITY)
    first = 'popular'
    await loader.loadMore()
    await loader.reload('KNOWLEDGE', CITY, true)
    await loader.reload('KNOWLEDGE', '370100')
    expect(pins).toEqual([undefined, 'initial', undefined, 'popular', undefined])
  })
})

describe('discover feed loader', () => {
  it('keeps the latest channel when an earlier channel answers last', async () => {
    const knowledge = deferred<DiscoverFeedPage>()
    const recommend = deferred<DiscoverFeedPage>()
    const pending: Record<string, ReturnType<typeof deferred<DiscoverFeedPage>>> = { KNOWLEDGE: knowledge, RECOMMEND: recommend }
    const { loader, state } = harness({ loadPage: (channel) => pending[channel].promise })

    const first = loader.reload('KNOWLEDGE', CITY)
    const second = loader.reload('RECOMMEND', CITY)
    recommend.resolve({ entries: [articleEntry('r1')], hasMore: false, topics: [] })
    await second
    knowledge.resolve({ entries: [articleEntry('k1')], hasMore: false, topics: [] })
    await first

    expect(state()).toMatchObject({ status: 'ready', channel: 'RECOMMEND' })
    expect(state().entries.map((entry) => entry.articleId)).toEqual(['r1'])
  })

  it('drops a next page that belongs to the channel left meanwhile', async () => {
    const more = deferred<DiscoverFeedPage>()
    const answers: Array<Promise<DiscoverFeedPage>> = [
      Promise.resolve({ entries: [articleEntry('c1')], hasMore: true, topics: [] }),
      more.promise,
      Promise.resolve({ entries: [articleEntry('k1')], hasMore: false, topics: [] }),
    ]
    const { loader, state } = harness({ loadPage: () => answers.shift() as Promise<DiscoverFeedPage> })

    await loader.reload('VIDEO', CITY)
    const loading = loader.loadMore()
    await loader.reload('KNOWLEDGE', CITY)
    more.resolve({ entries: [articleEntry('c2')], hasMore: false, topics: [] })
    await loading

    expect(state().channel).toBe('KNOWLEDGE')
    expect(state().entries.map((entry) => entry.articleId)).toEqual(['k1'])
  })

  it('pages on with the next page number, keeps one copy of each entry and stops at the end', async () => {
    const pages: number[] = []
    const { loader, state } = harness({
      async loadPage(_channel, _city, page) {
        pages.push(page)
        if (page === 1) return { entries: [articleEntry('a'), articleEntry('b')], hasMore: true, topics: [] }
        return { entries: [articleEntry('b'), articleEntry('c')], hasMore: false, topics: [] }
      },
    })

    await loader.reload('RECOMMEND', CITY)
    await loader.loadMore()
    await loader.loadMore()

    expect(pages).toEqual([1, 2])
    expect(state().entries.map((entry) => entry.articleId)).toEqual(['a', 'b', 'c'])
    expect(state().hasMore).toBe(false)
  })

  it('keeps the list when the next page fails and loads it again on retry', async () => {
    let fail = true
    const { loader, state } = harness({
      async loadPage(_channel, _city, page) {
        if (page === 1) return { entries: [articleEntry('a')], hasMore: true, topics: [] }
        if (fail) throw new Error('offline')
        return { entries: [articleEntry('b')], hasMore: false, topics: [] }
      },
    })

    await loader.reload('RECOMMEND', CITY)
    await loader.loadMore()
    expect(state()).toMatchObject({ status: 'ready', loadMoreFailed: true, loadingMore: false })
    expect(state().entries).toHaveLength(1)

    fail = false
    await loader.loadMore()
    expect(state().entries.map((entry) => entry.articleId)).toEqual(['a', 'b'])
    expect(state().loadMoreFailed).toBe(false)
  })

  it('shows an error when the first page fails', async () => {
    const { loader, state } = harness({ loadPage: async () => { throw new Error('offline') } })
    await loader.reload('KNOWLEDGE', CITY)
    expect(state()).toMatchObject({ status: 'error', channel: 'KNOWLEDGE', entries: [] })
  })

  it('silently refreshes all loaded pages without flashing loading, drops offlined items and preserves list on failure', async () => {
    let onlineIds = ['a', 'b', 'c', 'd']
    let shouldFail = false
    const requestedPages: number[] = []
    const statuses: string[] = []
    let currentState: DiscoverFeedState = emptyDiscoverFeed('KNOWLEDGE', CITY)
    const loader = createDiscoverFeedLoader({
      source: {
        async loadPage(_channel, _city, page) {
          requestedPages.push(page)
          if (shouldFail) throw new Error('offline')
          const slice = onlineIds.slice((page - 1) * 2, page * 2).map(articleEntry)
          return { entries: slice, hasMore: page * 2 < onlineIds.length, topics: [] }
        },
      },
      getState: () => currentState,
      setState: (next) => {
        statuses.push(next.status)
        currentState = next
      },
    })

    await loader.reload('KNOWLEDGE', CITY)
    await loader.loadMore()
    expect(currentState.entries.map((entry) => entry.articleId)).toEqual(['a', 'b', 'c', 'd'])

    statuses.length = 0
    requestedPages.length = 0
    onlineIds = ['a', 'c', 'd']
    await loader.reload('KNOWLEDGE', CITY, true)
    expect(requestedPages).toEqual([1, 2])
    expect(statuses).toEqual(['ready'])
    expect(currentState.entries.map((entry) => entry.articleId)).toEqual(['a', 'c', 'd'])

    requestedPages.length = 0
    onlineIds = ['a', 'c']
    await loader.reload('KNOWLEDGE', CITY, true)
    expect(requestedPages).toEqual([1])
    expect(currentState.entries.map((entry) => entry.articleId)).toEqual(['a', 'c'])

    shouldFail = true
    await loader.reload('KNOWLEDGE', CITY, true)
    expect(currentState.status).toBe('ready')
    expect(currentState.entries.map((entry) => entry.articleId)).toEqual(['a', 'c'])
  })
})
