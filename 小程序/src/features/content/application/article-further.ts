import type { ContentApi } from '../data/content-api'
import type { ContentArticle, ContentArticleCard } from '../domain/content'

export async function furtherArticles(api: Pick<ContentApi, 'loadFeed' | 'loadRelated'>,
  article: ContentArticle, city: string, hidden: readonly string[]): Promise<ContentArticleCard[]> {
  const target = article.refs[0]
  const cards = target
    ? await api.loadRelated(target.type, target.refId, city, 6)
    : (await api.loadFeed('KNOWLEDGE', city, 1, 6)).items
  const used = new Set([article.articleId, ...hidden])
  return cards.filter(card => {
    if (card.kind !== 'KNOWLEDGE' || used.has(card.articleId) || (card.cityCode && card.cityCode !== city)) return false
    used.add(card.articleId)
    return true
  }).slice(0, 3)
}
