import { compileScript, parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

import { useCurrentCityStore } from '../../../shared/city/state/current-city'
import { ApiRequestError } from '../../../shared/http/public-api-request'
import * as contentView from '../application/content-view'
import { articleFigures } from '../application/content-view'
import type { ContentArticle, ContentBlock } from '../domain/content'
import * as contentRoutes from '../navigation/content-routes'
import articlePageSource from '../presentation/article/ContentArticlePage.vue?raw'
import discoverPageSource from '../presentation/discover/ContentDiscoverPage.vue?raw'

function image(url: string | null, caption: string | null = '围墙外侧由无人机补充巡查，机器狗负责地面路线'): ContentBlock {
  return { type: 'IMAGE', text: null, items: [], image: { url, alt: '无人机在园区上空巡查', caption } }
}

const steps: ContentBlock = { type: 'STEPS', text: null, items: [{ title: '白天踏勘，定路线', text: null }], image: null }

describe('正文配图（1.3.0，画板 ContentArticle）', () => {
  it('keeps only the images supplied by the article, in block order', () => {
    expect(articleFigures({ blocks: [steps, image(null), image('https://cdn.example/b.png', null)] })).toEqual([
      null, null, { url: 'https://cdn.example/b.png', alt: '无人机在园区上空巡查', caption: null },
    ])
    expect(articleFigures({ blocks: [] })).toEqual([])
  })

  it('wires both cover and body IMAGE blocks into the shared photo viewer album on ContentArticlePage', async () => {
    expect(articlePageSource).toContain('openFigure(index)')
    expect(articlePageSource).toContain('data-testid="content-article-figure-image"')

    setActivePinia(createPinia())
    const openPhotoViewer = vi.fn()
    const sampleArticle: ContentArticle = {
      articleId: 'f3000000-0000-4000-8000-000000000001',
      kind: 'KNOWLEDGE',
      title: '一台机器狗如何完成园区夜间巡逻',
      author: { kind: 'PROVIDER', organizationId: 'f2000000-0000-4000-8000-000000000001', name: '鹰眼智能巡检' },
      sponsored: false,
      cityCode: '370500',
      coverImage: { url: 'https://cdn.example/cover.webp', alt: '封面图' },
      video: null,
      sample: true,
      publishedAt: '2026-11-23T02:00:00Z',
      blocks: [
        steps,
        image('https://cdn.example/fig1.jpg', '围墙外侧由无人机补充巡查，机器狗负责地面路线'),
        image(null, '空图不进相册'),
        image('https://cdn.example/fig2.jpg', null),
      ],
      refs: [],
    }

    const compiled = compileScript(parse(articlePageSource, { filename: 'ContentArticlePage.vue' }).descriptor, {
      id: 'content-article-photo-test',
    })
    const js = transpileModule(compiled.content, {
      compilerOptions: { esModuleInterop: true, module: ModuleKind.CommonJS, target: ScriptTarget.ES2020 },
    }).outputText

    const loadCityDirectory = vi.fn(() => Promise.resolve({
      hotCities: [],
      provinces: [{
        code: '370000',
        name: '山东省',
        pinyin: 'shandongsheng',
        initials: 'sds',
        cities: [{
          code: '370500',
          name: '东营市',
          pinyin: 'dongyingshi',
          initials: 'dys',
          provinceCode: '370000',
          provinceName: '山东省',
        }],
      }],
    }))

    const deps: Record<string, unknown> = {
      vue: Vue,
      '@/features/favorite/application/favorite-preview': { FAVORITE_PREVIEW_ENABLED: true },
      '@/features/favorite/presentation/FavoriteButton.vue': {},
      '@/features/inspection/data/service-flow/uni-booking-http-client': { platformCityApi: { load: loadCityDirectory } },
      '@/features/inspection/application/service-flow/booking-auth-context': {
        getBookingAuthContext: () => ({ getAccessToken: () => null }),
      },
      '@/shared/city/state/current-city': { useCurrentCityStore },
      '@/shared/http/public-api-request': { ApiRequestError },
      '@/features/place/application/place-preview': { PLACE_PREVIEW_ENABLED: true },
      '@/shared/photo/photo-viewer': { openPhotoViewer },
      '@/shared/share/ShareSheet.vue': {},
      '@/shared/ui/AppHeadBacking.vue': {},
      '@/shared/ui/LineIcon.vue': {},
      '@/shared/ui/mp-nav-metrics': { mpFixedCapsuleTopStyle: () => ({}) },
      '@/shared/platform/share': { setMpPageShare: () => undefined, clearMpPageShare: () => undefined },
      '@/shared/platform/browse-history': { recordBrowseHistory: () => undefined },
      '../../application/content-refs': { resolveContentRefs: () => Promise.resolve([]) },
      '../../application/content-view': contentView,
      '../../data/content-api-client': { contentApi: { loadArticle: () => Promise.resolve(sampleArticle) } },
      '../../data/content-linked-apis': { contentLinkedApis: {} },
      '../../navigation/content-routes': contentRoutes,
    }
    const mod = { exports: {} as { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } }
    new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])
    // Simulate switching global App city to Jinan before opening a shared Dongying article link.
    useCurrentCityStore().setCurrentCity({ code: '370100', name: '济南市' })
    const bindings = mod.exports.default?.setup?.(
      { articleId: sampleArticle.articleId, cityCode: '370500' },
      { emit: () => undefined, expose: () => undefined },
    ) as { openCover(): void; openFigure(index: number): void; metaLine: Vue.ComputedRef<string> }

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(loadCityDirectory).toHaveBeenCalledTimes(1)
    expect(bindings.metaLine.value).toMatch(/^\d{2}\/\d{2} 发布 · 东营$/)
    expect(useCurrentCityStore().currentCity?.code).toBe('370100')

    bindings.openCover()
    expect(openPhotoViewer).toHaveBeenLastCalledWith({
      title: '一台机器狗如何完成园区夜间巡逻',
      subtitle: '鹰眼智能巡检',
      startIndex: 0,
      photos: [
        { url: 'https://cdn.example/cover.webp', alt: '封面图', tag: '' },
        { url: 'https://cdn.example/fig1.jpg', alt: '无人机在园区上空巡查', tag: '', note: '围墙外侧由无人机补充巡查，机器狗负责地面路线' },
        { url: 'https://cdn.example/fig2.jpg', alt: '无人机在园区上空巡查', tag: '', note: undefined },
      ],
    })

    bindings.openFigure(3)
    expect(openPhotoViewer).toHaveBeenLastCalledWith(expect.objectContaining({ startIndex: 2 }))
  })

  it('renders the same author initial avatar and kind background color on ContentArticlePage as ContentDiscoverPage', () => {
    expect(contentView.AUTHOR_AVATAR_COLORS).toEqual({
      PROVIDER: '#11804a',
      MERCHANT: '#ff6a00',
      PLATFORM: '#1d63c4',
      USER: '#7a5af8',
    })
    expect(contentView.authorInitial('鹰眼智能巡检')).toBe('鹰')
    expect(contentView.authorInitial('示例机器人商家')).toBe('示')
    expect(contentView.authorInitial('东营城市运营中心')).toBe('东')

    expect(discoverPageSource).toContain(':style="{ background: AUTHOR_AVATAR_COLORS[article.author.kind] }"')
    expect(articlePageSource).toContain(':style="{ background: AUTHOR_AVATAR_COLORS[article.author.kind] }"')
    for (const page of [articlePageSource, discoverPageSource]) {
      expect(page).toMatch(/<AuthorAvatar\s+[^>]*:author="article.author"/)
    }
    expect(articlePageSource).toMatch(/\.article__author-badge\s*\{[^}]*color:\s*#ffffff;/)
  })

  it('wraps continuous alphanumeric strings across article title and all body text blocks', () => {
    for (const selector of [
      '\\.article__block-title',
      '\\.article__title',
      '\\.article__paragraph',
      '\\.article__heading',
      '\\.article__step-title',
      '\\.article__step-text',
      '\\.article__list-text',
      '\\.article__tip-text',
      '\\.article__notice',
      '\\.article__figure-caption',
    ]) {
      expect(articlePageSource).toMatch(new RegExp(`${selector}\\s*\\{[^}]*overflow-wrap:\\s*anywhere;`))
    }
    expect(articlePageSource).toContain('<text class="article__tip-text">{{ block.text }}</text>')
  })
})
