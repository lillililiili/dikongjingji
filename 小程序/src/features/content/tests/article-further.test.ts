import { expect, it, vi } from 'vitest'
import { furtherArticles } from '../application/article-further'
import { articleCard, CITY } from './content-fixtures'

const article = { ...articleCard(), refs: [], blocks: [] }
it('keeps three unique visible articles for this city, excluding self and video', async () => {
  const items = [article, articleCard({ kind: 'VIDEO', articleId: 'video' }),
    articleCard({ cityCode: '370100', articleId: 'away' }),
    ...['hide', 'a','a','b','c','d'].map(articleId => articleCard({ articleId, cityCode: null }))]
  const api = { loadFeed: vi.fn().mockResolvedValue({ items }), loadRelated: vi.fn() }
  const result = await furtherArticles(api, article, CITY, ['hide'])
  expect(result.map(card => card.articleId)).toEqual(['a','b','c'])
  expect(api.loadFeed).toHaveBeenCalledWith('KNOWLEDGE', CITY, 1, 6)
})
it('requests related content by first reference and does not mislabel generic items', async () => {
  const api = { loadFeed: vi.fn(), loadRelated: vi.fn().mockResolvedValue([]) }
  const target = { ...article, refs: [{ type: 'PRODUCT' as const, refId: 'p', title: '设备' }] }
  expect(await furtherArticles(api, target, CITY, [])).toEqual([])
  expect(api.loadRelated).toHaveBeenCalledWith('PRODUCT', 'p', CITY, 6)
  expect(api.loadFeed).not.toHaveBeenCalled()
})
