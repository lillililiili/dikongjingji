import { describe, expect, it, vi } from 'vitest'

import { openContentOrAuthorPage, type StackPageEntry } from '../../../app-shell/navigation/content-stack-navigation'
import articleHostSource from '../../../pages/content/article.vue?raw'
import videoHostSource from '../../../pages/content/video.vue?raw'
import merchantHostSource from '../../../pages/mall/merchant.vue?raw'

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
})
