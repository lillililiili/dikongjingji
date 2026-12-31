import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'

import * as contentRefs from '../application/content-refs'
import type { ContentRefView } from '../application/content-refs'
import * as contentView from '../application/content-view'
import { createDiscoverFeedSource } from '../application/discover-feed'
import { isWaterfallChannel } from '../application/content-view'
import * as videoViewMod from '../application/video-view'
import {
  VIDEO_CAPTION_COLLAPSED_LINES,
  VIDEO_CAPTION_LINE_HEIGHT_PX,
  createVideoSeekController,
  extractPointerClientX,
  formatCommentTime,
  formatPlayerClock,
  formatVideoCount,
  formatVideoDuration,
  formatVideoTags,
  isVideoCaptionOverflow,
  resolveVideoSeekTarget,
  stepVideoSeekTarget,
  videoEntry,
  videoFeedMediaFit,
} from '../application/video-view'
import type { ContentFeedPage } from '../domain/content'
import * as contentRoutes from '../navigation/content-routes'
import personalFollowSource from '../presentation/shared/PersonalFollow.vue?raw'
import avatarSource from '../presentation/shared/AuthorAvatar.vue?raw'
import videoFeedSource from '../presentation/video/ContentVideoFeedPage.vue?raw'
import androidFeedRenderer from '../presentation/video/android-feed-video'
import videoDetailSource from '../presentation/video/ContentVideoPage.vue?raw'
import commentSheetSource from '../presentation/video/VideoCommentSheet.vue?raw'
import { ApiRequestError } from '../../../shared/http/public-api-request'
import { useCurrentCityStore } from '../../../shared/city/state/current-city'
import { CITY, articleCard } from './content-fixtures'

function refView(overrides: Partial<ContentRefView> = {}): ContentRefView {
  return {
    key: 'PRODUCT:p1',
    type: 'PRODUCT',
    refId: 'p1',
    tag: '商品',
    tagTone: { background: '#fff0e3', color: '#ba470b' },
    icon: 'shop',
    title: '编程机器人探索套装',
    price: { amount: '¥1,299', unit: '起' },
    actionLabel: '看商品',
    primary: false,
    imageUrl: null,
    url: '/pages/mall/product?productId=p1&cityCode=370500',
    ...overrides,
  }
}

function compileAvatar() {
  const { descriptor } = parse(avatarSource, { filename: 'AuthorAvatar.vue' })
  const script = compileScript(descriptor, {
    id: 'author-avatar', inlineTemplate: true,
    templateOptions: { compilerOptions: { isCustomElement: () => true } },
  })
  const js = transpileModule(script.content, {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
  }).outputText
  const deps: Record<string, unknown> = { vue: Vue, '../../application/content-view': contentView }
  const mod = { exports: {} as { default: { setup: (props: unknown, ctx: unknown) => (ctx: unknown, cache: unknown[]) => Vue.VNode } } }
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])
  return mod.exports
}

