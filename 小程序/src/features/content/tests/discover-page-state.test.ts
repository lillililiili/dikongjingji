import { compileScript, parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'
import * as discoverEntry from '@/app-shell/navigation/discover-entry'

import { useCurrentCityStore } from '../../../shared/city/state/current-city'
import * as contentView from '../application/content-view'
import * as discoverFeed from '../application/discover-feed'
import * as contentDomain from '../domain/content'
import type { DiscoverChannel } from '../domain/content'
import discoverPageSource from '../presentation/discover/ContentDiscoverPage.vue?raw'
import videoCardSource from '../presentation/discover/DiscoverVideoCard.vue?raw'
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
          items: slice.map((id) => articleCard({ articleId: id, title: id === 'k3' ? '新手操作指南' : '机器人行业数据', kind: 'KNOWLEDGE' })),
          total: knowledgeItems.length,
          hasMore: page === 1 && knowledgeItems.length > 2,
        }
      }
      return {
        items: [articleCard({ articleId: `${channel.toLowerCase()}-${page}` })],
        total: 1,
        hasMore: false,
      }
    })

    const compiled = compileScript(parse(discoverPageSource, { filename: 'ContentDiscoverPage.vue' }).descriptor, {
      id: 'discover-page-state-test',
    })
    const js = transpileModule(compiled.content, {
      compilerOptions: { esModuleInterop: true, module: ModuleKind.CommonJS, target: ScriptTarget.ES2020 },
    }).outputText

    const deps: Record<string, unknown> = {
      '@/app-shell/navigation/discover-entry': discoverEntry,
      '@/features/circle/preview': { preview: true, syncPreviewAccount: vi.fn() },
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
          locationDenied: Vue.ref(false),
          open: vi.fn(),
          close: vi.fn(),
          loadDirectory: vi.fn(),
          relocate: vi.fn(),
          openLocationSetting: vi.fn(),
          select: vi.fn(),
        }),
      },
      '@/shared/city/state/current-city': { useCurrentCityStore },
      '@/shared/platform/video-prefs': {
        readDismissedDiscoverIds: () => [],
        dismissDiscoverCard: (id: string) => [id],
      },
      '@/shared/ui/LineIcon.vue': {},
      '@/shared/ui/mp-nav-metrics': { mpBelowCapsuleStyle: () => ({}) },
      '../../application/content-view': contentView,
      '../../application/discover-feed': discoverFeed,
      '../../application/video-share': { extractShareCode: () => null },
      '../../data/content-api-client': { contentApi: { loadFeed } },
      '../../data/content-video-api-client': { contentVideoApi: { resolveShareCode: vi.fn() } },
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
      pickTab(next: DiscoverChannel | 'CIRCLE'): void
      selectedTab: Vue.ComputedRef<string>
      selectChannel(next: DiscoverChannel): void
      selectSection(next: contentView.NewsSection): void
      visibleEntries: Vue.ComputedRef<{ articleId: string }[]>
    }

    // Immediate onShow while initial RECOMMEND load is still in flight should NOT double-fetch.
    exposed.refresh()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls).toEqual([{ channel: 'RECOMMEND', cityCode: CITY, page: 1 }])

    // Switch to KNOWLEDGE, load page 2, and scroll down to 420px.
    bindings.selectChannel('KNOWLEDGE')
    await new Promise((resolve) => setTimeout(resolve, 0))
    // The first page has no matching title. Selecting the section loads the next page.
    bindings.selectSection('技术')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.visibleEntries.value.map(item => item.articleId)).toEqual(['k3'])
    bindings.selectSection('全部')
    expect(bindings.visibleEntries.value).toHaveLength(3)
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

    exposed.setScrollTop(380)
    const beforeCircle = calls.length
    bindings.pickTab('CIRCLE')
    expect(bindings.selectedTab.value).toBe('CIRCLE')
    exposed.loadMore()
    exposed.refresh()
    bindings.pickTab('KNOWLEDGE')
    await Vue.nextTick()
    expect(pageScrollTo).toHaveBeenCalledWith({ scrollTop: 380, duration: 0 })
    expect(calls).toHaveLength(beforeCircle)

    // Re-tapping active KNOWLEDGE tab scrolls smoothly to top and refreshes.
    pageScrollTo.mockClear()
    bindings.selectChannel('KNOWLEDGE')
    expect(pageScrollTo).toHaveBeenCalledWith({ scrollTop: 0, duration: 200 })
  })

  it('defers city-switch reload and scrollTop reset while hidden on another tab until Discover onShow runs', async () => {
    const calls: Array<{ channel: DiscoverChannel; cityCode: string; page: number }> = []
    const loadFeed = vi.fn(async (channel: DiscoverChannel, cityCode: string, page: number) => {
      calls.push({ channel, cityCode, page })
      return {
        items: [articleCard({ articleId: `${cityCode}-${channel}-${page}` })],
        total: 1,
        hasMore: false,
      }
    })

    const compiled = compileScript(parse(discoverPageSource, { filename: 'ContentDiscoverPage.vue' }).descriptor, {
      id: 'discover-hidden-city-switch-test',
    })
    const js = transpileModule(compiled.content, {
      compilerOptions: { esModuleInterop: true, module: ModuleKind.CommonJS, target: ScriptTarget.ES2020 },
    }).outputText
    const deps: Record<string, unknown> = {
      '@/app-shell/navigation/discover-entry': discoverEntry,
      '@/features/circle/preview': { preview: false },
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
          locationDenied: Vue.ref(false),
          open: vi.fn(),
          close: vi.fn(),
          loadDirectory: vi.fn(),
          relocate: vi.fn(),
          openLocationSetting: vi.fn(),
          select: vi.fn(),
        }),
      },
      '@/shared/city/state/current-city': { useCurrentCityStore },
      '@/shared/platform/video-prefs': {
        readDismissedDiscoverIds: () => [],
        dismissDiscoverCard: (id: string) => [id],
      },
      '@/shared/ui/LineIcon.vue': {},
      '@/shared/ui/mp-nav-metrics': { mpBelowCapsuleStyle: () => ({}) },
      '../../application/content-view': contentView,
      '../../application/discover-feed': discoverFeed,
      '../../application/video-share': { extractShareCode: () => null },
      '../../data/content-api-client': { contentApi: { loadFeed } },
      '../../data/content-video-api-client': { contentVideoApi: { resolveShareCode: vi.fn() } },
      '../../domain/content': contentDomain,
      '../shared/ContentThumb.vue': {},
      './DiscoverVideoCard.vue': {},
      '../../application/discover-video-entry': { channelStartVideo: vi.fn() },
    }

    const cityStore = useCurrentCityStore()
    cityStore.setCurrentCity({ code: CITY, name: '东营市' })
    const mod = { exports: {} as { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } }
    new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])

    let exposed!: {
      deactivate?: () => void
      refresh(): void
      setScrollTop(scrollTop: number): void
    }
    const bindings = mod.exports.default?.setup?.(
      {},
      { emit: () => undefined, expose: (api: typeof exposed) => { exposed = api } },
    ) as { feed: Vue.ComputedRef<discoverFeed.DiscoverFeedState> }

    await new Promise((resolve) => setTimeout(resolve, 0))
    exposed.setScrollTop(500)
    calls.length = 0
    pageScrollTo.mockClear()

    // User switches to 首页 tab -> Discover onHide calls deactivate(), then user changes city on 首页.
    exposed.deactivate?.()
    cityStore.setCurrentCity({ code: '370100', name: '济南市' })
    await Vue.nextTick()

    // Must NOT scroll the currently active 首页 tab or pre-consume the city transition while hidden.
    expect(pageScrollTo).not.toHaveBeenCalled()
    expect(calls).toEqual([])

    // User taps Discover tab -> onShow calls refresh() -> resets scrollTop to 0 and loads 370100.
    exposed.refresh()
    await Vue.nextTick()
    expect(pageScrollTo).toHaveBeenCalledWith({ scrollTop: 0, duration: 0 })
    expect(calls).toEqual([{ channel: 'RECOMMEND', cityCode: '370100', page: 1 }])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.feed.value.cityCode).toBe('370100')

    // An explicit home shortcut on an already mounted tab must request only the new channel.
    exposed.deactivate?.()
    calls.length = 0
    vi.stubGlobal('uni', { pageScrollTo, switchTab: vi.fn() })
    discoverEntry.openDiscoverChannel('VIDEO')
    exposed.refresh()
    await Vue.nextTick()
    expect(calls).toEqual([{ channel: 'VIDEO', cityCode: '370100', page: 1 }])
    expect(discoverEntry.takeDiscoverChannel()).toBeUndefined()
  })

  it('shows readership in knowledge rows and likes on recommendation cards', () => {
    expect(discoverPageSource).not.toContain('discover__row-date')
    expect(discoverPageSource).toMatch(/<DiscoverCount[^>]* readers \/>/)
    expect(videoCardSource).toMatch(/<DiscoverCount[^>]* video \/>/)
  })

  it('uses the same title fallback and priority as the HTML sections', () => {
    expect(['政策通知与新品', '机器人新品测评', '新品发布', '如何上手', '行业观察'].map(contentView.newsSection))
      .toEqual(['政策', '测评', '新品', '技术', '行业'])
  })

  it('wraps continuous alphanumeric titles in waterfall cards and clamps row titles to two lines on discover', () => {
    expect(discoverPageSource).toMatch(/\.discover__card-title\s*\{[^}]*overflow-wrap:\s*anywhere;/)
    expect(videoCardSource).toMatch(/\.video-card__title\s*\{[^}]*overflow-wrap:\s*anywhere;/)
    expect(discoverPageSource).toMatch(
      /\.discover__row-title\s*\{[^}]*display:\s*-webkit-box;[^}]*overflow:\s*hidden;[^}]*overflow-wrap:\s*anywhere;[^}]*-webkit-box-orient:\s*vertical;[^}]*-webkit-line-clamp:\s*2;/,
    )
  })
})
