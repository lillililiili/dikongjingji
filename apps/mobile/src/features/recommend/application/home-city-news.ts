import type { ContentArticleCard, ContentFeedPage } from '../../content/domain/content'

// The public discover feed contains local articles and national knowledge from the platform.

export const CITY_NEWS_FEED_SIZE = 10

export function pickCityNews(feed: Pick<ContentFeedPage, 'items'>, includeSamples = false): ContentArticleCard | null {
  return feed.items.find((article) => article.kind !== 'VIDEO' && article.author.kind === 'PLATFORM'
    && !article.sponsored && (includeSamples || !article.sample)) ?? null
}

// "东营资讯 · 东营城市运营中心"
export function formatCityNewsSource(article: ContentArticleCard, shortCity: string): string {
  const scope = article.cityCode ? `${shortCity || '城市'}资讯` : '全国'
  return [scope, article.author.name]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Loads the article for a city. A newer load drops the answer of an older one, so the previous
 * city's article never shows up under the new city. A failed request leaves the block out.
 */
export function createCityNewsLoader(
  source: { loadFeed(channel: 'RECOMMEND', cityCode: string, page: number, size: number): Promise<ContentFeedPage> },
  options: { includeSamples?: boolean; setArticle(article: ContentArticleCard | null): void; setFailed(failed: boolean): void },
): { load(cityCode: string): Promise<void> } {
  let revision = 0

  return {
    async load(cityCode) {
      const requested = ++revision
      options.setArticle(null)
      options.setFailed(false)
      try {
        const feed = await source.loadFeed('RECOMMEND', cityCode, 1, CITY_NEWS_FEED_SIZE)
        if (requested === revision) options.setArticle(pickCityNews(feed, options.includeSamples))
      } catch {
        if (requested === revision) options.setFailed(true)
      }
    },
  }
}