describe('video view', () => {
  it('复用播放器切换用户视频时重读个人关注，旧视频的查询和关注回执都不能覆盖当前状态', async () => {
    const { descriptor } = parse(personalFollowSource, { filename: 'PersonalFollow.vue' })
    const js = transpileModule(compileScript(descriptor, { id: 'personal-follow' }).content, {
      compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
    }).outputText
    const stats = vi.fn()
    const follow = vi.fn()
    const deps: Record<string, unknown> = {
      vue: { ...Vue, onBeforeUnmount: () => undefined },
      '@dcloudio/uni-app': { onShow: () => undefined },
      '../../application/social': { actionError: vi.fn(), requireSocialLogin: () => 'token' },
      '../../data/social-api': { socialApi: { stats, follow }, socialAccount: () => 'user', socialToken: () => 'token' },
    }
    type State = { current?: { following: boolean }; busy: boolean; toggle(): Promise<void> }
    type Setup = (props: unknown, ctx: unknown) => { current: Vue.ComputedRef<State['current']>; busy: Vue.Ref<boolean>; toggle: State['toggle'] }
    const mod = { exports: {} as { default: { setup: Setup } } }
    new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])
    const props = Vue.reactive({ target: { articleId: 'a', cityCode: CITY }, video: true })
    const emit = vi.fn()
    let finishRead!: (result: unknown) => void
    let finishWrite!: (result: unknown) => void
    const member = { authorId: 'member', mine: false, following: true }
    stats.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve }))
      .mockResolvedValueOnce({ b: member }).mockResolvedValueOnce({ c: member })
    follow.mockReturnValueOnce(new Promise(resolve => { finishWrite = resolve }))
    const state = Vue.proxyRefs(mod.exports.default.setup(props, { expose: () => undefined, emit }))
    props.target = { ...props.target, articleId: 'b' }
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(state.current?.following).toBe(true)
    finishRead({ a: { ...member, following: false } })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(state.current?.following).toBe(true)
    const toggle = state.toggle()
    expect(state.busy).toBe(true)
    props.target = { ...props.target, articleId: 'c' }
    expect(state.current).toBeUndefined()
    expect(state.busy).toBe(false)
    await new Promise(resolve => setTimeout(resolve, 0))
    finishWrite({ ...member, following: false })
    await toggle
    expect(state.current?.following).toBe(true)
    expect(emit).not.toHaveBeenCalled()
    // 播放进度更新会生成内容相同的新对象，不能重复检索或闪烁按钮。
    props.target = { ...props.target }
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(stats).toHaveBeenCalledTimes(3)
    expect(state.current?.following).toBe(true)
  })

  it('shows a round author photo, falls back on error, and retries on the next video with a different URL', () => {
    const props = { author: { name: '小小工程师', avatarUrl: 'https://cdn.example/one.jpg' } }
    const render = compileAvatar().default.setup(props, { expose: () => undefined })
    const child = () => (render(props, []).children as Vue.VNode[])[0]
    expect(child().props).toMatchObject({ src: props.author.avatarUrl, mode: 'aspectFill' })
    child().props?.onError()
    expect(child().children).toBe('小')
    props.author = { name: '贝贝', avatarUrl: 'https://cdn.example/two.jpg' }
    expect(child().props?.src).toBe(props.author.avatarUrl)
  })

  it('prints durations, the player clock and counts as the boards do', () => {
    expect(formatVideoDuration(192)).toBe('3:12')
    expect(formatVideoDuration(58)).toBe('0:58')
    expect(formatVideoDuration(3725)).toBe('1:02:05')
    expect(formatPlayerClock(46)).toBe('00:46')
    expect(formatVideoCount(2380)).toBe('2380')
    expect(formatVideoCount(12000)).toBe('1.2万')
    expect(formatVideoCount(10000)).toBe('1万')
    expect(formatVideoTags(['编程机器人', '少儿编程'])).toBe('#编程机器人 #少儿编程')
  })

  it('makes the entry card from the first mention as its module reads it now', () => {
    expect(videoEntry(refView())).toEqual({
      kind: '关联商品',
      icon: expect.any(String),
      text: '编程机器人探索套装 ¥1,299起',
      cta: '看商品',
      url: '/pages/mall/product?productId=p1&cityCode=370500',
    })
    expect(videoEntry(refView({ type: 'INSPECTION_SERVICE', title: '园区综合巡检服务',
      price: { amount: '按项目报价', unit: '' }, actionLabel: '看服务' }))?.text).toBe('园区综合巡检服务 · 按项目报价')
    expect(videoEntry(refView({ type: 'ACTIVITY', price: null, actionLabel: '去报名' }))).toMatchObject({
      kind: '关联活动', text: '编程机器人探索套装', cta: '去报名',
    })
    expect(videoEntry(null)).toBeNull()
  })

  it('writes when a comment was posted, in Beijing time', () => {
    const now = new Date('2026-11-20T10:00:00Z')
    expect(formatCommentTime('2026-11-20T09:59:40Z', now)).toBe('刚刚')
    expect(formatCommentTime('2026-11-20T09:15:00Z', now)).toBe('45 分钟前')
    expect(formatCommentTime('2026-11-20T08:00:00Z', now)).toBe('2 小时前')
    expect(formatCommentTime('2026-11-01T18:00:00Z', now)).toBe('11/02')
  })

  it('fills the vertical feed for portrait clips and letterboxes landscape clips without cropping', () => {
    expect(videoFeedMediaFit('PORTRAIT')).toEqual({
      videoObjectFit: 'cover',
      posterImageMode: 'aspectFill',
    })
    expect(videoFeedMediaFit('LANDSCAPE')).toEqual({
      videoObjectFit: 'contain',
      posterImageMode: 'aspectFit',
    })
    expect(videoFeedSource).not.toContain('object-fit="cover"')
    expect(videoFeedSource).not.toContain('feed__backdrop')
    expect(videoFeedSource).toContain('data-testid="video-feed-fullscreen"')
    expect(videoFeedSource).not.toContain('.feed--wide .feed__side')
    expect(videoFeedSource).not.toMatch(/<image[^>]*class="feed__media"[^>]*mode="aspectFill"/)
    expect(videoFeedSource).toContain(':object-fit="mediaFit.videoObjectFit"')
    expect(videoFeedSource).toContain(':mode="mediaFit.posterImageMode"')
  })

  it('detects captions longer than two lines and wires inline expand and collapse buttons without nested buttons', () => {
    expect(VIDEO_CAPTION_LINE_HEIGHT_PX).toBe(20)
    expect(VIDEO_CAPTION_COLLAPSED_LINES).toBe(2)
    expect(isVideoCaptionOverflow(0)).toBe(false)
    expect(isVideoCaptionOverflow(Number.NaN)).toBe(false)
    expect(isVideoCaptionOverflow(20)).toBe(false)
    expect(isVideoCaptionOverflow(40)).toBe(false)
    expect(isVideoCaptionOverflow(43.5)).toBe(false)
    expect(isVideoCaptionOverflow(60)).toBe(true)
    // System font zoom (e.g. 24px per line): 2 lines (48px) must still not show 展开, 3 lines (72px) must.
    expect(isVideoCaptionOverflow(48, 24)).toBe(false)
    expect(isVideoCaptionOverflow(72, 24)).toBe(true)

    const styleSection = videoFeedSource.slice(videoFeedSource.indexOf('<style'))
    const measureStyleMatch = styleSection.match(/\.feed__caption-measure[^{]*\{([^}]*)\}/)
    expect(measureStyleMatch?.[1] ?? '').toContain('font-size: 14px;')
    expect(measureStyleMatch?.[1] ?? '').toContain('line-height: 20px;')
    expect(videoFeedSource).toContain('feed__caption-line-ref')

    expect(videoFeedSource).not.toContain('<button class="feed__caption"')
    expect(videoFeedSource).toContain('data-testid="video-feed-caption"')
    expect(videoFeedSource).toContain('data-testid="video-feed-caption-expand"')
    expect(videoFeedSource).toContain('data-testid="video-feed-caption-collapse"')
    expect(videoFeedSource).toContain('@click.stop="captionExpanded = true"')
    expect(videoFeedSource).toContain('@click.stop="captionExpanded = false"')
  })

  it('uses the active stream state rather than the initial prop for login return and error retry', () => {
    expect(videoFeedSource).toContain('loginVideoId(state.value)')
    expect(videoFeedSource).not.toContain('current.value?.videoId ?? props.startVideoId')
    expect(videoFeedSource).toContain('@click="load(state.startVideoId, state.feed)"')
    expect(videoFeedSource).not.toContain('@click="load(startVideoId, state.feed)"')
    expect(videoFeedSource).toContain('关注的作者在当前城市还没有视频')
    expect(videoFeedSource).toContain('还没有关注的作者')
  })

  it('refreshes the active video and resumes playback when returning to the vertical stream from a subpage', () => {
    expect(videoFeedSource).toContain("from '@dcloudio/uni-app'")
    expect(videoFeedSource).toContain('onHide(')
    expect(videoFeedSource).toContain('onShow(')
    expect(videoFeedSource).toContain('session.refreshCurrent()')
    expect(videoFeedSource).toContain('!pausedByUser')
  })

  it('restores a stashed comment draft on a fresh login token and isolates comment-sheet touch scrolling from stream swipe', () => {
    expect(videoFeedSource).toContain('takePendingCommentDraft(videoId, props.getAccessToken())')
    expect(videoFeedSource).toContain(':initial-draft="commentDraft"')
    expect(videoFeedSource).toContain("typeof initialDraft === 'string'")
    expect(videoFeedSource).toContain('if (sent) commentDraft.value = ')
    expect(videoFeedSource).toContain('if (fullscreen.value || comments.value || shareTarget.value)')
    expect(commentSheetSource).toContain('initialDraft?: string')
    expect(commentSheetSource).toContain("ref(props.initialDraft ?? '')")
    expect(commentSheetSource).toContain('@touchstart.stop')
    expect(commentSheetSource).toContain('@touchend.stop')
  })

  it('maps pointer and keyboard input onto clamped seek targets and wires seekable progress bars on both video pages', () => {
    const rect = { left: 50, width: 200 }
    expect(resolveVideoSeekTarget(150, rect, 40)).toEqual({ ratio: 0.5, percent: 50, seconds: 20 })
    expect(resolveVideoSeekTarget(10, rect, 40)).toEqual({ ratio: 0, percent: 0, seconds: 0 })
    expect(resolveVideoSeekTarget(999, rect, 40)).toEqual({ ratio: 1, percent: 100, seconds: 40 })
    expect(resolveVideoSeekTarget(150, { left: 50, width: 0 }, 40)).toBeNull()
    expect(resolveVideoSeekTarget(150, rect, 0)).toBeNull()
    expect(resolveVideoSeekTarget(Number.NaN, rect, 40)).toBeNull()

    expect(extractPointerClientX({ touches: [{ clientX: 128 }] })).toBe(128)
    expect(extractPointerClientX({ touches: [], changedTouches: [{ clientX: 216 }] })).toBe(216)
    expect(extractPointerClientX({ clientX: 94 })).toBe(94)
    expect(extractPointerClientX({})).toBeNull()

    expect(stepVideoSeekTarget(18, 5, 40)).toEqual({ ratio: 23 / 40, percent: 57.5, seconds: 23 })
    expect(stepVideoSeekTarget(3, -5, 40)).toEqual({ ratio: 0, percent: 0, seconds: 0 })
    expect(stepVideoSeekTarget(38, 5, 40)).toEqual({ ratio: 1, percent: 100, seconds: 40 })
    expect(stepVideoSeekTarget(10, 5, 0)).toBeNull()

    expect(videoFeedSource).toContain('data-testid="video-feed-progress"')
    expect(videoFeedSource).toContain('role="slider"')
    expect(videoFeedSource).toContain('@touchmove.stop.prevent=')
    expect(videoFeedSource).toContain('@loadedmetadata=')
    expect(videoFeedSource).toContain('.seek(')

    expect(videoDetailSource).toContain('data-testid="content-video-progress"')
    expect(videoDetailSource).toContain('role="slider"')
    expect(videoDetailSource).toContain('pointer-events: auto;')
    expect(videoDetailSource).toContain('@loadedmetadata=')
    expect(videoDetailSource).toContain('.seek(')
  })

  it('commits both continuous drags and fast taps that finish before async track measurement resolves', () => {
    const previews: Array<{ percent: number | null; active: boolean }> = []
    const commits: number[] = []
    let resolveRect = (_rect: { left: number; width: number } | null): void => {}
    const controller = createVideoSeekController({
      canSeek: () => true,
      getDuration: () => 60,
      readTrackRect: (cb) => { resolveRect = cb },
      onPreview: (target, active) => previews.push({ percent: target?.percent ?? null, active }),
      onCommit: (target) => commits.push(target.seconds),
    })

    // Fast tap: touchend fires BEFORE async uni.createSelectorQuery().exec() resolves.
    controller.onTouchStart({ touches: [{ clientX: 150 }] })
    controller.onTouchEnd({ changedTouches: [{ clientX: 150 }] })
    expect(commits).toEqual([])
    resolveRect({ left: 50, width: 200 })
    expect(commits).toEqual([30])
    expect(previews[previews.length - 1]).toEqual({ percent: null, active: false })

    // Synthesized mousedown right after touch (< 500ms) is ignored so it does not double-seek.
    controller.onMouseDown({ clientX: 100, button: 0 })
    expect(commits).toEqual([30])

    // Continuous drag with synchronous rect -> live preview updates -> release commits final position.
    const dragController = createVideoSeekController({
      canSeek: () => true,
      getDuration: () => 40,
      readTrackRect: (cb) => cb({ left: 0, width: 100 }),
      onPreview: (target, active) => previews.push({ percent: target?.percent ?? null, active }),
      onCommit: (target) => commits.push(target.seconds),
    })
    dragController.onTouchStart({ touches: [{ clientX: 25 }] })
    dragController.onTouchMove({ touches: [{ clientX: 75 }] })
    expect(previews[previews.length - 1]).toEqual({ percent: 75, active: true })
    dragController.onTouchEnd({ changedTouches: [{ clientX: 75 }] })
    expect(commits).toEqual([30, 30])

    // Touch cancel aborts without committing.
    dragController.onTouchStart({ touches: [{ clientX: 50 }] })
    dragController.onTouchCancel()
    expect(commits).toEqual([30, 30])
  })

  it('renders user video footnote without refs, unified round initial avatar + 用户投稿 badge, cross-city directory fallback, and anywhere text wrap', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const cityStore = useCurrentCityStore()
    cityStore.setCurrentCity({ code: '370100', name: '济南市' })

    const loadDirectory = vi.fn(async () => ({
      provinces: [
        {
          code: '370000',
          name: '山东省',
          cities: [
            { code: '370100', name: '济南市' },
            { code: '370500', name: '东营市' },
          ],
        },
      ],
    }))

    const { descriptor } = parse(videoDetailSource, { filename: 'ContentVideoPage.vue' })
    const script = compileScript(descriptor, { id: 'video-detail-display' })
    const template = compileTemplate({
      source: descriptor.template?.content ?? '',
      filename: 'ContentVideoPage.vue',
      id: 'video-detail-display',
      compilerOptions: { bindingMetadata: script.bindings },
    })
    const scriptJs = transpileModule(script.content, {
      compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
    }).outputText
    const renderJs = transpileModule(template.code, {
      compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
    }).outputText

    const stubComponent = (name: string) => Vue.defineComponent({
      name,
      setup(_, { slots }) {
        return () => Vue.h('div', { 'data-stub': name }, slots.default?.())
      },
    })
    const deps: Record<string, unknown> = {
      vue: { ...Vue, onBeforeUnmount: () => undefined },
      '@/app-shell/presence/use-presence-video-keepalive': {
        usePresenceVideoKeepAlive: () => ({ onPlay: () => undefined, onStop: () => undefined }),
      },
      '@/features/favorite/application/favorite-preview': { FAVORITE_PREVIEW_ENABLED: true },
      '@/features/favorite/presentation/FavoriteButton.vue': { default: stubComponent('FavoriteButton') },
      '@/features/inspection/data/service-flow/uni-booking-http-client': {
        platformCityApi: { load: loadDirectory },
      },
      '@/shared/city/state/current-city': { useCurrentCityStore },
      '@/shared/http/public-api-request': { ApiRequestError },
      '@/shared/share/share-link': { buildShareLink: (path: string) => path },
      '@/shared/ui/AppHeadBacking.vue': { default: stubComponent('AppHeadBacking') },
      '@/shared/ui/LineIcon.vue': { default: stubComponent('LineIcon') },
      '../../application/content-refs': contentRefs,
      '../../application/content-view': contentView,
      '../../application/video-view': videoViewMod,
      '../../data/content-linked-apis': { contentLinkedApis: {} },
      '../../navigation/content-routes': contentRoutes,
      '../shared/AuthorAvatar.vue': compileAvatar(),
      '../shared/PersonalFollow.vue': { default: stubComponent('PersonalFollow') },
      '../shared/ContentOptions.vue': { default: stubComponent('ContentOptions') },
      './VideoDetailComments.vue': { default: stubComponent('VideoDetailComments') },
      './VideoShareSheet.vue': { default: stubComponent('VideoShareSheet') },
    }
    const scriptMod: { exports: { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } } = { exports: {} }
    new Function('module', 'exports', 'require', scriptJs)(scriptMod, scriptMod.exports, (id: string) => deps[id])
    const renderMod: { exports: { render?: (...args: unknown[]) => Vue.VNode } } = { exports: {} }
    new Function('module', 'exports', 'require', renderJs)(renderMod, renderMod.exports, (id: string) => deps[id])

    const loadVideo = vi.fn(async () => ({
      videoId: 'v-user-1',
      title: 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ',
      author: { kind: 'USER' as const, organizationId: null, name: '买**' },
      sponsored: false,
      cityCode: '370500',
      coverImage: null,
      sample: false,
      publishedAt: '2026-12-16T02:00:00Z',
      durationSeconds: 32,
      orientation: 'PORTRAIT' as const,
      playUrl: 'https://cdn.example/v-user-1.mp4',
      caption: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
      tags: ['SUPERLONGTAGWITHOUTSPACES1234567890'],
      refs: [],
      likeCount: 0,
      commentCount: 0,
      liked: false,
      followingAuthor: false,
    }))

    const props = {
      videoId: 'v-user-1',
      cityCode: '370500',
      api: { loadVideo, setLiked: vi.fn(), loadShareCode: vi.fn() },
      accessToken: null,
    }
    const setupResult = scriptMod.exports.default?.setup?.(
      props,
      { emit: () => undefined, expose: () => undefined },
    ) as Record<string, unknown>
    await new Promise((resolve) => setTimeout(resolve, 20))
    const proxied = Vue.proxyRefs(setupResult)
    const vnode = renderMod.exports.render?.call(proxied, proxied, [], props, proxied, {}, {})
    const settledHtml = vnode ? await renderToString(Vue.createSSRApp({ render: () => vnode })) : ''

    // 1) Footnote renders even when refs is empty ([]), and refs block itself is absent.
    expect(settledHtml).not.toContain('data-testid="content-video-refs"')
    expect(settledHtml).toContain('内容由用户发布，经平台审核，只代表发布人的看法。')

    // 2) Unified round initial avatar + 用户投稿 label instead of shield icon.
    expect(settledHtml).toContain('data-testid="content-video-author-avatar"')
    expect(settledHtml).toContain('#7a5af8')
    expect(settledHtml).toContain('>买<')
    expect(settledHtml).toContain('用户投稿')

    // 3) Cross-city fallback resolves 东营 via platformCityApi instead of falling back to 视频.
    expect(loadDirectory).toHaveBeenCalled()
    expect(settledHtml).toContain('12/16 发布 · 东营')

    // 4) Long unbroken title, caption, and tags all wrap anywhere.
    const styleSection = videoDetailSource.slice(videoDetailSource.indexOf('<style'))
    for (const selector of ['\\.video__title', '\\.video__caption', '\\.video__tags']) {
      const match = styleSection.match(new RegExp(`${selector}\\s*\\{([^}]*)\\}`))
      expect(match?.[1] ?? '').toContain('overflow-wrap: anywhere;')
    }
  })
})

