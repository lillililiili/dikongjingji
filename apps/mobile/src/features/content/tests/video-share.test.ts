import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  buildVideoShareText,
  extractShareCode,
  planVideoShare,
  visibleVideoShareChannels,
} from '../application/video-share'
import { createContentVideoApi } from '../data/content-video-api'
import { contentVideoApi } from '../data/content-video-api-client'
import videoDetailSource from '../presentation/video/ContentVideoPage.vue?raw'
import videoFeedSource from '../presentation/video/ContentVideoFeedPage.vue?raw'
import shareSheetSource from '../presentation/video/VideoShareSheet.vue?raw'
import appSource from '../../../App.vue?raw'

const VIDEO = 'f3200000-0000-4000-8000-000000000001'

vi.mock('../data/content-video-api-client', () => ({ contentVideoApi: { resolveShareCode: vi.fn() } }))

describe('video share (淘宝式分享, contract 1.5.0)', () => {
  it('shows WeChat, Moments, QQ, copy code and copy link everywhere and 更多 only in the App', () => {
    expect(visibleVideoShareChannels('web').map((option) => option.label))
      .toEqual(['微信好友', '朋友圈', 'QQ', '复制口令', '复制链接'])
    expect(visibleVideoShareChannels('app').map((option) => option.label))
      .toEqual(['微信好友', '朋友圈', 'QQ', '复制口令', '复制链接', '更多'])
  })

  it('calls WeChat and QQ in the App and copies the code with where to paste it on the web', () => {
    expect(planVideoShare('WECHAT_SESSION', 'app')).toEqual({ kind: 'NATIVE', provider: 'weixin', scene: 'WXSceneSession' })
    expect(planVideoShare('WECHAT_TIMELINE', 'app')).toEqual({ kind: 'NATIVE', provider: 'weixin', scene: 'WXSceneTimeline' })
    expect(planVideoShare('QQ', 'app')).toEqual({ kind: 'NATIVE', provider: 'qq' })
    expect(planVideoShare('SYSTEM', 'app')).toEqual({ kind: 'SYSTEM' })
    expect(planVideoShare('WECHAT_SESSION', 'web')).toEqual({ kind: 'COPY', what: 'CODE', hint: '口令已复制，打开微信粘贴给好友' })
    expect(planVideoShare('QQ', 'web')).toEqual({ kind: 'COPY', what: 'CODE', hint: '口令已复制，打开QQ粘贴给好友' })
    expect(planVideoShare('COPY_CODE', 'app')).toEqual({ kind: 'COPY', what: 'CODE', hint: '口令已复制，粘贴给好友就能看' })
    expect(planVideoShare('COPY_LINK', 'web')).toEqual({ kind: 'COPY', what: 'LINK', hint: '链接已复制' })
  })

  it('writes the code between ¥ signs and adds the link only when it is a web address', () => {
    expect(buildVideoShareText(' 3 分钟看懂编程机器人 ', 'Rcqifk2P', 'https://m.example.com/#/pages/content/video?videoId=1'))
      .toBe('【人人低空】3 分钟看懂编程机器人 ¥Rcqifk2P¥ 复制这段话打开人人低空 App 查看 https://m.example.com/#/pages/content/video?videoId=1')
    expect(buildVideoShareText('视频', 'Rcqifk2P', '/pages/content/video?videoId=1'))
      .toBe('【人人低空】视频 ¥Rcqifk2P¥ 复制这段话打开人人低空 App 查看')
  })

  it('only sends codes from our shares or a standalone yen-wrapped code, never arbitrary text or links', () => {
    expect(extractShareCode('【人人低空】标题 ¥Rcqifk2P¥ 复制这段话')).toBe('Rcqifk2P')
    expect(extractShareCode('【百工智汇】标题 ¥Rcqifk2P¥ 复制这段话')).toBe('Rcqifk2P')
    expect(extractShareCode('  ￥Ab3dE9xK￥  ')).toBe('Ab3dE9xK')
    expect(extractShareCode(buildVideoShareText('标题含¥Fake1234¥', 'Rcqifk2P', null))).toBe('Rcqifk2P')
    expect(extractShareCode('其他应用的分享 ￥Ab3dE9xK￥')).toBeNull()
    expect(extractShareCode('https://example.com/?code=¥Rcqifk2P¥')).toBeNull()
    expect(extractShareCode('只要 ¥1299¥ 起')).toBeNull()
    expect(extractShareCode('¥129900¥')).toBeNull()
    expect(extractShareCode('¥1,299 起')).toBeNull()
    expect(extractShareCode('')).toBeNull()
    expect(extractShareCode(null)).toBeNull()
  })

  it('asks the server for the code and what a code opens, without a login', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ videoId: VIDEO, code: 'Rcqifk2P' })
      .mockResolvedValueOnce({ code: 'Rcqifk2P', videoId: VIDEO, cityCode: '370500', title: ' 编程机器人 ', coverImage: null })
      .mockResolvedValueOnce({ videoId: VIDEO, code: '' })
    const api = createContentVideoApi(request)

    await expect(api.loadShareCode(VIDEO)).resolves.toBe('Rcqifk2P')
    expect(request).toHaveBeenLastCalledWith({ method: 'PUT', url: `/api/v1/content/videos/${VIDEO}/share-code` })
    await expect(api.resolveShareCode('Rcqifk2P')).resolves.toEqual({
      code: 'Rcqifk2P', videoId: VIDEO, cityCode: '370500', title: '编程机器人', coverImage: null,
    })
    expect(request).toHaveBeenLastCalledWith({ method: 'GET', url: '/api/v1/content/share-codes/Rcqifk2P' })
    await expect(api.loadShareCode(VIDEO)).rejects.toThrow('分享口令无效')
  })

  it('opens the share sheet on both video pages and reads the clipboard when the App comes to the front', () => {
    for (const source of [videoDetailSource, videoFeedSource]) {
      expect(source).toContain('<VideoShareSheet :target="shareTarget" :load-share-code="api.loadShareCode"')
      expect(source).not.toContain('@/shared/share/ShareSheet.vue')
    }
    expect(appSource).toMatch(/onShow\(\(\) => \{[\s\S]*checkClipboardShareCode\(\)/)
  })
})

