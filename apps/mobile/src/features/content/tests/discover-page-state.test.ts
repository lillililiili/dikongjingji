import { compileScript, parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

import { useCurrentCityStore } from '../../../shared/city/state/current-city'
import * as contentView from '../application/content-view'
import * as discoverFeed from '../application/discover-feed'
import * as contentDomain from '../domain/content'
import type { DiscoverChannel } from '../domain/content'
import discoverPageSource from '../presentation/discover/ContentDiscoverPage.vue?raw'
import videoCardSource from '../presentation/discover/DiscoverVideoCard.vue?raw'
import topicPageSource from '../presentation/topic/ContentTopicPage.vue?raw'
import { CITY, articleCard } from './content-fixtures'

describe('ContentDiscoverPage 频道独立缓存、滚动位置记忆与返回静默刷新', () => {
  const pageScrollTo = vi.fn()

  beforeEach(() => {
    setActivePinia(createPinia())
    pageScrollTo.mockReset()
    vi.stubGlobal('uni', { pageScrollTo })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('retains loaded pages and scrollTop across tabs, refreshes silently on return, and scrolls to top on active tab re-tap', async () => {
    const calls: Array<{ channel: DiscoverChannel; cityCode: string; page: number }> = []
    let knowledgeItems = ['k1', 'k2', 'k3']

    const loadFeed = vi.fn(async (channel: DiscoverChannel, cityCode: string, page: number) => {
      calls.push({ channel, cityCode, page })
      if (channel === 'KNOWLEDGE') {
        const slice = page === 1 ? knowledgeItems.slice(0, 2) : knowledgeItems.slice(2)
        return {
          items: slice.map((id) => articleCard({ articleId: id, kind: 'KNOWLEDGE' })),
          total: knowledgeItems.length,
          hasMore: page === 1 && knowledgeItems.length > 2,
          topics: [],
        }
      }
      return {
        items: [articleCard({ articleId: `${channel.toLowerCase()}-${page}` })],
        total: 1,
        hasMore: false,
        topics: [],
      }
    })

    const compiled = compileScript(parse(discoverPageSource, { filename: 'ContentDiscoverPage.vue' }).descriptor, {
      id: 'discover-page-state-test',
    })
    const js = transpileModule(compiled.content, {
      compilerOptions: { esModuleInterop: true, module: ModuleKind.CommonJS, target: ScriptTarget.ES2020 },
    }).outputText

    const deps: Record<string, unknown> = {
      vue: Vue,
      '@/features/inspection/data/service-flow/uni-booking-http-client': { platformCityApi: { load: vi.fn() } },
      '@/shared/city/presentation/CitySelectionSheet.vue': {},
      '@/shared/city/presentation/use-city-sheet': {
        useCitySheet: () => ({
          isOpen: Vue.ref(false),
          directory: Vue.ref(null),
          isLoading: Vue.ref(false),
          error: Vue.ref(''),
          recentCities: Vue.ref([]),
          isRelocating: Vue.ref(false),
          open: vi.fn(),
          close: vi.fn(),
          loadDirectory: vi.fn(),
          relocate: vi.fn(),
          select: vi.fn(),
        }),
      },
      '@/shared/city/state/current-city': { useCurrentCityStore },
      '@/shared/ui/LineIcon.vue': {},
      '../../application/content-view': contentView,
      '../../application/discover-feed': discoverFeed,
      '../../data/content-api-client': { contentApi: { loadFeed } },
      '../../domain/content': contentDomain,
      '../shared/ContentThumb.vue': {},
      './DiscoverVideoCard.vue': {},
    }

    useCurrentCityStore().setCurrentCity({ code: CITY, name: '东营市' })
    const mod = { exports: {} as { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } }
    new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])

    let exposed!: { loadMore(): void; refresh(): void; setScrollTop(scrollTop: number): void }
    const bindings = mod.exports.default?.setup?.(
      {},
      { emit: () => undefined, expose: (api: typeof exposed) => { exposed = api } },
    ) as {
      feed: Vue.ComputedRef<discoverFeed.DiscoverFeedState>
      selectChannel(next: DiscoverChannel): void
    }

    // Immediate onShow while initial RECOMMEND load is still in flight should NOT double-fetch.
    exposed.refresh()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls).toEqual([{ channel: 'RECOMMEND', cityCode: CITY, page: 1 }])

    // Switch to KNOWLEDGE, load page 2, and scroll down to 420px.
    bindings.selectChannel('KNOWLEDGE')
    await new Promise((resolve) => setTimeout(resolve, 0))
    exposed.loadMore()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.feed.value.entries.map((e) => e.articleId)).toEqual(['k1', 'k2', 'k3'])
    exposed.setScrollTop(420)

    // Switch to VIDEO and back to KNOWLEDGE: keeps 2 pages and restores scrollTop = 420.
    bindings.selectChannel('VIDEO')
    await new Promise((resolve) => setTimeout(resolve, 0))
    pageScrollTo.mockClear()
    bindings.selectChannel('KNOWLEDGE')
    await Vue.nextTick()
    expect(bindings.feed.value.entries.map((e) => e.articleId)).toEqual(['k1', 'k2', 'k3'])
    expect(pageScrollTo).toHaveBeenCalledWith({ scrollTop: 420, duration: 0 })
    await new Promise((resolve) => setTimeout(resolve, 0))

    // Admin takes k2 offline; user returns from detail page (onShow -> refresh()) and k2 disappears silently.
    knowledgeItems = ['k1', 'k3']
    exposed.refresh()
    expect(bindings.feed.value.status).toBe('ready')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.feed.value.entries.map((e) => e.articleId)).toEqual(['k1', 'k3'])

    // Re-tapping active KNOWLEDGE tab scrolls smoothly to top and refreshes.
    pageScrollTo.mockClear()
    bindings.selectChannel('KNOWLEDGE')
    expect(pageScrollTo).toHaveBeenCalledWith({ scrollTop: 0, duration: 200 })
  })

  it('aligns knowledge row date typography with recommend card date typography', () => {
    expect(discoverPageSource).toMatch(/\.discover__card-meta\s*\{[^}]*color:\s*#738096;[^}]*font-size:\s*12px;/)
    expect(discoverPageSource).toMatch(/\.discover__row-date\s*\{[^}]*color:\s*#738096;[^}]*font-size:\s*12px;[^}]*font-weight:\s*400;/)
  })

  it('wraps continuous alphanumeric titles in waterfall cards and clamps row titles to two lines across discover and topic pages', () => {
    expect(discoverPageSource).toMatch(/\.discover__card-title\s*\{[^}]*overflow-wrap:\s*anywhere;/)
    expect(videoCardSource).toMatch(/\.video-card__title\s*\{[^}]*overflow-wrap:\s*anywhere;/)
    expect(discoverPageSource).toMatch(
      /\.discover__row-title\s*\{[^}]*display:\s*-webkit-box;[^}]*overflow:\s*hidden;[^}]*overflow-wrap:\s*anywhere;[^}]*-webkit-box-orient:\s*vertical;[^}]*-webkit-line-clamp:\s*2;/,
    )
    expect(topicPageSource).toMatch(
      /\.topic__article-title\s*\{[^}]*display:\s*-webkit-box;[^}]*overflow:\s*hidden;[^}]*overflow-wrap:\s*anywhere;[^}]*-webkit-box-orient:\s*vertical;[^}]*-webkit-line-clamp:\s*2;/,
    )
  })

  it('clamps topic banner text on discover recommend feed and wraps full title and subtitle on topic detail page', () => {
    expect(discoverPageSource).toContain('<text class="discover__topic-publisher">{{ topic.publisher.name }}</text>')
    expect(discoverPageSource).toMatch(
      /\.discover__topic-title\s*\{[^}]*display:\s*-webkit-box;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;[^}]*overflow-wrap:\s*anywhere;[^}]*-webkit-box-orient:\s*vertical;[^}]*-webkit-line-clamp:\s*2;/,
    )
    expect(discoverPageSource).toMatch(
      /\.discover__topic-sub\s*\{[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/,
    )
    expect(discoverPageSource).toMatch(
      /\.discover__topic-publisher\s*\{[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/,
    )

    expect(topicPageSource).toContain('<text class="topic__publisher" data-testid="content-topic-publisher">{{ topic.publisher.name }}</text>')
    expect(topicPageSource).toMatch(/\.topic__hero\s*\{[^}]*margin:\s*12px 16px 0;[^}]*overflow:\s*hidden;[^}]*border-radius:\s*20px;/)
    expect(topicPageSource).toMatch(/\.topic__title\s*\{[^}]*max-width:\s*100%;[^}]*overflow-wrap:\s*anywhere;/)
    expect(topicPageSource).not.toMatch(/\.topic__title\s*\{[^}]*-webkit-line-clamp:/)
    expect(topicPageSource).toMatch(/\.topic__subtitle\s*\{[^}]*max-width:\s*100%;[^}]*overflow-wrap:\s*anywhere;/)
    expect(topicPageSource).not.toMatch(/\.topic__subtitle\s*\{[^}]*-webkit-line-clamp:/)
    expect(topicPageSource).toMatch(
      /\.topic__publisher\s*\{[^}]*display:\s*-webkit-box;[^}]*overflow:\s*hidden;[^}]*overflow-wrap:\s*anywhere;[^}]*-webkit-box-orient:\s*vertical;[^}]*-webkit-line-clamp:\s*2;/,
    )
    expect(topicPageSource).toMatch(
      /\.topic__hero-image\s*\{[^}]*width:\s*44%;[^}]*max-width:\s*168px;[^}]*height:\s*auto;[^}]*min-height:\s*190px;/,
    )
  })
})
