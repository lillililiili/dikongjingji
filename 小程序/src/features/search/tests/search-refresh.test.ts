import { compileScript, parse } from '@vue/compiler-sfc'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

import searchIndexHostSource from '../../../pages/search/index.vue?raw'
import searchResultsHostSource from '../../../pages/search/results.vue?raw'
import { pageSearchKeyword } from '../../../shared/search/page-search-keyword'
import * as contentView from '../../content/application/content-view'
import * as discoverFeed from '../../content/application/discover-feed'
import * as videoView from '../../content/application/video-view'
import * as contentRoutes from '../../content/navigation/content-routes'
import { CITY, articleCard } from '../../content/tests/content-fixtures'
import { buildPortalSearchUrl } from '../../inspection/application/portal/build-portal-navigation'
import { searchCityOrDefault } from '../application/search-city'
import * as searchView from '../application/search-view'
import * as searchDomain from '../domain/search'
import type { SearchResult } from '../domain/search'
import * as searchRoutes from '../navigation/search-routes'
import discoverResultsSource from '../presentation/DiscoverSearchResults.vue?raw'
import searchResultsSource from '../presentation/SearchResultsPage.vue?raw'

function compileSfcSetup(source: string, filename: string, deps: Record<string, unknown>) {
  const compiled = compileScript(parse(source, { filename }).descriptor, { id: filename })
  const js = transpileModule(compiled.content, {
    compilerOptions: { esModuleInterop: true, module: ModuleKind.CommonJS, target: ScriptTarget.ES2020 },
  }).outputText
  const mod = { exports: {} as { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } }
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])
  return mod.exports.default!.setup!
}