describe('opening a copied video when the App returns to the foreground', () => {
  const resolve = vi.mocked(contentVideoApi.resolveShareCode)
  const code = 'Rcqifk2P'
  const target = { code, videoId: VIDEO, cityCode: '370100', title: '编程机器人', coverImage: null }
  const url = `/pages/content/video?videoId=${VIDEO}&cityCode=370100`

  async function app() {
    let clipboard = `¥${code}¥`
    const pages = vi.fn().mockReturnValue([{ route: 'pages/discover/index' }])
    const uni = {
      getSystemInfoSync: vi.fn().mockReturnValue({ uniPlatform: 'app' }),
      setClipboardData: vi.fn(({ data, success }) => {
        clipboard = data
        success()
      }),
      getClipboardData: vi.fn(({ success }) => success({ data: clipboard })),
      navigateTo: vi.fn(({ success }) => success()),
      showModal: vi.fn(),
    }
    vi.stubGlobal('uni', uni)
    vi.stubGlobal('getCurrentPages', pages)
    resolve.mockResolvedValue(target)
    const { checkClipboardShareCode: check, runVideoShare } = await import('../presentation/video/video-share-runtime')
    return { uni, pages, check, runVideoShare }
  }

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
    vi.resetAllMocks()
    vi.useRealTimers()
  })

  it('opens a same-device share exactly once, using the resolved video and city, never the copied URL', async () => {
    const { uni, check, runVideoShare } = await app()
    const share = { ...target, imageUrl: null, owner: null, link: 'https://example.com/#/pages/content/video?videoId=wrong' }
    await runVideoShare('COPY_CODE', share, buildVideoShareText(target.title, code, share.link))
    uni.showModal.mockClear()
    await Promise.all([check(), check()])
    await check()
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(resolve).toHaveBeenCalledWith(code)
    expect(uni.showModal).not.toHaveBeenCalled()
    expect(uni.navigateTo).toHaveBeenCalledTimes(1)
    expect(uni.navigateTo).toHaveBeenCalledWith(expect.objectContaining({ url }))
    expect(shareSheetSource).not.toContain('rememberSharedCode')
  })

  it('retries a failed lookup or navigation and allows the same code after the clipboard changes', async () => {
    const { uni, check } = await app()
    resolve.mockRejectedValueOnce(new Error('offline'))
    uni.navigateTo.mockImplementationOnce(({ fail }) => fail())
    await check()
    await check()
    await check()
    await check()
    expect(resolve).toHaveBeenCalledTimes(3)
    expect(uni.navigateTo).toHaveBeenCalledTimes(2)
    uni.getClipboardData.mockImplementationOnce(({ success }) => success({ data: '普通文字' }))
    await check()
    await check()
    expect(uni.navigateTo).toHaveBeenCalledTimes(3)
  })

  it('waits for the cold-start page and avoids stacking the same video detail twice', async () => {
    const { uni, pages, check } = await app()
    vi.useFakeTimers()
    pages.mockReturnValue([])
    const pending = check()
    await vi.advanceTimersByTimeAsync(100)
    expect(uni.navigateTo).not.toHaveBeenCalled()
    pages.mockReturnValue([{ route: 'pages/discover/index' }])
    await vi.runAllTimersAsync()
    await pending
    expect(uni.navigateTo).toHaveBeenCalledTimes(1)
    pages.mockReturnValue([{ route: 'pages/content/video', options: { videoId: VIDEO, cityCode: '370100' } }])
    uni.getClipboardData.mockImplementationOnce(({ success }) => success({ data: '其他内容' }))
    await check()
    await check()
    expect(resolve).toHaveBeenCalledTimes(2)
    expect(uni.navigateTo).toHaveBeenCalledTimes(1)
  })

  it('never reads the clipboard on H5 or tries to open anything after permission denial', async () => {
    const { uni, check } = await app()
    uni.getSystemInfoSync.mockReturnValueOnce({ uniPlatform: 'web' })
    await check()
    expect(uni.getClipboardData).not.toHaveBeenCalled()
    uni.getClipboardData.mockImplementationOnce(({ fail }) => fail())
    await check()
    expect(resolve).not.toHaveBeenCalled()
    expect(uni.navigateTo).not.toHaveBeenCalled()
  })
})
