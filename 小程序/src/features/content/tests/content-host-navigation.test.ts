import { compileScript, parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

import * as stackNav from '../../../app-shell/navigation/content-stack-navigation'
import { openContentOrAuthorPage, type StackPageEntry } from '../../../app-shell/navigation/content-stack-navigation'
import articleHostSource from '../../../pages/content/article.vue?raw'
import myVideosHostSource from '../../../pages/content/my-videos.vue?raw'
import publishHostSource from '../../../pages/content/publish.vue?raw'
import videoFeedHostSource from '../../../pages/content/video-feed.vue?raw'
import videoHostSource from '../../../pages/content/video.vue?raw'
import writeHostSource from '../../../pages/content/write.vue?raw'
import merchantHostSource from '../../../pages/mall/merchant.vue?raw'
import { ApiRequestError } from '../../../shared/http/public-api-request'
import * as contentRefs from '../application/content-refs'
import * as contentView from '../application/content-view'
import * as videoPublish from '../application/video-publish'
import * as videoView from '../application/video-view'
import * as contentRoutes from '../navigation/content-routes'
import * as creatorNav from '../navigation/creator-stack-navigation'
import mySubmissionsSource from '../presentation/publish/MyVideoSubmissionsPage.vue?raw'
import articleDetailSource from '../presentation/article/ContentArticlePage.vue?raw'
import videoDetailSource from '../presentation/video/ContentVideoPage.vue?raw'

const ARTICLE_A = '/pages/content/article?articleId=f3000000-0000-4000-8000-000000000005&cityCode=370500'
const VIDEO_A = '/pages/content/video?videoId=f3200000-0000-4000-8000-000000000001&cityCode=370500'
const MERCHANT_A = '/pages/mall/merchant?merchantId=c1000000-0000-4000-8000-000000000001&cityCode=370500'
const PRODUCT_A = '/pages/mall/product?productId=c2000000-0000-4000-8000-000000000101&cityCode=370500'

describe('content and merchant bidirectional stack navigation (2A)', () => {
  it('wires article, video and merchant host pages to openContentOrAuthorPage', () => {
    expect(articleHostSource).toContain('openContentOrAuthorPage(')
    expect(videoHostSource).toContain('openContentOrAuthorPage(')
    expect(merchantHostSource).toContain('openContentOrAuthorPage(')
  })

  it('navigates back instead of pushing a duplicate when previous H5 page matches target URL', () => {
    const navigateBack = vi.fn()
    const navigateTo = vi.fn()
    const redirectTo = vi.fn()
    const pages: StackPageEntry[] = [
      { route: 'pages/discover/index', $page: { fullPath: '/pages/discover/index' } },
      { route: 'pages/content/article', $page: { fullPath: ARTICLE_A } },
      { route: 'pages/mall/merchant', $page: { fullPath: MERCHANT_A } },
    ]

    openContentOrAuthorPage(ARTICLE_A, { getPages: () => pages, navigateBack, navigateTo, redirectTo })

    expect(navigateBack).toHaveBeenCalledTimes(1)
    expect(navigateTo).not.toHaveBeenCalled()
    expect(redirectTo).not.toHaveBeenCalled()
  })

  it('navigates back when previous App-Plus page matches target via route + options regardless of param order', () => {
    const navigateBack = vi.fn()
    const navigateTo = vi.fn()
    const pages: StackPageEntry[] = [
      { route: 'pages/discover/index' },
      {
        route: 'pages/mall/merchant',
        options: { cityCode: '370500', merchantId: 'c1000000-0000-4000-8000-000000000001' },
      },
      {
        route: 'pages/content/video',
        options: { videoId: 'f3200000-0000-4000-8000-000000000001', cityCode: '370500' },
      },
    ]

    openContentOrAuthorPage(MERCHANT_A, { getPages: () => pages, navigateBack, navigateTo })

    expect(navigateBack).toHaveBeenCalledTimes(1)
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('pushes normally for a different article and preserves product -> merchant -> product push semantics', () => {
    const navigateBack = vi.fn()
    const navigateTo = vi.fn()
    const fromProductStack: StackPageEntry[] = [
      { route: 'pages/mall/product', $page: { fullPath: PRODUCT_A } },
      { route: 'pages/mall/merchant', $page: { fullPath: MERCHANT_A } },
    ]

    openContentOrAuthorPage(PRODUCT_A, {
      getPages: () => fromProductStack,
      returnTargets: ['/pages/content/article', '/pages/content/video'],
      navigateBack,
      navigateTo,
    })
    openContentOrAuthorPage(VIDEO_A, {
      getPages: () => [
        { route: 'pages/content/article', $page: { fullPath: ARTICLE_A } },
        { route: 'pages/mall/merchant', $page: { fullPath: MERCHANT_A } },
      ],
      returnTargets: ['/pages/content/article', '/pages/content/video'],
      navigateBack,
      navigateTo,
    })

    expect(navigateBack).not.toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledTimes(2)
  })

  it('falls back to redirectTo when stack reaches the 10-page native ceiling or navigateTo fails', () => {
    const navigateBack = vi.fn()
    const redirectTo = vi.fn()
    const tenPages: StackPageEntry[] = Array.from({ length: 10 }, (_, idx) => ({
      route: 'pages/content/article',
      $page: { fullPath: `/pages/content/article?articleId=${idx}&cityCode=370500` },
    }))

    openContentOrAuthorPage(MERCHANT_A, {
      getPages: () => tenPages,
      navigateBack,
      navigateTo: vi.fn(),
      redirectTo,
    })
    expect(redirectTo).toHaveBeenCalledWith({ url: MERCHANT_A })

    const redirectOnFail = vi.fn()
    openContentOrAuthorPage(MERCHANT_A, {
      getPages: () => [{ route: 'pages/discover/index' }],
      navigateBack,
      navigateTo: ({ fail }) => fail?.(),
      redirectTo: redirectOnFail,
    })
    expect(redirectOnFail).toHaveBeenCalledWith({ url: MERCHANT_A })
  })

  it('routes article missing-state browse action through goBack so pushed pages pop instead of wiping stack', () => {
    expect(articleHostSource).toMatch(/function browse\(\): void \{\s*goBack\(\)\s*\}/)
  })

  it('wires video-feed open() through openContentOrAuthorPage and pops back from video stream() when previous page is same-city video-feed', () => {
    expect(videoFeedHostSource).toContain('openContentOrAuthorPage(url)')

    let onLoadHook: ((query?: Record<string, unknown>) => void) | undefined
    let onHideHook: (() => void) | undefined
    let onShowHook: (() => void) | undefined
    let currentToken: string | null = null
    let pages: StackPageEntry[] = []
    const navigateBack = vi.fn()
    const openSpy = vi.fn()
    const refreshSpy = vi.fn()

    vi.stubGlobal('getCurrentPages', () => pages)
    vi.stubGlobal('uni', { navigateBack, switchTab: vi.fn(), redirectTo: vi.fn() })

    try {
      const { descriptor } = parse(videoHostSource, { filename: 'video.vue' })
      const compiled = compileScript(descriptor, { id: 'video-host-test' })
      const js = transpileModule(compiled.content, {
        compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
      }).outputText

      const deps: Record<string, unknown> = {
        vue: Vue,
        '@dcloudio/uni-app': {
          onLoad: (fn: (query?: Record<string, unknown>) => void) => { onLoadHook = fn },
          onHide: (fn: () => void) => { onHideHook = fn },
          onShow: (fn: () => void) => { onShowHook = fn },
          onShareAppMessage: () => undefined,
          onShareTimeline: () => undefined,
        },
        '@/shared/platform/share': { buildMpShareAppMessage: () => ({}), buildMpShareTimeline: () => ({}) },
        '@/app-shell/navigation/content-stack-navigation': { ...stackNav, openContentOrAuthorPage: openSpy },
        '@/features/content/application/content-preview': { CONTENT_PREVIEW_ENABLED: true },
        '@/features/content/data/content-video-api-client': { contentVideoApi: {} },
        '@/features/content/navigation/content-routes': contentRoutes,
        '@/features/content/presentation/shared/ContentUnavailable.vue': {},
        '@/features/content/presentation/video/ContentVideoPage.vue': {},
        '@/features/inspection/application/service-flow/booking-auth-context': {
          getBookingAuthContext: () => ({ getAccessToken: () => currentToken }),
        },
        '@/features/inspection/navigation/inspection-routes': {
          buildInspectionLoginUrl: (url: string) => `/login?returnUrl=${encodeURIComponent(url)}`,
        },
      }
      const mod: { exports: { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } } = { exports: {} }
      new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])
      const bindings = mod.exports.default?.setup?.({}, { expose: () => undefined }) as {
        accessToken: Vue.Ref<string | null>
        detail: Vue.Ref<{ refresh(token?: string | null): Promise<void> } | null>
        stream(videoId: string): void
      }

      onLoadHook?.({ videoId: 'v2', cityCode: '370500' })
      bindings.detail.value = { refresh: refreshSpy }
      expect(bindings.accessToken.value).toBeNull()

      // Initial onShow without prior onHide updates token without triggering redundant refresh.
      onShowHook?.()
      expect(refreshSpy).not.toHaveBeenCalled()

      // 1) Previous H5 page is same-city video-feed (even if started at v1 and swiped to v2) -> navigateBack().
      pages = [
        { route: 'pages/discover/index', $page: { fullPath: '/pages/discover/index' } },
        { route: 'pages/content/video-feed', $page: { fullPath: '/pages/content/video-feed?cityCode=370500&videoId=v1' } },
        { route: 'pages/content/video', $page: { fullPath: '/pages/content/video?videoId=v2&cityCode=370500' } },
      ]
      bindings.stream('v2')
      expect(navigateBack).toHaveBeenCalledTimes(1)
      expect(openSpy).not.toHaveBeenCalled()

      // 2) Previous App-Plus page is same-city video-feed -> navigateBack().
      navigateBack.mockClear()
      pages = [
        { route: 'pages/content/video-feed', options: { cityCode: '370500', videoId: 'v1' } },
        { route: 'pages/content/video', options: { videoId: 'v2', cityCode: '370500' } },
      ]
      bindings.stream('v2')
      expect(navigateBack).toHaveBeenCalledTimes(1)
      expect(openSpy).not.toHaveBeenCalled()

      // 3) Previous page is my-videos (or different city video-feed) -> routes through openContentOrAuthorPage.
      navigateBack.mockClear()
      pages = [
        { route: 'pages/content/my-videos', $page: { fullPath: '/pages/content/my-videos' } },
        { route: 'pages/content/video', $page: { fullPath: '/pages/content/video?videoId=v2&cityCode=370500' } },
      ]
      bindings.stream('v2')
      expect(navigateBack).not.toHaveBeenCalled()
      expect(openSpy).toHaveBeenCalledWith('/pages/content/video-feed?cityCode=370500&videoId=v2')

      // 4) Child-page login followed by return (onHide -> onShow) updates accessToken and passes it to silent refresh.
      onHideHook?.()
      currentToken = 'fresh-token-after-child-login'
      onShowHook?.()
      expect(bindings.accessToken.value).toBe('fresh-token-after-child-login')
      expect(refreshSpy).toHaveBeenCalledWith('fresh-token-after-child-login')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('silently refreshes liked and likeCount on ContentVideoPage return without flashing loading state', async () => {
    setActivePinia(createPinia())
    let serverVideo = {
      videoId: 'v1',
      title: '无关联用户视频',
      author: { kind: 'USER' as const, organizationId: null, name: '王**' },
      sponsored: false,
      cityCode: '370500',
      coverImage: null,
      sample: false,
      publishedAt: '2026-12-16T02:00:00Z',
      durationSeconds: 45,
      orientation: 'PORTRAIT' as const,
      playUrl: 'https://cdn.example/v1.mp4',
      caption: null,
      tags: [],
      refs: [],
      likeCount: 3,
      commentCount: 1,
      liked: false,
      followingAuthor: false,
    }
    let throwMissing = false
    const loadVideo = vi.fn(async () => {
      if (throwMissing) throw new ApiRequestError('not found', 404, 'CONTENT_NOT_FOUND')
      return { ...serverVideo }
    })

    const { descriptor } = parse(videoDetailSource, { filename: 'ContentVideoPage.vue' })
    const compiled = compileScript(descriptor, { id: 'content-video-page-test' })
    const js = transpileModule(compiled.content, {
      compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
    }).outputText

    const deps: Record<string, unknown> = {
      vue: { ...Vue, onBeforeUnmount: () => undefined },
      '@/features/favorite/application/favorite-preview': { FAVORITE_PREVIEW_ENABLED: true },
      '@/features/favorite/presentation/FavoriteButton.vue': {},
      '@/features/inspection/data/service-flow/uni-booking-http-client': {
        platformCityApi: { load: async () => ({ provinces: [] }) },
      },
      '@/features/inspection/application/service-flow/booking-auth-context': {
        getBookingAuthContext: () => ({ getAccessToken: () => null }),
      },
      '@/shared/city/state/current-city': await import('../../../shared/city/state/current-city'),
      '@/shared/http/public-api-request': { ApiRequestError },
      '@/shared/share/share-link': { buildShareLink: (path: string) => path },
      '@/shared/ui/AppHeadBacking.vue': {},
      '@/shared/ui/LineIcon.vue': {},
      '@/shared/ui/mp-nav-metrics': { mpFixedCapsuleTopStyle: () => ({}), mpFloatNavBarStyle: () => ({}) },
      '@/shared/platform/share': { setMpPageShare: () => undefined, clearMpPageShare: () => undefined },
      '@/shared/platform/browse-history': { recordBrowseHistory: () => undefined },
      '@/shared/platform/video-prefs': {
        readDismissedDiscoverIds: () => [],
        checkMpCellularVideoNotice: async () => ({ isCellular: false, networkType: 'wifi' }),
        readVideoPlaybackPosition: () => 0,
        saveVideoPlaybackPosition: () => undefined,
      },
      '../../application/content-refs': contentRefs,
      '../../application/content-view': contentView,
      '../../application/video-view': videoView,
      '../../data/content-linked-apis': { contentLinkedApis: {} },
      '../../navigation/content-routes': contentRoutes,
      '../shared/AuthorAvatar.vue': {},
      './DetailComments.vue': { default: {} },
      '../shared/PersonalFollow.vue': { default: {} },
        '../shared/WorkMenu.vue': { default: {} },
      './VideoShareSheet.vue': {},
    }

    let exposed: { refresh?: (token?: string | null) => Promise<void> } = {}
    const mod: { exports: { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } } = { exports: {} }
    new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])
    const bindings = mod.exports.default?.setup?.(
      {
        videoId: 'v1',
        cityCode: '370500',
        api: { loadVideo, setLiked: vi.fn(), loadShareCode: vi.fn() },
        accessToken: null,
      },
      {
        emit: () => undefined,
        expose: (api: { refresh?: (token?: string | null) => Promise<void> }) => { exposed = api },
      },
    ) as { state: Vue.Ref<{ kind: string; video?: typeof serverVideo }> }

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.state.value.kind).toBe('ready')
    expect(bindings.state.value.video?.liked).toBe(false)
    expect(bindings.state.value.video?.likeCount).toBe(3)

    // User liked in video-feed (or logged in on child page) and popped back -> silent refresh updates liked & count without 'loading'.
    serverVideo = { ...serverVideo, liked: true, likeCount: 4, commentCount: 2 }
    const refreshPromise = exposed.refresh?.('fresh-token')
    expect(bindings.state.value.kind).toBe('ready')
    await refreshPromise
    expect(loadVideo).toHaveBeenLastCalledWith('v1', '370500', 'fresh-token')
    expect(bindings.state.value.kind).toBe('ready')
    expect(bindings.state.value.video?.liked).toBe(true)
    expect(bindings.state.value.video?.likeCount).toBe(4)
    expect(bindings.state.value.video?.commentCount).toBe(2)

    // If offlined while away, silent refresh transitions to 'missing'.
    throwMissing = true
    await exposed.refresh?.('fresh-token')
    expect(bindings.state.value.kind).toBe('missing')
  })

  it('deduplicates my-videos and creator pages on submit/alternating clicks while preserving editor draft peek and onShow refresh', async () => {
    setActivePinia(createPinia())
    let currentToken: string | null = 'user-token'
    let pages: StackPageEntry[] = []
    const navigateBack = vi.fn()
    const navigateTo = vi.fn()
    const redirectTo = vi.fn((opts: { url: string; success?: () => void }) => opts.success?.())
    const showToast = vi.fn()

    vi.stubGlobal('getCurrentPages', () => pages)
    vi.stubGlobal('uni', { navigateBack, navigateTo, redirectTo, showToast, switchTab: vi.fn() })

    try {
      const currentCityMod = await import('../../../shared/city/state/current-city')

      let mineOnLoad: ((q?: Record<string, unknown>) => void) | undefined
      let mineOnHide: (() => void) | undefined
      let mineOnShow: (() => void) | undefined
      const compileHost = (source: string, filename: string, hooks: {
        onLoad?: (fn: (q?: Record<string, unknown>) => void) => void
        onHide?: (fn: () => void) => void
        onShow?: (fn: () => void) => void
      }) => {
        const { descriptor } = parse(source, { filename })
        const compiled = compileScript(descriptor, { id: filename })
        const js = transpileModule(compiled.content, {
          compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
        }).outputText
        const deps: Record<string, unknown> = {
          vue: Vue,
          '@dcloudio/uni-app': {
            onLoad: (fn: (q?: Record<string, unknown>) => void) => hooks.onLoad?.(fn),
            onHide: (fn: () => void) => hooks.onHide?.(fn),
            onShow: (fn: () => void) => hooks.onShow?.(fn),
            onReachBottom: () => undefined,
          },
          '@/app-shell/navigation/content-stack-navigation': stackNav,
          '@/features/content/application/content-preview': { CONTENT_PREVIEW_ENABLED: true },
          '@/features/content/application/use-publish-city-picker': {
            usePublishCityPicker: () => ({
              selectedCity: Vue.ref({ code: '370500', name: '东营市' }),
              locatedCityName: () => '',
              isOpen: Vue.ref(false),
              directory: Vue.ref(null),
              isLoading: Vue.ref(false),
              error: Vue.ref(''),
              isRelocating: Vue.ref(false),
              locationDenied: Vue.ref(false),
              recentCities: Vue.ref([]),
              open: vi.fn(),
              close: vi.fn(),
              select: vi.fn(),
              loadDirectory: vi.fn(),
              relocate: vi.fn(),
              openLocationSetting: vi.fn(),
            }),
          },
          '@/shared/city/presentation/CitySelectionSheet.vue': {},
          '@/features/content/data/video-submission-api-client': { videoSubmissionApi: {} },
          '@/features/content/data/knowledge-submission-api': { knowledgeSubmissionApi: { submit: vi.fn() } },
          '@/features/content/navigation/content-routes': contentRoutes,
          '@/features/content/navigation/creator-stack-navigation': creatorNav,
          '@/features/content/application/own-profile': { useOwnProfile: () => ({ value: null }), openProfileEditor: vi.fn() },
          '@/features/content/presentation/shared/ContentUnavailable.vue': {},
          '@/features/content/presentation/publish/MyVideoSubmissionsPage.vue': {},
          '@/features/content/presentation/publish/VideoPublishPage.vue': {},
          '@/features/content/presentation/publish/KnowledgePublishPage.vue': {},
          '@/features/inspection/application/service-flow/booking-auth-context': {
            getBookingAuthContext: () => ({ getAccessToken: () => currentToken }),
          },
          '@/features/inspection/navigation/inspection-routes': {
            buildInspectionLoginUrl: (url: string) => `/login?returnUrl=${encodeURIComponent(url)}`,
          },
          '@/features/support/application/chat-view': { createSupportKey: () => 'idem-1' },
          '@/shared/city/state/current-city': currentCityMod,
        }
        const mod: { exports: { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } } = { exports: {} }
        new Function('module', 'exports', 'require', '__importMeta', js.replace(/\bimport\.meta\b/g, '__importMeta'))(
          mod,
          mod.exports,
          (id: string) => deps[id],
          { env: {} },
        )
        return mod.exports.default?.setup?.({}, { expose: () => undefined }) ?? {}
      }

      const mineBindings = compileHost(myVideosHostSource, 'my-videos.vue', {
        onLoad: (fn) => { mineOnLoad = fn },
        onHide: (fn) => { mineOnHide = fn },
        onShow: (fn) => { mineOnShow = fn },
      }) as {
        list: Vue.Ref<{ refresh(knowledge?: boolean): Promise<void>; loadMore(): void; pause(): void } | null>
        publish(knowledge: boolean): void
      }
      const writeBindings = compileHost(writeHostSource, 'write.vue', {}) as {
        submitted(): void
        mine(): void
      }
      const publishBindings = compileHost(publishHostSource, 'publish.vue', {}) as {
        submitted(toast: string): void
        mine(): void
      }

      const refreshSpy = vi.fn(async () => undefined)
      mineOnLoad?.({})
      const pause = vi.fn()
      mineBindings.list.value = { refresh: refreshSpy, loadMore: vi.fn(), pause }

      // Initial onShow does not double-fetch.
      mineOnShow?.()
      expect(refreshSpy).not.toHaveBeenCalled()

      // 1) Returning from offlined article/video detail refreshes my-videos via onShow.
      mineOnHide?.()
      expect(pause).toHaveBeenCalledOnce()
      mineOnShow?.()
      expect(refreshSpy).toHaveBeenCalledTimes(1)
      expect(refreshSpy).toHaveBeenLastCalledWith()

      // 2) Submitting from [discover, my-videos, write] pops back to existing my-videos instead of redirectTo stacking a 2nd my-videos.
      refreshSpy.mockClear()
      redirectTo.mockClear()
      navigateBack.mockClear()
      showToast.mockClear()
      mineOnHide?.()
      pages = [
        { route: 'pages/discover/index', $page: { fullPath: '/pages/discover/index' } },
        { route: 'pages/content/my-videos', $page: { fullPath: '/pages/content/my-videos' } },
        { route: 'pages/content/write', $page: { fullPath: '/pages/content/write' } },
      ]
      writeBindings.submitted()
      expect(redirectTo).not.toHaveBeenCalled()
      expect(navigateBack).toHaveBeenCalledWith(expect.objectContaining({ delta: 1 }))
      mineOnShow?.()
      expect(refreshSpy).toHaveBeenCalledWith(true)
      expect(showToast).toHaveBeenCalledWith({ title: '资讯已提交', icon: 'none' })

      // 3) Submitting directly from [discover, publish] (no my-videos on stack) still redirects to my-videos.
      redirectTo.mockClear()
      navigateBack.mockClear()
      showToast.mockClear()
      pages = [
        { route: 'pages/discover/index', $page: { fullPath: '/pages/discover/index' } },
        { route: 'pages/content/publish', $page: { fullPath: '/pages/content/publish' } },
      ]
      publishBindings.submitted('视频自动审核中')
      expect(navigateBack).not.toHaveBeenCalled()
      expect(redirectTo).toHaveBeenCalledWith(expect.objectContaining({ url: '/pages/content/my-videos' }))
      expect(showToast).toHaveBeenCalledWith({ title: '视频自动审核中', icon: 'none' })

      // 4) Editing in [my-videos, publish] and tapping "我的发布" pushes my-videos to preserve draft,
      //    while tapping "+" on that my-videos pops back to publish instead of stacking another editor.
      navigateTo.mockClear()
      navigateBack.mockClear()
      pages = [
        { route: 'pages/content/my-videos', $page: { fullPath: '/pages/content/my-videos' } },
        { route: 'pages/content/publish', $page: { fullPath: '/pages/content/publish' } },
      ]
      publishBindings.mine()
      expect(navigateBack).not.toHaveBeenCalled()
      expect(navigateTo).toHaveBeenCalledWith(expect.objectContaining({ url: '/pages/content/my-videos' }))

      navigateTo.mockClear()
      navigateBack.mockClear()
      pages = [
        { route: 'pages/content/my-videos', $page: { fullPath: '/pages/content/my-videos' } },
        { route: 'pages/content/publish', $page: { fullPath: '/pages/content/publish' } },
        { route: 'pages/content/my-videos', $page: { fullPath: '/pages/content/my-videos' } },
      ]
      mineBindings.publish(false)
      expect(navigateBack).toHaveBeenCalledTimes(1)
      expect(navigateTo).not.toHaveBeenCalled()

      // 5) Cross-tab submit from [discover, my-videos, publish, my-videos, write] (including App-Plus route entries) collapses delta=3 back to earliest my-videos.
      navigateBack.mockClear()
      refreshSpy.mockClear()
      pages = [
        { route: 'pages/discover/index' },
        { route: 'pages/content/my-videos' },
        { route: 'pages/content/publish' },
        { route: 'pages/content/my-videos', options: { type: 'knowledge' } },
        { route: 'pages/content/write' },
      ]
      writeBindings.submitted()
      expect(navigateBack).toHaveBeenCalledWith(expect.objectContaining({ delta: 3 }))
      mineOnShow?.()
      expect(refreshSpy).toHaveBeenCalledWith(true)

      // 6) Guest initial load redirects to login only once (no duplicate redirectTo on initial onShow).
      redirectTo.mockClear()
      currentToken = null
      mineOnLoad?.({ type: 'knowledge' })
      mineOnShow?.()
      expect(redirectTo).toHaveBeenCalledTimes(1)
      expect(redirectTo).toHaveBeenCalledWith({
        url: '/login?returnUrl=%2Fpages%2Fcontent%2Fmy-videos%3Ftype%3Dknowledge',
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('switches tab when MyVideoSubmissionsPage.refresh(nextKnowledge) receives a target category and updates offlined status', async () => {
    let knowledgeItems = [
      {
        submissionId: 'k1',
        articleId: 'a1',
        title: '园区巡检笔记',
        cityCode: '370500',
        coverImage: null,
        status: 'APPROVED' as 'APPROVED' | 'REMOVED',
        rejectReason: null,
        submittedAt: '2026-12-16T02:00:00Z',
        reviewedAt: '2026-12-16T03:00:00Z',
      },
    ]
    const videoMine = vi.fn(async () => ({ items: [], page: 1, size: 20, total: 0, hasMore: false }))
    const knowledgeMine = vi.fn(async () => ({ items: [...knowledgeItems], page: 1, size: 20, total: 1, hasMore: false }))

    const { bindings, exposed } = mountMySubmissions(videoMine, knowledgeMine)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bindings.knowledge.value).toBe(false)
    expect(videoMine).toHaveBeenCalledTimes(1)

    await exposed.refresh?.(true)
    expect(bindings.knowledge.value).toBe(true)
    expect(knowledgeMine).toHaveBeenCalledTimes(1)
    expect(bindings.items.value[0]?.status).toBe('APPROVED')

    knowledgeItems = [{ ...knowledgeItems[0]!, status: 'REMOVED' }]
    await exposed.refresh?.()
    expect(bindings.items.value[0]?.status).toBe('REMOVED')
  })

  function mountMySubmissions(videoMine: () => Promise<unknown>, knowledgeMine: () => Promise<unknown>) {
    let onMountedHook: (() => void) | undefined
    let unmount: (() => void) | undefined
    const { descriptor } = parse(mySubmissionsSource, { filename: 'MyVideoSubmissionsPage.vue' })
    const compiled = compileScript(descriptor, { id: 'my-submissions-test' })
    const js = transpileModule(compiled.content, {
      compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
    }).outputText
    const deps: Record<string, unknown> = {
      vue: { ...Vue, onMounted: (fn: () => void) => { onMountedHook = fn }, onBeforeUnmount: (fn: () => void) => { unmount = fn } },
      '@/shared/ui/LineIcon.vue': {},
      '@/shared/ui/mp-nav-metrics': { mpFixedCapsuleTopStyle: () => ({}), mpFloatNavBarStyle: () => ({}) },
      '@/shared/platform/share': { setMpPageShare: () => undefined, clearMpPageShare: () => undefined },
      './CreatorHeader.vue': {},
      '../../application/video-publish': videoPublish,
    }
    let exposed: { refresh?: (nextKnowledge?: boolean) => Promise<void>; pause?: () => void } = {}
    const mod: { exports: { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } } = { exports: {} }
    new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])
    const bindings = mod.exports.default?.setup?.(
      {
        api: { mine: videoMine, withdraw: vi.fn() },
        knowledgeApi: { mine: knowledgeMine, withdraw: vi.fn() },
        initialKnowledge: false,
        accessToken: 'user-token',
      },
      {
        emit: () => undefined,
        expose: (api: typeof exposed) => { exposed = api },
      },
    ) as {
      knowledge: Vue.Ref<boolean>
      canRefreshReview: Vue.Ref<boolean>
      items: Vue.Ref<Array<{ submissionId: string; status: string }>>
    }

    onMountedHook?.()
    return { bindings, exposed, unmount }
  }

  it('视频自动审核时刷新结果，转人工或发布后停止，隐藏、切到资讯或销毁后取消刷新', async () => {
    vi.useFakeTimers()
    try {
      const item = { submissionId: 'v1', status: 'PENDING', reviewMode: 'AUTO' }
      const mine = vi.fn().mockResolvedValue({ items: [item] })
        .mockResolvedValueOnce({ items: [item] })
        .mockResolvedValueOnce({ items: [{ ...item, status: 'APPROVED' }] })
      const knowledge = vi.fn().mockResolvedValue({ items: [] })
      const { bindings, exposed, unmount } = mountMySubmissions(mine, knowledge)
      await vi.advanceTimersByTimeAsync(90000)
      expect(bindings.items.value[0]?.status).toBe('APPROVED')
      expect(mine).toHaveBeenCalledTimes(2)
      await exposed.refresh?.()
      mine.mockResolvedValueOnce({ items: [{ ...item, reviewMode: 'MANUAL' }] })
      await vi.advanceTimersByTimeAsync(90000)
      expect(bindings.canRefreshReview.value).toBe(true)
      expect(mine).toHaveBeenCalledTimes(4)
      await exposed.refresh?.()
      exposed.pause?.()
      expect(vi.getTimerCount()).toBe(0)
      await exposed.refresh?.()
      await exposed.refresh?.(true)
      expect(vi.getTimerCount()).toBe(0)
      await exposed.refresh?.(false)
      const beforePolling = mine.mock.calls.length
      await vi.advanceTimersByTimeAsync(90000)
      expect(mine).toHaveBeenCalledTimes(beforePolling + 20)
      expect(vi.getTimerCount()).toBe(0)
      expect(bindings.canRefreshReview.value).toBe(true)
      await exposed.refresh?.()
      unmount?.()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('silently refreshes ContentArticlePage on article.vue return and transitions to missing when offlined', async () => {
    let onLoadHook: ((query?: Record<string, unknown>) => void) | undefined
    let onHideHook: (() => void) | undefined
    let onShowHook: (() => void) | undefined
    const hostRefreshSpy = vi.fn(async () => undefined)

    const hostCompiled = compileScript(parse(articleHostSource, { filename: 'article.vue' }).descriptor, {
      id: 'article-host-refresh-test',
    })
    const hostJs = transpileModule(hostCompiled.content, {
      compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
    }).outputText
    const hostDeps: Record<string, unknown> = {
      vue: Vue,
      '@dcloudio/uni-app': {
        onLoad: (fn: (q?: Record<string, unknown>) => void) => { onLoadHook = fn },
        onHide: (fn: () => void) => { onHideHook = fn },
        onShow: (fn: () => void) => { onShowHook = fn },
        onShareAppMessage: () => undefined,
        onShareTimeline: () => undefined,
      },
      '@/shared/platform/share': { buildMpShareAppMessage: () => ({}), buildMpShareTimeline: () => ({}) },
      '@/app-shell/navigation/content-stack-navigation': stackNav,
      '@/features/content/application/content-preview': { CONTENT_PREVIEW_ENABLED: true },
      '@/features/content/navigation/content-routes': contentRoutes,
      '@/features/content/navigation/open-content-discover': { openContentDiscover: vi.fn() },
      '@/features/content/presentation/article/ContentArticlePage.vue': {},
      '@/features/content/presentation/shared/ContentUnavailable.vue': {},
      '@/features/support/application/support-entry': { openSupportChat: vi.fn() },
    }
    const hostMod: { exports: { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } } = { exports: {} }
    new Function('module', 'exports', 'require', hostJs)(hostMod, hostMod.exports, (id: string) => hostDeps[id])
    const hostBindings = hostMod.exports.default?.setup?.({}, { expose: () => undefined }) as {
      detail?: Vue.Ref<{ refresh(): Promise<void> } | null>
      pageVisible: Vue.Ref<boolean>
    }

    onLoadHook?.({ articleId: 'a1', cityCode: '370500' })
    if (hostBindings.detail) hostBindings.detail.value = { refresh: hostRefreshSpy }
    onShowHook?.()
    expect(hostBindings.pageVisible.value).toBe(true)
    expect(hostRefreshSpy).not.toHaveBeenCalled()

    onHideHook?.()
    expect(hostBindings.pageVisible.value).toBe(false)
    onShowHook?.()
    expect(hostRefreshSpy).toHaveBeenCalledTimes(1)

    setActivePinia(createPinia())
    let throwOffline = false
    let articleTitle = '无人机巡检入门知识'
    const loadArticle = vi.fn(async () => {
      if (throwOffline) throw new ApiRequestError('not found', 404, 'CONTENT_NOT_FOUND')
      return {
        articleId: 'a1',
        kind: 'KNOWLEDGE' as const,
        title: articleTitle,
        author: { kind: 'PLATFORM' as const, organizationId: null, name: '东营城市运营中心' },
        sponsored: false,
        cityCode: '370500',
        coverImage: null,
        video: null,
        sample: false,
        publishedAt: '2026-12-16T02:00:00Z',
        blocks: [{ type: 'PARAGRAPH' as const, text: '正文内容', items: [], image: null }],
        refs: [],
      }
    })

    const detailCompiled = compileScript(parse(articleDetailSource, { filename: 'ContentArticlePage.vue' }).descriptor, {
      id: 'content-article-refresh-test',
    })
    const detailJs = transpileModule(detailCompiled.content, {
      compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
    }).outputText
    const detailDeps: Record<string, unknown> = {
      vue: Vue,
      '@/features/favorite/application/favorite-preview': { FAVORITE_PREVIEW_ENABLED: true },
      '@/features/favorite/presentation/FavoriteButton.vue': {},
      '@/features/inspection/data/service-flow/uni-booking-http-client': {
        platformCityApi: { load: async () => ({ provinces: [] }) },
      },
      '@/features/inspection/application/service-flow/booking-auth-context': {
        getBookingAuthContext: () => ({ getAccessToken: () => null }),
      },
      '@/shared/city/state/current-city': await import('../../../shared/city/state/current-city'),
      '@/shared/http/public-api-request': { ApiRequestError },
      '@/features/place/application/place-preview': { PLACE_PREVIEW_ENABLED: true },
      '@/shared/photo/photo-viewer': { openPhotoViewer: vi.fn() },
      '@/shared/share/ShareSheet.vue': {},
      '@/shared/ui/AppHeadBacking.vue': {},
      '@/shared/ui/LineIcon.vue': {},
      '@/shared/ui/mp-nav-metrics': { mpFixedCapsuleTopStyle: () => ({}), mpFloatNavBarStyle: () => ({}) },
      '@/shared/platform/share': { setMpPageShare: () => undefined, clearMpPageShare: () => undefined },
      '@/shared/platform/browse-history': { recordBrowseHistory: () => undefined },
      '@/shared/platform/video-prefs': {
        readDismissedDiscoverIds: () => [],
        checkMpCellularVideoNotice: async () => ({ isCellular: false, networkType: 'wifi' }),
        readVideoPlaybackPosition: () => 0,
        saveVideoPlaybackPosition: () => undefined,
      },
      '../../application/content-refs': contentRefs,
      '../../application/content-view': contentView,
      '../../data/content-api-client': { contentApi: { loadArticle } },
      '../../data/content-linked-apis': { contentLinkedApis: {} },
      '../../navigation/content-routes': contentRoutes,
      '../shared/AuthorAvatar.vue': {},
      '../shared/PersonalFollow.vue': { default: {} },
        '../shared/WorkMenu.vue': { default: {} },
      './KnowledgeEngagement.vue': {},
      '../../application/article-further': { furtherArticles: async () => [] },
    }
    let exposed: { refresh?: () => Promise<void> } = {}
    const detailMod: { exports: { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } } = { exports: {} }
    new Function('module', 'exports', 'require', detailJs)(detailMod, detailMod.exports, (id: string) => detailDeps[id])
    const detailBindings = detailMod.exports.default?.setup?.(
      { articleId: 'a1', cityCode: '370500', pageVisible: true },
      { emit: () => undefined, expose: (api: { refresh?: () => Promise<void> }) => { exposed = api } },
    ) as {
      state: Vue.Ref<{ kind: string; article?: { title: string } }>
      markMissing?: () => void
    }

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(detailBindings.state.value.kind).toBe('ready')

    articleTitle = '无人机巡检入门知识（修订）'
    const refreshing = exposed.refresh?.()
    expect(detailBindings.state.value.kind).toBe('ready')
    await refreshing
    expect(detailBindings.state.value.article?.title).toBe('无人机巡检入门知识（修订）')

    throwOffline = true
    await exposed.refresh?.()
    expect(detailBindings.state.value.kind).toBe('missing')
  })
})