describe('搜索结果页返回静默刷新（移除已下线图文）', () => {
  beforeEach(() => {
    vi.stubGlobal('uni', { pageScrollTo: vi.fn() })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('passes the original App service search to 到巡检服务目录里筛选', () => {
    const navigateTo = vi.fn()
    vi.stubGlobal('uni', { navigateTo })
    const onLoad = vi.fn()
    const setup = compileSfcSetup(searchResultsHostSource, 'results.vue', {
      vue: Vue,
      '@dcloudio/uni-app': { onLoad, onShow: vi.fn(), onPageScroll: vi.fn() },
      '@/shared/city/state/current-city': { useCurrentCityStore: () => ({ currentCity: { code: CITY } }) },
      '@/shared/search/page-search-keyword': { pageSearchKeyword },
      '@/features/search/application/search-city': { searchCityOrDefault },
      '@/features/search/application/search-preview': { SEARCH_PREVIEW_ENABLED: true },
      '@/features/search/navigation/search-routes': searchRoutes,
      '@/features/mall/application/mall-preview': { MALL_PREVIEW_ENABLED: true },
      '@/features/inspection/application/portal/build-portal-navigation': { buildPortalSearchUrl },
    })
    const page = setup({}, { expose: vi.fn() }) as { openChannel(scope: 'SERVICE'): void }
    const route = searchRoutes.buildSearchResultsUrl('机器狗', 'SERVICE')
    const query = Object.fromEntries(route.split('?')[1].split('&').map(pair => pair.split('=')))
    onLoad.mock.calls[0][0](query)
    page.openChannel('SERVICE')
    expect(navigateTo).toHaveBeenCalledWith({ url: buildPortalSearchUrl(CITY, '机器狗') })
  })

  it('DiscoverSearchResults silently refreshes on return without flashing loading and drops offlined articles', async () => {
    let onlineIds = ['case-dog', 'know-robot']
    const calls: number[] = []
    const loadFeed = vi.fn(async (_channel: string, _city: string, page: number) => {
      calls.push(page)
      return {
        items: onlineIds.map((id) => articleCard({ articleId: id })),
        total: onlineIds.length,
        hasMore: false,
      }
    })

    const setup = compileSfcSetup(discoverResultsSource, 'DiscoverSearchResults.vue', {
      vue: { ...Vue, onBeforeUnmount: () => undefined },
      '@/features/content/application/content-view': contentView,
      '@/features/content/application/discover-feed': discoverFeed,
      '@/features/content/application/video-view': videoView,
      '@/features/content/data/content-api-client': { contentApi: { loadFeed } },
      '@/features/content/navigation/content-routes': contentRoutes,
      '@/features/content/presentation/shared/ContentThumb.vue': {},
      '../application/search-view': searchView,
      './SearchHighlight.vue': {},
    })

    let exposed!: { searchNow(): void; refresh(): void; loadMore(): Promise<void> }
    const bindings = setup(
      { cityCode: CITY, channel: 'RECOMMEND', keyword: '机器狗' },
      { emit: () => undefined, expose: (api: typeof exposed) => { exposed = api } },
    ) as { feed: Vue.Ref<discoverFeed.DiscoverFeedState> }

    // Initial onShow before search finishes must not send an extra request.
    exposed.refresh()
    expect(calls).toEqual([])

    exposed.searchNow()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.feed.value.entries.map((e) => e.articleId)).toEqual(['case-dog', 'know-robot'])

    // Article taken offline in Admin; returning to search page refreshes silently and removes it.
    onlineIds = ['know-robot']
    exposed.refresh()
    expect(bindings.feed.value.status).toBe('ready')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.feed.value.entries.map((e) => e.articleId)).toEqual(['know-robot'])
  })

  it('SearchResultsPage silently refreshes on return without flashing loading, drops offlined articles, and keeps list on error', async () => {
    let onlineTitles = ['一台机器狗如何完成园区夜间巡逻', '给孩子选编程机器人，看这 5 点']
    let shouldFail = false
    let searchCalls = 0

    const search = vi.fn(async (): Promise<SearchResult> => {
      searchCalls += 1
      if (shouldFail) throw new Error('offline')
      return {
        cityCode: CITY,
        keyword: '机器狗',
        scope: 'ALL',
        correction: null,
        products: { total: 0, items: [] },
        services: { total: 0, items: [] },
        activities: { total: 0, items: [] },
        contents: {
          total: onlineTitles.length,
          items: onlineTitles.map((title, idx) => articleCard({ articleId: `a-${idx}`, title })),
        },
        venues: { total: 0, items: [] },
      }
    })

    const setup = compileSfcSetup(searchResultsSource, 'SearchResultsPage.vue', {
      vue: Vue,
      '@/features/mall/application/mall-preview': { MALL_PREVIEW_ENABLED: true },
      '@/shared/ui/LineIcon.vue': {},
      '@/shared/ui/mp-nav-metrics': { mpStatusBarStyle: () => ({}), mpCapsuleBarStyle: () => ({}) },
      '../application/search-view': searchView,
      '../domain/search': searchDomain,
      './SearchHighlight.vue': {},
      './SearchScopeTabs.vue': {},
    })

    let exposed!: { refresh(): void }
    const bindings = setup(
      { api: { search }, cityCode: CITY, keyword: '机器狗', initialScope: 'ALL' },
      { emit: () => undefined, expose: (api: typeof exposed) => { exposed = api } },
    ) as {
      state: Vue.Ref<{ kind: string }>
      groups: Vue.ComputedRef<searchView.SearchGroupView[]>
    }

    // Immediate onShow while initial load is in flight must not double-fetch.
    exposed.refresh()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(searchCalls).toBe(1)
    expect(bindings.groups.value.find((g) => g.scope === 'CONTENT')?.rows.map((r) => r.name)).toEqual([
      '一台机器狗如何完成园区夜间巡逻',
      '给孩子选编程机器人，看这 5 点',
    ])

    // Article taken offline; returning via navigateBack refreshes silently without skeleton flash.
    onlineTitles = ['给孩子选编程机器人，看这 5 点']
    exposed.refresh()
    expect(bindings.state.value.kind).toBe('ready')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.groups.value.find((g) => g.scope === 'CONTENT')?.rows.map((r) => r.name)).toEqual([
      '给孩子选编程机器人，看这 5 点',
    ])

    // Transient network failure during silent refresh preserves existing results.
    shouldFail = true
    exposed.refresh()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.state.value.kind).toBe('ready')
    expect(bindings.groups.value.find((g) => g.scope === 'CONTENT')?.rows).toHaveLength(1)
  })

  it('wires onShow refresh in both search host pages', () => {
    expect(searchIndexHostSource).toContain('searchPage.value?.refresh()')
    expect(searchResultsHostSource).toContain('onShow(() => resultsPage.value?.refresh())')
  })
})
