import { describe, expect, it } from 'vitest'

import { createContentApi } from '../data/content-api'
import { CITY, articleCardDto } from './content-fixtures'

function fakeHttp(body: unknown) {
  const urls: string[] = []
  return {
    urls,
    client: {
      async request<T>(input: { url: string; method: 'GET' }): Promise<T> {
        urls.push(input.url)
        return body as T
      },
    },
  }
}

describe('content API', () => {
  it('reads licensed attribution without mistaking missing metadata for an original work', async () => {
    const load = (extra: object) => createContentApi(fakeHttp({
      ...articleCardDto(), blocks: [], refs: [], ...extra,
    }).client).loadArticle('article', CITY)
    const licensed = { source: 'LICENSED', originalAuthor: ' 发布机构 ', sourceUrl: 'https://news.example.com/a' }
    expect(await load(licensed)).toMatchObject({ ...licensed, originalAuthor: '发布机构' })
    expect((await load({ ...licensed, sourceUrl: 'javascript:void(0)' })).sourceUrl).toBeUndefined()
    expect((await load({})).source).toBeUndefined()
    expect((await load({ ...licensed, source: 'ORIGINAL' })).sourceUrl).toBeUndefined()
  })

  it('loads only the author video endpoint and maps its public cards', async () => {
    const card = articleCardDto({ kind: 'VIDEO', author: { kind: 'USER', organizationId: null, name: '夏**' } })
    const http = fakeHttp({ total: 13, hasMore: false, items: [card] })
    const page = await createContentApi(http.client).loadAuthorVideos('source/1', CITY, 2, 12)
    expect(http.urls).toEqual([`/api/v1/content/videos/source%2F1/author-videos?cityCode=${CITY}&page=2&size=12`])
    expect(page.total).toBe(13)
    expect(page.hasMore).toBe(false)
    expect(page.items[0].author).toEqual({ kind: 'USER', organizationId: null, name: '夏**' })
  })

  it('passes the original lead when fetching further knowledge pages', async () => {
    const http = fakeHttp({ total: 0, hasMore: false, items: [] })
    const id = 'f3000000-0000-4000-8000-000000000003'
    await createContentApi(http.client).loadFeed('KNOWLEDGE', CITY, 2, 10, undefined, id)
    expect(http.urls).toEqual([`/api/v1/content/feed?cityCode=${CITY}&channel=KNOWLEDGE&page=2&size=10&leadArticleId=${id}`])
  })

  it('encodes a discovery keyword as a single feed parameter', async () => {
    const http = fakeHttp({ total: 0, hasMore: false, items: [] })
    const keyword = '机器人 & 100% +'
    await createContentApi(http.client).loadFeed('VIDEO', CITY, 2, 10, keyword)
    expect(http.urls).toEqual([`/api/v1/content/feed?cityCode=${CITY}&channel=VIDEO&page=2&size=10&keyword=${encodeURIComponent(keyword)}`])
  })

  it('reads a feed page by city, channel and page, keeping only HTTPS pictures', async () => {
    const http = fakeHttp({
      channel: 'RECOMMEND',
      cityCode: CITY,
      page: 1,
      size: 10,
      total: 2,
      hasMore: false,
      topics: [{ topicId: 'legacy' }],
      items: [
        articleCardDto({ coverImage: { url: 'http://cdn.example/a.jpg', alt: 'a' } }),
        articleCardDto({
          articleId: 'f3000000-0000-4000-8000-000000000005',
          kind: 'KNOWLEDGE',
          cityCode: null,
          author: { kind: 'MERCHANT', organizationId: 'c1000000-0000-4000-8000-000000000001', name: '示例机器人商家' },
          sponsored: false,
          coverImage: { url: 'https://cdn.example/b.jpg', alt: 'b' },
        }),
      ],
    })
    const page = await createContentApi(http.client).loadFeed('RECOMMEND', CITY, 1, 10)

    expect(http.urls).toEqual([`/api/v1/content/feed?cityCode=${CITY}&channel=RECOMMEND&page=1&size=10`])
    expect(page.hasMore).toBe(false)
    expect(page).not.toHaveProperty('topics')
    expect(page.items[0].kind).toBe('KNOWLEDGE') // Legacy CASE on the wire.
    expect(page.items[0].coverImage).toBeNull()
    expect(page.items[1]).toMatchObject({
      kind: 'KNOWLEDGE',
      cityCode: null,
      // A merchant's content is an advertisement even when a row forgets to say so.
      sponsored: true,
      coverImage: { url: 'https://cdn.example/b.jpg', alt: 'b' },
    })
  })

  it('maps an article: unknown or empty blocks are left out, mentions keep their order once each', async () => {
    const http = fakeHttp({
      ...articleCardDto(),
      blocks: [
        { type: 'FACTS', text: null, items: [{ title: '场景', text: '物流园区夜间安防' }, { title: ' ', text: 'x' }] },
        { type: 'PARAGRAPH', text: ' 白天人多车多 ', items: [] },
        { type: 'VIDEO', text: 'not yet', items: [] },
        { type: 'HEADING', text: '  ', items: [] },
        { type: 'STEPS', text: null, items: [{ title: '白天踏勘，定路线', text: null }] },
      ],
      refs: [
        { type: 'INSPECTION_SERVICE', refId: '77777777-7777-7777-7777-777777777777', title: '园区综合巡检服务' },
        { type: 'COUPON', refId: 'x', title: '优惠券' },
        { type: 'PRODUCT', refId: 'c2000000-0000-4000-8000-000000000401', title: '巡检机器狗' },
        { type: 'INSPECTION_SERVICE', refId: '77777777-7777-7777-7777-777777777777', title: '重复' },
      ],
    })
    const article = await createContentApi(http.client).loadArticle('f3000000-0000-4000-8000-000000000001', CITY)

    expect(http.urls).toEqual([`/api/v1/content/articles/f3000000-0000-4000-8000-000000000001?cityCode=${CITY}`])
    expect(article.blocks).toEqual([
      { type: 'FACTS', text: null, items: [{ title: '场景', text: '物流园区夜间安防' }], image: null },
      { type: 'PARAGRAPH', text: '白天人多车多', items: [], image: null },
      { type: 'STEPS', text: null, items: [{ title: '白天踏勘，定路线', text: null }], image: null },
    ])
    expect(article.refs.map((ref) => `${ref.type}:${ref.title}`)).toEqual([
      'INSPECTION_SERVICE:园区综合巡检服务',
      'PRODUCT:巡检机器狗',
    ])
  })

  it('maps picture blocks (1.3.0): HTTPS only, kept without a picture so a preview can fill it', async () => {
    const http = fakeHttp({
      ...articleCardDto(),
      blocks: [
        { type: 'STEPS', text: null, items: [{ title: '白天踏勘，定路线', text: null }] },
        {
          type: 'IMAGE',
          text: 'ignored',
          items: [],
          image: { url: 'https://cdn.example/patrol.png', alt: ' 无人机在园区上空巡查 ', caption: ' 围墙外侧由无人机补充巡查 ' },
        },
        { type: 'IMAGE', text: null, items: [], image: { url: null, alt: '无人机在园区上空巡查', caption: null } },
        { type: 'IMAGE', text: null, items: [], image: { url: 'http://cdn.example/plain.png', alt: '明文', caption: ' ' } },
        { type: 'IMAGE', text: null, items: [] },
      ],
      refs: [],
    })
    const article = await createContentApi(http.client).loadArticle('f3000000-0000-4000-8000-000000000001', CITY)

    expect(article.blocks).toEqual([
      { type: 'STEPS', text: null, items: [{ title: '白天踏勘，定路线', text: null }], image: null },
      {
        type: 'IMAGE',
        text: null,
        items: [],
        image: { url: 'https://cdn.example/patrol.png', alt: '无人机在园区上空巡查', caption: '围墙外侧由无人机补充巡查' },
      },
      { type: 'IMAGE', text: null, items: [], image: { url: null, alt: '无人机在园区上空巡查', caption: null } },
      { type: 'IMAGE', text: null, items: [], image: { url: null, alt: '明文', caption: null } },
    ])
  })
})
