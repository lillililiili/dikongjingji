import { describe, expect, it } from 'vitest'

import type { ContentRefView } from '../application/content-refs'
import { createDiscoverFeedSource } from '../application/discover-feed'
import { isWaterfallChannel } from '../application/content-view'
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
import videoFeedSource from '../presentation/video/ContentVideoFeedPage.vue?raw'
import videoDetailSource from '../presentation/video/ContentVideoPage.vue?raw'
import commentSheetSource from '../presentation/video/VideoCommentSheet.vue?raw'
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

describe('video view', () => {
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
    // Only the decorative background may be cropped. The playable frame and its poster must fit.
    expect(videoFeedSource).toContain('class="feed__backdrop"')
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
    expect(videoFeedSource).toContain('if (comments.value || shareTarget.value)')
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
})

describe('discover video channel', () => {
  it('reads 视频 from the content feed as a waterfall', async () => {
    const calls: string[] = []
    const feed: ContentFeedPage = {
      hasMore: false,
      total: 1,
      topics: [],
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
})
