import { describe, expect, it, vi } from 'vitest'

import {
  buildVideoShareText,
  extractShareCode,
  planVideoShare,
  ShareCodeDetector,
  visibleVideoShareChannels,
} from '../application/video-share'
import { createContentVideoApi } from '../data/content-video-api'
import videoDetailSource from '../presentation/video/ContentVideoPage.vue?raw'
import videoFeedSource from '../presentation/video/ContentVideoFeedPage.vue?raw'
import appSource from '../../../App.vue?raw'

const VIDEO = 'f3200000-0000-4000-8000-000000000001'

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
      .toBe('【智享机器人】3 分钟看懂编程机器人 ¥Rcqifk2P¥ 复制这段话打开智享机器人 App 查看 https://m.example.com/#/pages/content/video?videoId=1')
    expect(buildVideoShareText('视频', 'Rcqifk2P', '/pages/content/video?videoId=1'))
      .toBe('【智享机器人】视频 ¥Rcqifk2P¥ 复制这段话打开智享机器人 App 查看')
  })

  it('finds a code in pasted words with either yen sign and ignores prices', () => {
    expect(extractShareCode('【智享机器人】标题 ¥Rcqifk2P¥ 复制这段话')).toBe('Rcqifk2P')
    expect(extractShareCode('看看这个￥Ab3dE9xK￥')).toBe('Ab3dE9xK')
    expect(extractShareCode('只要 ¥1299¥ 起')).toBeNull()
    expect(extractShareCode('¥129900¥')).toBeNull()
    expect(extractShareCode('¥1,299 起')).toBeNull()
    expect(extractShareCode('')).toBeNull()
    expect(extractShareCode(null)).toBeNull()
  })

  it('asks about one code once, never about the code just shared, and stays quiet when it cannot be read', async () => {
    let clipboard: string | null = '¥Rcqifk2P¥'
    const resolve = vi.fn(async (code: string) => {
      if (code === 'Gone2345') throw new Error('404')
      return { code }
    })
    const detector = new ShareCodeDetector(async () => clipboard, resolve)

    await expect(detector.detect()).resolves.toEqual({ code: 'Rcqifk2P' })
    await expect(detector.detect()).resolves.toBeNull()
    detector.remember('Mine2345')
    clipboard = '¥Mine2345¥'
    await expect(detector.detect()).resolves.toBeNull()
    clipboard = '¥Gone2345¥'
    await expect(detector.detect()).resolves.toBeNull()
    clipboard = '没有口令'
    await expect(detector.detect()).resolves.toBeNull()
    expect(resolve.mock.calls.map(([code]) => code)).toEqual(['Rcqifk2P', 'Gone2345'])

    const broken = new ShareCodeDetector(() => Promise.reject(new Error('denied')), resolve)
    await expect(broken.detect()).resolves.toBeNull()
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
