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
  it('屏蔽资讯首篇后，翻页依旧用原始首篇定位且支持首屏全部被过滤', async () => {
    const calls: Array<Parameters<ContentApi['loadFeed']>> = []
    const { loader, state } = harness(createDiscoverFeedSource({
      pageSize: 1,
      visible: async items => items.filter(card => card.articleId !== 'hidden'),
      content: { loadFeed: async (...args) => {
        calls.push(args)
        return { items: [articleEntry(args[2] === 1 ? 'hidden' : 'visible')], total: 2, hasMore: args[2] === 1 }
      } },
    }))
    await loader.reload('KNOWLEDGE', CITY)
    expect(state().entries).toEqual([])
    expect(state().hasMore).toBe(true)
    await loader.loadMore()
    expect(calls[1][5]).toBe('hidden')
    expect(state().entries.map(item => item.articleId)).toEqual(['visible'])
    await loader.reload('KNOWLEDGE', CITY, true)
    expect(calls[3][5]).toBe('hidden')
  })

  it('分类直接请求服务端，切换分类后迟到的旧数据无效，全部恢复原首篇', async () => {
    const late = deferred<ContentFeedPage>()
    let category: string | undefined = 'POLICY'
    const calls: Array<Parameters<ContentApi['loadFeed']>> = []
    const { loader, state } = harness(createDiscoverFeedSource({
      newsCategory: () => category,
      pageSize: 1,
      content: { loadFeed: async (...args) => {
        calls.push(args)
        const kind = args[6]?.newsCategory
        if (kind === 'POLICY') return late.promise
        return { items: [articleEntry((kind ?? 'ALL') + args[2])], total: 2, hasMore: args[2] === 1 }
      } },
    }))
    const slow = loader.reload('KNOWLEDGE', CITY)
    category = 'REVIEW'
    await loader.reload('KNOWLEDGE', CITY)
    await loader.loadMore()
    late.resolve({ items: [articleEntry('old')], total: 1, hasMore: false })
    await slow
    expect(state().entries.map(item => item.articleId)).toEqual(['REVIEW1', 'REVIEW2'])
    expect(calls[2]).toEqual(['KNOWLEDGE', CITY, 2, 1, undefined, undefined, { newsCategory: 'REVIEW' }])
    category = undefined
    await loader.reload('KNOWLEDGE', CITY)
    await loader.loadMore()
    expect(calls[4]).toEqual(['KNOWLEDGE', CITY, 2, 1, undefined, 'ALL1'])
  })

  it('reads 推荐 / 视频 / 知识 from the content feed', async () => {
    const calls: Array<Parameters<ContentApi['loadFeed']>> = []
    const page: ContentFeedPage = {
      hasMore: true,
      total: 3,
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
    expect(first.entries).toEqual(page.items)
    expect(second.entries).toEqual(page.items)
  })

  it('keeps the search word when fetching the next page in a discovery channel', async () => {
    const calls: Array<Parameters<ContentApi['loadFeed']>> = []
    const source = createDiscoverFeedSource({
      content: { loadFeed: async (...args) => {
        calls.push(args)
        return { items: [], total: 0, hasMore: false }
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
        return { items: [articleEntry(page === 1 ? first : 'another')], total: 2, hasMore: page < 2 }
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
    recommend.resolve({ entries: [articleEntry('r1')], hasMore: false })
    await second
    knowledge.resolve({ entries: [articleEntry('k1')], hasMore: false })
    await first

    expect(state()).toMatchObject({ status: 'ready', channel: 'RECOMMEND' })
    expect(state().entries.map((entry) => entry.articleId)).toEqual(['r1'])
  })

  it('drops a next page that belongs to the channel left meanwhile', async () => {
    const more = deferred<DiscoverFeedPage>()
    const answers: Array<Promise<DiscoverFeedPage>> = [
      Promise.resolve({ entries: [articleEntry('c1')], hasMore: true }),
      more.promise,
      Promise.resolve({ entries: [articleEntry('k1')], hasMore: false }),
    ]
    const { loader, state } = harness({ loadPage: () => answers.shift() as Promise<DiscoverFeedPage> })

    await loader.reload('VIDEO', CITY)
    const loading = loader.loadMore()
    await loader.reload('KNOWLEDGE', CITY)
    more.resolve({ entries: [articleEntry('c2')], hasMore: false })
    await loading

    expect(state().channel).toBe('KNOWLEDGE')
    expect(state().entries.map((entry) => entry.articleId)).toEqual(['k1'])
  })

  it('pages on with the next page number, keeps one copy of each entry and stops at the end', async () => {
    const pages: number[] = []
    const { loader, state } = harness({
      async loadPage(_channel, _city, page) {
        pages.push(page)
        if (page === 1) return { entries: [articleEntry('a'), articleEntry('b')], hasMore: true }
        return { entries: [articleEntry('b'), articleEntry('c')], hasMore: false }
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
        if (page === 1) return { entries: [articleEntry('a')], hasMore: true }
        if (fail) throw new Error('offline')
        return { entries: [articleEntry('b')], hasMore: false }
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
          return { entries: slice, hasMore: page * 2 < onlineIds.length }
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