describe('discover video channel', () => {
  it('reads 视频 from the content feed as a waterfall', async () => {
    const calls: string[] = []
    const feed: ContentFeedPage = {
      hasMore: false,
      total: 1,
      items: [articleCard({ articleId: 'v1', kind: 'VIDEO', video: { durationSeconds: 192, orientation: 'LANDSCAPE' } })],
    }
    const source = createDiscoverFeedSource({
      content: { loadFeed: async (channel) => { calls.push(channel); return feed } },
    })

    const videos = await source.loadPage('VIDEO', CITY, 1)
    expect(calls).toEqual(['VIDEO'])
    expect(videos.entries).toEqual(feed.items)
    expect(isWaterfallChannel('VIDEO')).toBe(true)
    expect(isWaterfallChannel('RECOMMEND')).toBe(true)
    expect(isWaterfallChannel('KNOWLEDGE')).toBe(false)
  })

  it('uses a stable renderjs media-state computed reference, single reused player, and 3-slot follow-finger track', () => {
    expect(videoFeedSource).toContain(':media-state="inlineMediaState"')
    expect(videoFeedSource).not.toContain(':media-state="{')
    expect(videoFeedSource).not.toContain(":key=\"'inline-' + current.videoId\"")
    expect(videoFeedSource).not.toContain(':key="current.videoId"')
    expect(videoFeedSource).toContain('class="feed__track"')
    expect(videoFeedSource).toContain('feed__slot--prev')
    expect(videoFeedSource).toContain('feed__slot--next')
    expect(videoFeedSource).toContain('@touchmove="onTouchMove"')
  })

  it('reuses a single Android HTMLVideoElement across swipes, resets same-URL clips to 0, and throttles timeupdate dispatches', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-28T03:00:00Z'))
    try {
      const listeners = new Map<string, () => void>()
      const attrs = new Map<string, string>()
      const dispatched: Array<{ type: string; detail: unknown }> = []
      let playCalls = 0
      let pauseCalls = 0
      let loadCalls = 0

      const fakeVideo = {
        parentNode: null as unknown,
        loop: false,
        playsInline: false,
        preload: '',
        muted: false,
        controls: false,
        poster: '',
        currentTime: 0,
        duration: 30,
        videoWidth: 720,
        videoHeight: 1280,
        style: { cssText: '', pointerEvents: '', objectFit: '' },
        set src(val: string) { attrs.set('src', val) },
        get src() { return attrs.get('src') ?? '' },
        hasAttribute: (k: string) => attrs.has(k),
        removeAttribute: (k: string) => { attrs.delete(k) },
        setAttribute: (k: string, v: string) => { attrs.set(k, v) },
        addEventListener: (type: string, cb: () => void) => { listeners.set(type, cb) },
        play: () => { playCalls += 1; return Promise.resolve() },
        pause: () => { pauseCalls += 1 },
        load: () => { loadCalls += 1 },
      }
      const fakeHost = {
        isConnected: true,
        child: null as unknown,
        querySelector: () => fakeHost.child,
        appendChild: (el: unknown) => {
          fakeHost.child = el
          ;(el as { parentNode: unknown }).parentNode = fakeHost
        },
        dispatchEvent: (evt: { type: string; detail?: unknown }) => {
          dispatched.push({ type: evt.type, detail: evt.detail })
          return true
        },
      }
      vi.stubGlobal('document', { createElement: () => fakeVideo })
      vi.stubGlobal('CustomEvent', class {
        constructor(readonly type: string, init?: { detail?: unknown }) { this.detail = init?.detail }
        readonly detail: unknown
      })

      const ctx: Record<string, unknown> = {}
      const first = { videoId: 'v1', src: 'https://cdn.example/a.mp4', poster: 'https://cdn.example/a.jpg', muted: false, fit: 'cover' }
      androidFeedRenderer.methods.sync.call(ctx, first, undefined, null, { $el: fakeHost as unknown as HTMLElement })
      expect(playCalls).toBe(1)
      expect(fakeVideo.src).toBe('https://cdn.example/a.mp4')

      // First timeupdate dispatches immediately; bursts within 250ms are throttled.
      fakeVideo.currentTime = 1.2
      listeners.get('timeupdate')?.()
      vi.advanceTimersByTime(80)
      fakeVideo.currentTime = 1.3
      listeners.get('timeupdate')?.()
      expect(dispatched.filter((e) => e.type === 'timeupdate')).toHaveLength(1)

      vi.advanceTimersByTime(200)
      fakeVideo.currentTime = 1.5
      listeners.get('timeupdate')?.()
      expect(dispatched.filter((e) => e.type === 'timeupdate')).toHaveLength(2)

      // Swiping to a different videoId that shares the same URL reuses the element and rewinds to 0s.
      const secondSameUrl = { videoId: 'v2', src: 'https://cdn.example/a.mp4', poster: 'https://cdn.example/b.jpg', muted: false, fit: 'cover' }
      androidFeedRenderer.methods.sync.call(ctx, secondSameUrl, first, null, { $el: fakeHost as unknown as HTMLElement })
      expect(fakeVideo.currentTime).toBe(0)
      expect(playCalls).toBe(2)
      expect(loadCalls).toBe(0)

      // Swiping to a new URL switches src on the same element without destroying it.
      const thirdNewUrl = { videoId: 'v3', src: 'https://cdn.example/c.mp4', poster: 'https://cdn.example/c.jpg', muted: true, fit: 'contain' }
      androidFeedRenderer.methods.sync.call(ctx, thirdNewUrl, secondSameUrl, null, { $el: fakeHost as unknown as HTMLElement })
      expect(fakeVideo.src).toBe('https://cdn.example/c.mp4')
      expect(fakeVideo.muted).toBe(true)
      expect(fakeVideo.style.objectFit).toBe('contain')
      expect(playCalls).toBe(3)
      expect(loadCalls).toBe(0)

      // Unmount releases the decoder cleanly.
      androidFeedRenderer.beforeUnmount.call(ctx)
      expect(pauseCalls).toBe(1)
      expect(fakeVideo.hasAttribute('src')).toBe(false)
      expect(loadCalls).toBe(1)
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })
})
