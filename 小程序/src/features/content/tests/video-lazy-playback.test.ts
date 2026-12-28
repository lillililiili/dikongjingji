import { describe, expect, it, vi } from 'vitest'

import { createVideoFeedSession, emptyVideoFeed, type VideoFeedState } from '../application/video-feed-session'
import type { ContentVideo } from '../domain/content'
import discoverSource from '../presentation/discover/ContentDiscoverPage.vue?raw'
import videoCardSource from '../presentation/discover/DiscoverVideoCard.vue?raw'
import thumbSource from '../presentation/shared/ContentThumb.vue?raw'
import videoFeedSource from '../presentation/video/ContentVideoFeedPage.vue?raw'
import videoDetailSource from '../presentation/video/ContentVideoPage.vue?raw'
import videoFeedHostSource from '../../../pages/content/video-feed.vue?raw'
import videoDetailHostSource from '../../../pages/content/video.vue?raw'
import recordedSource from '../../../pages/experience/recorded.vue?raw'
import shareSheetSource from '../../../shared/share/ShareSheet.vue?raw'
import videoShareSheetSource from '../presentation/video/VideoShareSheet.vue?raw'
import citySheetSource from '../../../shared/city/presentation/CitySelectionSheet.vue?raw'
import { CITY } from './content-fixtures'

function makeVideo(id: string): ContentVideo {
  return {
    videoId: id,
    title: `测试视频 ${id}`,
    author: { kind: 'PROVIDER', organizationId: 'org-1', name: '测试机构' },
    sponsored: false,
    cityCode: CITY,
    coverImage: { url: `https://cdn.example/${id}.jpg`, alt: id },
    sample: false,
    publishedAt: '2026-12-20T08:00:00Z',
    durationSeconds: 30,
    orientation: 'PORTRAIT',
    playUrl: `https://cdn.example/${id}.mp4`,
    caption: null,
    tags: [],
    refs: [],
    likeCount: 0,
    commentCount: 0,
    liked: false,
    followingAuthor: false,
  }
}

describe('cover-first lazy video playback & immersive feed', () => {
  it('keeps the Discover 视频 tab on the cover waterfall without auto-loading or auto-opening playback', () => {
    expect(discoverSource).not.toContain('channelStartVideo')
    expect(discoverSource).toMatch(/async function pickChannel\(next: DiscoverChannel\): Promise<void> \{[\s\S]*await selectChannel\(next\)\s*\}/)
    expect(discoverSource).toContain('data-testid="discover-paste-code"')
  })

  it('adds cover error fallbacks on DiscoverVideoCard and ContentThumb and play badge/scrim on video cards', () => {
    expect(videoCardSource).toContain('coverFailed')
    expect(videoCardSource).toContain('@error="coverFailed = !retryOriginal(poster.url, edge)"')
    expect(videoCardSource).toContain('video-card__badge')
    expect(videoCardSource).toContain('video-card__scrim')
    expect(thumbSource).toContain('imgFailed')
    expect(thumbSource).toContain('@error="imgFailed = !retryOriginal(image.url)"')
  })

  it('gates <video> mounting behind explicit play activation on video detail and recorded demo pages', () => {
    expect(videoDetailSource).toContain('v-if="videoActivated && source && !playbackFailed"')
    expect(videoDetailSource).toContain('defineExpose({ refresh, pause })')
    expect(videoDetailHostSource).toContain('detail.value?.pause?.()')
    expect(recordedSource).toContain('v-if="activated && item.videoUrl && !playbackError"')
    expect(recordedSource).toContain('data-testid="recorded-cover-play"')
  })

  it('uses vertical <swiper> with single active <video>, anti-black-screen cover, double-tap like, speed, buffering, MP pause and share', () => {
    expect(videoFeedSource).toContain('<swiper')
    expect(videoFeedSource).toContain('vertical')
    expect(videoFeedSource).toContain('v-if="idx === state.index"')
    expect(videoFeedSource).toContain('v-else-if="source && !playbackFailed && !swiperMoving"')
    expect(videoFeedSource).toContain('feed__poster')
    expect(videoFeedSource).toContain('feed__heart-burst')
    expect(videoFeedSource).toContain('data-testid="video-feed-speed"')
    expect(videoFeedSource).toContain('data-testid="video-feed-buffering"')
    expect(videoFeedSource).toMatch(/onHide\(\(\) => \{[\s\S]*#ifdef MP-WEIXIN[\s\S]*controlPlayer\('pause'\)/)
    expect(videoFeedSource).toContain("setMpPageShare('/pages/content/video-feed'")
    expect(videoFeedHostSource).toContain('onShareAppMessage')
    expect(videoFeedHostSource).toContain('onShareTimeline')
  })

  it('supports goTo(index) with clamping and boundary preloading in video-feed-session', async () => {
    let state: VideoFeedState = {
      ...emptyVideoFeed('RECOMMEND', CITY, 'v1'),
      status: 'ready',
      items: [makeVideo('v1'), makeVideo('v2'), makeVideo('v3')],
      index: 0,
      prevCursor: 'prev-1',
      nextCursor: 'next-1',
    }
    const loadStream = vi.fn(async ({ cursor, before }: { cursor: string | null; before?: string | null }) => {
      if (cursor === 'next-1') {
        return { feed: 'RECOMMEND' as const, items: [makeVideo('v4')], nextCursor: null, prevCursor: null, hasFollowedAuthors: false }
      }
      if (before === 'prev-1') {
        return { feed: 'RECOMMEND' as const, items: [makeVideo('v0')], nextCursor: null, prevCursor: null, hasFollowedAuthors: false }
      }
      return { feed: 'RECOMMEND' as const, items: [], nextCursor: null, prevCursor: null, hasFollowedAuthors: false }
    })
    const session = createVideoFeedSession({
      api: {
        loadStream,
        loadVideo: vi.fn(),
        setLiked: vi.fn(),
        setFollowing: vi.fn(),
      },
      getAccessToken: () => null,
      getState: () => state,
      setState: (next) => { state = next },
      onLoginRequired: vi.fn(),
      notify: vi.fn(),
    })

    await session.goTo(2)
    expect(state.index).toBe(2)
    expect(loadStream).toHaveBeenCalledWith(expect.objectContaining({ cursor: 'next-1' }), null)

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(state.items.map((item) => item.videoId)).toEqual(['v1', 'v2', 'v3', 'v4'])

    await session.goTo(-5)
    expect(state.index).toBe(0)
    expect(loadStream).toHaveBeenCalledWith(expect.objectContaining({ before: 'prev-1' }), null)

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(state.items.map((item) => item.videoId)).toEqual(['v0', 'v1', 'v2', 'v3', 'v4'])
    expect(state.index).toBe(1)
  })

  it('wires native open-type="share" in both share sheets and location-denied setting button in CitySelectionSheet', () => {
    expect(shareSheetSource).toContain('open-type="share"')
    expect(videoShareSheetSource).toContain('open-type="share"')
    expect(citySheetSource).toContain('data-testid="city-open-setting"')
    expect(citySheetSource).toContain("emit('openSetting')")
  })
})
