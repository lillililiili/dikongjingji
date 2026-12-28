import { describe, expect, it, vi } from 'vitest'

import { pageSearchKeyword } from '@/shared/search/page-search-keyword'
import { MALL_CATALOG_PATH, parseMallCatalogTarget } from '../../mall/navigation/mall-routes'
import { buildSearchPreUrl, buildSearchResultsUrl, parseSearchTarget } from '../navigation/search-routes'

// App-Plus passes the encoded values from the navigation URL to onLoad.
// URLSearchParams would decode them before the page gets to read them.
function appPageQuery(url: string) {
  const [path, search] = url.split('?')
  const query = Object.fromEntries(search.split('&').map(pair => pair.split('=')))
  return { ...query, keyword: pageSearchKeyword(query, path) }
}

describe('page search keywords', () => {
  it('restores the home product search in the App mall input and filter', () => {
    const route = buildSearchResultsUrl('编程小车', 'PRODUCT', true)
    expect(parseMallCatalogTarget(appPageQuery(route)).keyword).toBe('编程小车')
  })

  it.each(['SERVICE', 'ACTIVITY', 'VENUE', 'CONTENT', 'ALL'] as const)(
    'restores App %s results and the search box before applying the character limit',
    scope => {
      const target = { scope, keyword: '机器人编程' }
      const route = buildSearchResultsUrl(target.keyword, scope)
      expect(parseSearchTarget(appPageQuery(route))).toEqual(target)
      expect(parseSearchTarget(appPageQuery(buildSearchPreUrl(target)))).toEqual(target)
    },
  )

  it('decodes App keywords only once, keeping literal percent escapes and separators', () => {
    const keyword = '型号%20A & 100%+'
    expect(appPageQuery(buildSearchResultsUrl(keyword, 'PRODUCT', true)).keyword).toBe(keyword)
  })

  it.each(['100%', '%ZZ', '%E7%BC'])('keeps an unparseable App keyword intact: %s', keyword => {
    expect(pageSearchKeyword({ keyword }, MALL_CATALOG_PATH)).toBe(keyword)
  })

  it('keeps the decoded H5 value when the browser hash belongs to another page', () => {
    vi.stubGlobal('window', { location: { hash: '#/pages/home/index' } })
    try {
      const keyword = '型号%20A'
      expect(pageSearchKeyword({ keyword }, MALL_CATALOG_PATH)).toBe(keyword)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
