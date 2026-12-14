import type { HomeBrowseView, HomeChannelCode } from '@/app-shell/navigation/home-channels'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { buildMallCatalogUrl } from '@/features/mall/navigation/mall-routes'

import { SEARCH_KEYWORD_MAX, isSearchScope, type SearchScope } from '../domain/search'

export const SEARCH_PRE_PATH = '/pages/search/index'
export const SEARCH_RESULTS_PATH = '/pages/search/results'

// Only the scope and the typed words travel; the city is the shared current city.
export function buildSearchPreUrl(target: { scope?: SearchScope; keyword?: string } = {}): string {
  const parameters: string[] = []
  if (target.scope && target.scope !== 'ALL') parameters.push(`scope=${target.scope}`)
  const keyword = target.keyword?.trim()
  if (keyword) parameters.push(`keyword=${encodeURIComponent(keyword)}`)
  return parameters.length ? `${SEARCH_PRE_PATH}?${parameters.join('&')}` : SEARCH_PRE_PATH
}

export function buildSearchResultsUrl(keyword: string, scope: SearchScope = 'ALL', mallEnabled = MALL_PREVIEW_ENABLED): string {
  if (scope === 'PRODUCT' && mallEnabled) return buildMallCatalogUrl({ keyword })
  return `${SEARCH_RESULTS_PATH}?keyword=${encodeURIComponent(keyword.trim())}&scope=${scope}`
}

function read(query: Record<string, unknown> | undefined, key: string): string {
  const value = query?.[key]
  return typeof value === 'string' ? value.trim() : ''
}

export interface SearchTarget {
  scope: SearchScope
  keyword: string
}

export function parseSearchTarget(query: Record<string, unknown> | undefined): SearchTarget {
  const scope = read(query, 'scope')
  return {
    scope: isSearchScope(scope) ? scope : 'ALL',
    keyword: read(query, 'keyword').slice(0, SEARCH_KEYWORD_MAX),
  }
}

/** Default scope when entering the shared search page from a home channel. */
export function searchScopeOfHomeChannel(channel: HomeChannelCode | HomeBrowseView, mallEnabled = MALL_PREVIEW_ENABLED): SearchScope {
  if (channel === 'EXPERIENCE' || channel === 'VENUE') return 'VENUE'
  if (channel === 'SERVICE') return 'SERVICE'
  if (channel === 'ACTIVITY') return 'ACTIVITY'
  if (channel === 'MALL') return 'PRODUCT'
  if (channel === 'RECOMMEND' && mallEnabled) return 'PRODUCT'
  return 'ALL'
}
