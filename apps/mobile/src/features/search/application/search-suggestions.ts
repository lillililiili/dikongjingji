import type { SearchApi } from '../data/search-api'
import type { SearchQuery, SearchResult } from '../domain/search'
import { describeSearchSuggestions, SEARCH_SUGGESTION_LIMIT } from './search-view'

export async function loadSearchSuggestions(api: SearchApi, query: SearchQuery): Promise<SearchResult> {
  const result = await api.search({
    ...query,
    size: query.scope === 'ALL' ? undefined : SEARCH_SUGGESTION_LIMIT,
  })
  // Corrections come from the platform dictionary. In a single scope only suggest a spelling
  // that actually finds a product, service, etc. in the selected city.
  if (!result.correction || query.scope === 'ALL') return result
  try {
    const corrected = await api.search({ ...query, keyword: result.correction, size: 1 })
    if (describeSearchSuggestions(corrected, query.scope).length) return result
  } catch {
    // A failed correction lookup still leaves the original matches available.
  }
  return { ...result, correction: null }
}
