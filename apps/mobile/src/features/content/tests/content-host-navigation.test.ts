import { compileScript, parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

import * as stackNav from '../../../app-shell/navigation/content-stack-navigation'
import { openContentOrAuthorPage, type StackPageEntry } from '../../../app-shell/navigation/content-stack-navigation'
import articleHostSource from '../../../pages/content/article.vue?raw'
import videoFeedHostSource from '../../../pages/content/video-feed.vue?raw'
import videoHostSource from '../../../pages/content/video.vue?raw'
import merchantHostSource from '../../../pages/mall/merchant.vue?raw'
import { ApiRequestError } from '../../../shared/http/public-api-request'
import * as contentRefs from '../application/content-refs'
import * as contentView from '../application/content-view'
import * as videoView from '../application/video-view'
import * as contentRoutes from '../navigation/content-routes'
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
        },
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
      '@/shared/city/state/current-city': await import('../../../shared/city/state/current-city'),
      '@/shared/http/public-api-request': { ApiRequestError },
      '@/shared/share/share-link': { buildShareLink: (path: string) => path },
      '@/shared/ui/AppHeadBacking.vue': {},
      '@/shared/ui/LineIcon.vue': {},
      '../../application/content-refs': contentRefs,
      '../../application/content-view': contentView,
      '../../application/video-view': videoView,
      '../../data/content-linked-apis': { contentLinkedApis: {} },
      '../../navigation/content-routes': contentRoutes,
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
})
