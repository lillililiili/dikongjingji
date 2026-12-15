import { describe, expect, it, vi } from 'vitest'

import {
  commentDraftRefusal,
  commentRefusal,
  createCommentSheet,
  createVideoFeedSession,
  emptyCommentSheet,
  emptyVideoFeed,
  loginVideoId,
  sendableComment,
  stashPendingCommentDraft,
  takePendingCommentDraft,
  type CommentSheetState,
  type VideoFeedState,
} from '../application/video-feed-session'
import type { ContentVideoApi } from '../data/content-video-api'
import type { ContentComment, ContentVideo, ContentVideoPage } from '../domain/content'
import { CITY } from './content-fixtures'

function video(id: string, overrides: Partial<ContentVideo> = {}): ContentVideo {
  return {
    videoId: id,
    title: `视频 ${id}`,
    author: { kind: 'PROVIDER', organizationId: 'org-1', name: '鹰眼智能巡检' },
    sponsored: false,
    cityCode: CITY,
    coverImage: null,
    sample: true,
    publishedAt: '2026-11-01T02:00:00Z',
    durationSeconds: 60,
    orientation: 'PORTRAIT',
    playUrl: null,
    caption: null,
    tags: [],
    refs: [],
    likeCount: 10,
    commentCount: 2,
    liked: false,
    followingAuthor: false,
    ...overrides,
  }
}

function comment(id: string, overrides: Partial<ContentComment> = {}): ContentComment {
  return { commentId: id, videoId: 'v1', authorName: '王**', byAuthor: false, mine: false, text: '好看',
    createdAt: '2026-11-20T02:00:00Z', ...overrides }
}

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string | null = null) { super(`HTTP ${status}`) }
}

function feedHarness(api: Partial<ContentVideoApi>, token: string | null = 'token') {
  let state: VideoFeedState = emptyVideoFeed('RECOMMEND', CITY)
  const login = vi.fn()
  const notify = vi.fn()
  const session = createVideoFeedSession({
    api: api as ContentVideoApi,
    getAccessToken: () => token,
    getState: () => state,
    setState: (next) => { state = next },
    onLoginRequired: login,
    notify,
    pageSize: 2,
  })
  return { session, state: () => state, login, notify }
}

function page(items: ContentVideo[], nextCursor: string | null = null, prevCursor: string | null = null): ContentVideoPage {
  return { feed: 'RECOMMEND', items, prevCursor, nextCursor }
}

describe('video stream session', () => {
  it('starts at the tapped video and loads the next part before the end', async () => {
    const loadStream = vi.fn()
      .mockResolvedValueOnce(page([video('v1'), video('v2')], 'c1'))
      .mockResolvedValueOnce(page([video('v3')], null))
    const { session, state } = feedHarness({ loadStream })

    await session.load('RECOMMEND', CITY, 'v1')
    expect(loadStream).toHaveBeenCalledWith({ cityCode: CITY, feed: 'RECOMMEND', startVideoId: 'v1', cursor: null, size: 2 }, 'token')
    expect(state().status).toBe('ready')
    expect(state().items.map((item) => item.videoId)).toEqual(['v1', 'v2'])

    await session.next()
    expect(state().index).toBe(1)
    // One left: the next part comes in the background.
    await vi.waitFor(() => expect(state().items).toHaveLength(3))
    expect(loadStream.mock.calls[1][0]).toMatchObject({ cursor: 'c1', startVideoId: null })
    await session.next()
    expect(state().index).toBe(2)
    await session.next()
    expect(state().index).toBe(2)
    session.prev()
    session.prev()
    session.prev()
    expect(state().index).toBe(0)
  })

  it('advances once when next is tapped at the end of a still-loading page', async () => {
    let finish!: (result: ContentVideoPage) => void
    const loadStream = vi.fn()
      .mockResolvedValueOnce(page([video('v1'), video('v2')], 'c1'))
      .mockReturnValueOnce(new Promise<ContentVideoPage>((resolve) => { finish = resolve }))
    const { session, state } = feedHarness({ loadStream })
    await session.load('RECOMMEND', CITY, null)
    await session.next()
    expect(state().loadingMore).toBe(true)

    const next = session.next()
    const repeated = session.next()
    await Promise.resolve()
    finish(page([video('v3'), video('v4')]))
    await Promise.all([next, repeated])
    expect(loadStream).toHaveBeenCalledTimes(2)
    expect(state().items[state().index].videoId).toBe('v3')
  })

  it('says when the start is gone, when the following stream needs a login, and when nothing is there', async () => {
    const loadStream = vi.fn()
      .mockRejectedValueOnce(new HttpError(404))
      .mockResolvedValueOnce(page([]))
      .mockRejectedValueOnce(new Error('offline'))
    const { session, state } = feedHarness({ loadStream })

    await session.load('RECOMMEND', CITY, 'gone')
    expect(state().status).toBe('missing')
    await session.load('FOLLOWING', CITY, null)
    expect(state().status).toBe('empty')
    expect(state().feed).toBe('FOLLOWING')
    await session.load('RECOMMEND', CITY, null)
    expect(state().status).toBe('error')

    const anonymous = feedHarness({ loadStream }, null)
    await anonymous.session.load('FOLLOWING', CITY, null)
    expect(anonymous.state().status).toBe('login')
    expect(loadStream).toHaveBeenCalledTimes(3)
  })

  it('drops the answer of an older load', async () => {
    let resolveFirst!: (value: ContentVideoPage) => void
    const loadStream = vi.fn()
      .mockReturnValueOnce(new Promise<ContentVideoPage>((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce(page([video('f1')]))
    const { session, state } = feedHarness({ loadStream })

    const first = session.load('RECOMMEND', CITY, null)
    await session.load('FOLLOWING', CITY, null)
    resolveFirst(page([video('r1')]))
    await first
    expect(state().items.map((item) => item.videoId)).toEqual(['f1'])
  })

  it('likes at once, keeps the server count, and goes back when refused', async () => {
    const setLiked = vi.fn()
      .mockResolvedValueOnce({ liked: true, likeCount: 15 })
      .mockRejectedValueOnce(new Error('offline'))
    const { session, state, notify } = feedHarness({ loadStream: vi.fn().mockResolvedValue(page([video('v1')])), setLiked })
    await session.load('RECOMMEND', CITY, null)

    const pending = session.toggleLike()
    expect(state().items[0]).toMatchObject({ liked: true, likeCount: 11 })
    await pending
    expect(state().items[0]).toMatchObject({ liked: true, likeCount: 15 })

    await session.toggleLike()
    expect(state().items[0]).toMatchObject({ liked: true, likeCount: 15 })
    expect(notify).toHaveBeenCalledWith('操作失败，请稍后重试')
  })

  it('asks for a login before a like or a follow, and after a 401', async () => {
    const loadStream = vi.fn().mockResolvedValue(page([video('v1')]))
    const anonymous = feedHarness({ loadStream, setLiked: vi.fn(), setFollowing: vi.fn() }, null)
    await anonymous.session.load('RECOMMEND', CITY, null)
    await anonymous.session.toggleLike()
    await anonymous.session.toggleFollow()
    expect(anonymous.login).toHaveBeenCalledTimes(2)

    const expired = feedHarness({ loadStream, setLiked: vi.fn().mockRejectedValue(new HttpError(401)) })
    await expired.session.load('RECOMMEND', CITY, null)
    await expired.session.toggleLike()
    expect(expired.login).toHaveBeenCalledTimes(1)
    expect(expired.state().items[0].liked).toBe(false)
  })

  it('follows the author on every video of theirs and never the platform', async () => {
    const setFollowing = vi.fn().mockResolvedValue(true)
    const { session, state, notify } = feedHarness({
      loadStream: vi.fn().mockResolvedValue(page([
        video('v1'),
        video('v2', { author: { kind: 'MERCHANT', organizationId: 'org-2', name: '示例机器人商家' } }),
        video('v3'),
        video('v4', { author: { kind: 'PLATFORM', organizationId: null, name: '东营城市运营中心' } }),
      ])),
      setFollowing,
    })
    await session.load('RECOMMEND', CITY, null)

    await session.toggleFollow()
    expect(setFollowing).toHaveBeenCalledWith('org-1', true, 'token')
    expect(state().items.map((item) => item.followingAuthor)).toEqual([true, false, true, false])
    expect(notify).toHaveBeenCalledWith('已关注')

    state().index = 3
    await session.toggleFollow()
    expect(setFollowing).toHaveBeenCalledTimes(1)
  })

  it('counts a posted comment on the side', async () => {
    const { session, state } = feedHarness({ loadStream: vi.fn().mockResolvedValue(page([video('v1')])) })
    await session.load('RECOMMEND', CITY, null)
    session.commentAdded('v1')
    expect(state().items[0].commentCount).toBe(3)
  })

  it('clears the starting video when switching from recommend to anonymous following before signing in', async () => {
    const loadStream = vi.fn().mockResolvedValueOnce(page([video('v1'), video('v2')]))
    const anonymous = feedHarness({ loadStream }, null)

    await anonymous.session.load('RECOMMEND', CITY, 'v1')
    expect(loginVideoId(anonymous.state())).toBe('v1')
    await anonymous.session.next()
    expect(loginVideoId(anonymous.state())).toBe('v2')

    // Switching to 关注 passes startVideoId = null; signing in from there must not carry v1/v2 back.
    await anonymous.session.load('FOLLOWING', CITY, null)
    expect(anonymous.state().status).toBe('login')
    expect(anonymous.state().startVideoId).toBeNull()
    expect(loginVideoId(anonymous.state())).toBeNull()
  })

  it('falls back to the top of the following stream when a startVideoId is not followed by the signed-in account', async () => {
    const loadStream = vi.fn()
      .mockRejectedValueOnce(new HttpError(404))
      .mockResolvedValueOnce({ feed: 'FOLLOWING', items: [], nextCursor: null })
      .mockRejectedValueOnce(new HttpError(404))
      .mockResolvedValueOnce({ feed: 'FOLLOWING', items: [video('f1', { followingAuthor: true })], nextCursor: null })
    const { session, state } = feedHarness({ loadStream })

    await session.load('FOLLOWING', CITY, 'v1')
    expect(loadStream).toHaveBeenNthCalledWith(1, { cityCode: CITY, feed: 'FOLLOWING', startVideoId: 'v1', cursor: null, size: 2 }, 'token')
    expect(loadStream).toHaveBeenNthCalledWith(2, { cityCode: CITY, feed: 'FOLLOWING', startVideoId: null, cursor: null, size: 2 }, 'token')
    expect(state().status).toBe('empty')
    expect(state().hasFollowedAuthors).toBe(false)
    expect(state().startVideoId).toBeNull()

    await session.load('FOLLOWING', CITY, 'v1')
    expect(state().status).toBe('ready')
    expect(state().startVideoId).toBeNull()
    expect(state().items.map((item) => item.videoId)).toEqual(['f1'])

    loadStream.mockResolvedValueOnce({ feed: 'FOLLOWING', items: [], nextCursor: null, hasFollowedAuthors: true })
    await session.load('FOLLOWING', '370100', null)
    expect(state().status).toBe('empty')
    expect(state().hasFollowedAuthors).toBe(true)
  })

  it('preloads videos above a middle start without jumping, and paginates upwards on swipe down', async () => {
    let finishFirstPrev!: (result: ContentVideoPage) => void
    const loadStream = vi.fn()
      .mockResolvedValueOnce(page([video('v4'), video('v5')], 'c5', 'b4'))
      .mockReturnValueOnce(new Promise<ContentVideoPage>((resolve) => { finishFirstPrev = resolve }))
      .mockResolvedValueOnce(page([video('v1')], null, null))
    const { session, state } = feedHarness({ loadStream })

    await session.load('RECOMMEND', CITY, 'v4')
    expect(state().items.map((item) => item.videoId)).toEqual(['v4', 'v5'])
    expect(state().index).toBe(0)
    expect(state().loadingPrev).toBe(true)
    expect(loadStream).toHaveBeenNthCalledWith(2, {
      cityCode: CITY,
      feed: 'RECOMMEND',
      startVideoId: null,
      cursor: null,
      before: 'b4',
      size: 2,
    }, 'token')

    // Tapping prev twice while the upper page is still arriving steps back strictly once (v4 -> v3).
    const firstPrev = session.prev()
    const repeatedPrev = session.prev()
    finishFirstPrev(page([video('v2'), video('v3')], 'c3', 'b2'))
    await Promise.all([firstPrev, repeatedPrev])

    expect(state().items.map((item) => item.videoId)).toEqual(['v2', 'v3', 'v4', 'v5'])
    expect(state().items[state().index].videoId).toBe('v3')
    // Index 1 is within PRELOAD_DISTANCE (1) of the top, so v1 is fetched in the background.
    await vi.waitFor(() => expect(state().items).toHaveLength(5))
    expect(state().items.map((item) => item.videoId)).toEqual(['v1', 'v2', 'v3', 'v4', 'v5'])
    expect(state().items[state().index].videoId).toBe('v3')
    expect(state().prevCursor).toBeNull()

    await session.prev()
    expect(state().items[state().index].videoId).toBe('v2')
    await session.prev()
    expect(state().items[state().index].videoId).toBe('v1')
    expect(state().index).toBe(0)
    await session.prev()
    expect(state().index).toBe(0)
  })

  it('still advances next when an upper preload finishes while waiting for the next page', async () => {
    let finishPrev!: (result: ContentVideoPage) => void
    let finishNext!: (result: ContentVideoPage) => void
    const loadStream = vi.fn()
      .mockResolvedValueOnce(page([video('v3')], 'c3', 'b3'))
      .mockReturnValueOnce(new Promise<ContentVideoPage>((resolve) => { finishPrev = resolve }))
      .mockReturnValueOnce(new Promise<ContentVideoPage>((resolve) => { finishNext = resolve }))
    const { session, state } = feedHarness({ loadStream })

    await session.load('RECOMMEND', CITY, 'v3')
    const advancing = session.next()
    finishPrev(page([video('v1'), video('v2')], null, null))
    await Promise.resolve()
    finishNext(page([video('v4')], null, null))
    await advancing

    expect(state().items.map((item) => item.videoId)).toEqual(['v1', 'v2', 'v3', 'v4'])
    expect(state().items[state().index].videoId).toBe('v4')
  })

  it('refreshes the active video on return from detail, syncs author follow, and drops stale or failed reads', async () => {
    let finishStale!: (value: ContentVideo) => void
    const loadStream = vi.fn()
      .mockResolvedValueOnce(page([
        video('v1'),
        video('v2'),
        video('v3', { author: { kind: 'MERCHANT', organizationId: 'org-2', name: '示例机器人商家' } }),
      ]))
      .mockResolvedValueOnce(page([video('v9')]))
    const loadVideo = vi.fn()
      .mockResolvedValueOnce(video('v1', { liked: true, likeCount: 18, commentCount: 7, followingAuthor: true }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockReturnValueOnce(new Promise<ContentVideo>((resolve) => { finishStale = resolve }))
    const { session, state } = feedHarness({ loadStream, loadVideo })

    await session.load('RECOMMEND', CITY, 'v1')
    await session.refreshCurrent()
    expect(loadVideo).toHaveBeenCalledWith('v1', CITY, 'token')
    expect(state().items[0]).toMatchObject({ liked: true, likeCount: 18, commentCount: 7, followingAuthor: true })
    expect(state().items[1].followingAuthor).toBe(true)
    expect(state().items[2].followingAuthor).toBe(false)

    // Network blips on return keep the loaded stream intact.
    await session.refreshCurrent()
    expect(state().status).toBe('ready')
    expect(state().items[0]).toMatchObject({ liked: true, likeCount: 18, commentCount: 7 })

    // A refresh started before a stream switch must not write into the new stream.
    const stale = session.refreshCurrent()
    await session.load('FOLLOWING', CITY, null)
    finishStale(video('v1', { liked: false, likeCount: 99 }))
    await stale
    expect(state().items.map((item) => item.videoId)).toEqual(['v9'])
  })

  it('keeps local like, follow, and comment writes that finish before an older refreshCurrent read returns', async () => {
    let finishRefresh!: (value: ContentVideo) => void
    const loadStream = vi.fn().mockResolvedValueOnce(page([video('v1'), video('v2')]))
    const loadVideo = vi.fn().mockReturnValueOnce(new Promise<ContentVideo>((resolve) => { finishRefresh = resolve }))
    const setLiked = vi.fn().mockResolvedValueOnce({ liked: true, likeCount: 11 })
    const setFollowing = vi.fn().mockResolvedValueOnce(true)
    const { session, state } = feedHarness({ loadStream, loadVideo, setLiked, setFollowing })

    await session.load('RECOMMEND', CITY, 'v1')
    const refreshing = session.refreshCurrent()

    // Local writes start and complete while the earlier GET /videos/v1 is still in flight.
    await session.toggleLike()
    await session.toggleFollow()
    session.commentAdded('v1')
    expect(state().items[0]).toMatchObject({ liked: true, likeCount: 11, commentCount: 3, followingAuthor: true })

    finishRefresh(video('v1', { liked: false, likeCount: 10, commentCount: 2, followingAuthor: false }))
    await refreshing

    expect(state().items[0]).toMatchObject({ liked: true, likeCount: 11, commentCount: 3, followingAuthor: true })
    expect(state().items[1].followingAuthor).toBe(true)
  })
})

function sheetHarness(api: Partial<ContentVideoApi>, token: string | null = 'token') {
  let state: CommentSheetState = emptyCommentSheet('v1')
  const login = vi.fn()
  const notify = vi.fn()
  const posted = vi.fn()
  let keys = 0
  const sheet = createCommentSheet({
    api: api as ContentVideoApi,
    getAccessToken: () => token,
    getState: () => state,
    setState: (next) => { state = next },
    createKey: () => `key-${++keys}`,
    onLoginRequired: login,
    notify,
    onPosted: posted,
    pageSize: 2,
  })
  return { sheet, state: () => state, login, notify, posted }
}

describe('comment sheet', () => {
  it('lists newest first page by page and puts a posted comment on top', async () => {
    const loadComments = vi.fn()
      .mockResolvedValueOnce({ total: 3, hasMore: true, items: [comment('c3'), comment('c2')] })
      .mockResolvedValueOnce({ total: 3, hasMore: false, items: [comment('c2'), comment('c1')] })
    const postComment = vi.fn().mockResolvedValue(comment('c4', { mine: true, text: '我也想去' }))
    const { sheet, state, posted } = sheetHarness({ loadComments, postComment })

    await sheet.open('v1')
    await sheet.loadMore()
    expect(state().items.map((item) => item.commentId)).toEqual(['c3', 'c2', 'c1'])
    expect(state().hasMore).toBe(false)

    expect(await sheet.send('  我也想去 ')).toBe(true)
    expect(postComment).toHaveBeenCalledWith('v1', 'key-1', '我也想去', 'token')
    expect(state().items[0].commentId).toBe('c4')
    expect(state().total).toBe(4)
    expect(posted).toHaveBeenCalledWith('v1')
  })

  it('keeps the key for a retry of the same text and says why a comment was refused', async () => {
    const postComment = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(comment('c9', { mine: true }))
      .mockRejectedValueOnce(new HttpError(422, 'CONTENT_COMMENT_BLOCKED'))
      .mockRejectedValueOnce(new HttpError(429, 'CONTENT_COMMENT_TOO_FREQUENT'))
    const { sheet, state } = sheetHarness({
      loadComments: vi.fn().mockResolvedValue({ total: 0, hasMore: false, items: [] }),
      postComment,
    })
    await sheet.open('v1')

    expect(await sheet.send('好看')).toBe(false)
    expect(state().sendError).toBe('发送失败，请检查网络后重试')
    expect(await sheet.send('好看')).toBe(true)
    expect(postComment.mock.calls[0][1]).toBe(postComment.mock.calls[1][1])

    expect(await sheet.send('加微信')).toBe(false)
    expect(state().sendError).toContain('不允许发布')
    expect(await sheet.send('再来一条')).toBe(false)
    expect(state().sendError).toBe('评论太频繁，请稍后再试')
    expect(postComment.mock.calls[3][1]).not.toBe(postComment.mock.calls[2][1])
  })

  it('asks for a login to comment or report, and reports once with the reason', async () => {
    const reportComment = vi.fn().mockResolvedValue('ABUSE')
    const anonymous = sheetHarness({
      loadComments: vi.fn().mockResolvedValue({ total: 0, hasMore: false, items: [] }),
      postComment: vi.fn(),
      reportComment,
    }, null)
    await anonymous.sheet.open('v1')
    expect(await anonymous.sheet.send('好看')).toBe(false)
    expect(takePendingCommentDraft('v1', 'token')).toBe('好看')
    await anonymous.sheet.report('c1', 'ABUSE')
    expect(anonymous.login).toHaveBeenCalledTimes(2)
    expect(reportComment).not.toHaveBeenCalled()

    const signedIn = sheetHarness({ reportComment })
    await signedIn.sheet.report('c1', 'ABUSE')
    expect(reportComment).toHaveBeenCalledWith('c1', 'ABUSE', 'token')
    expect(signedIn.notify).toHaveBeenCalledWith('已收到举报，平台会尽快核实')
  })

  it('sends one line of at most 200 characters', () => {
    expect(sendableComment('  好看\n真好看 ')).toBe('好看 真好看')
    expect(sendableComment('   ')).toBeNull()
    expect(sendableComment('好'.repeat(200))).toHaveLength(200)
    expect(sendableComment('好'.repeat(201))).toBeNull()
    expect(commentRefusal(new HttpError(404))).toBe('视频已下线，不能再评论')
    expect(commentDraftRefusal('好'.repeat(201))).toBe('评论最多 200 字，现在 201 字')
    expect(commentDraftRefusal('好'.repeat(200))).toBeNull()
    expect(commentDraftRefusal('  ')).toBe('评论不能为空')
  })

  it('F08: a comment sent while the last one is still going out is refused with a notice, not dropped', async () => {
    let finishFirst: (value: ContentComment) => void = () => {}
    const postComment = vi.fn()
      .mockImplementationOnce(() => new Promise<ContentComment>((resolve) => { finishFirst = resolve }))
      .mockResolvedValueOnce(comment('c2', { text: '第二条', mine: true }))
    const { sheet, state, notify } = sheetHarness({
      loadComments: vi.fn().mockResolvedValue({ total: 0, hasMore: false, items: [] }),
      postComment,
    })
    await sheet.open('v1')
    const first = sheet.send('第一条')
    expect(state().sending).toBe(true)
    expect(await sheet.send('第二条')).toBe(false)
    expect(notify).toHaveBeenCalledWith('上一条还在发送，稍等一下再发')
    expect(postComment).toHaveBeenCalledTimes(1)
    finishFirst(comment('c1', { text: '第一条', mine: true }))
    expect(await first).toBe(true)
    expect(await sheet.send('第二条')).toBe(true)
    expect(postComment).toHaveBeenCalledTimes(2)
    expect(state().items.map((item) => item.text)).toEqual(['第二条', '第一条'])
  })

  it('stashes an unsent comment draft across login redirect and consumes it once for a fresh token on the same video within TTL', async () => {
    const loadComments = vi.fn().mockResolvedValue({ total: 0, hasMore: false, items: [] })
    const anonymous = sheetHarness({ loadComments, postComment: vi.fn() }, null)
    await anonymous.sheet.open('v1')

    expect(await anonymous.sheet.send('  机器狗夜间巡检续航多久？\n想了解具体参数  ')).toBe(false)
    expect(anonymous.login).toHaveBeenCalledTimes(1)
    // Canceled login (still null token) must not consume or pop open the draft.
    expect(takePendingCommentDraft('v1', null)).toBeNull()
    expect(takePendingCommentDraft('v1', 'fresh-token')).toBe('机器狗夜间巡检续航多久？ 想了解具体参数')
    expect(takePendingCommentDraft('v1', 'fresh-token')).toBeNull()

    const expiredSession = sheetHarness({
      loadComments,
      postComment: vi.fn().mockRejectedValueOnce(new HttpError(401)),
    }, 'expired-token')
    await expiredSession.sheet.open('v1')
    expect(await expiredSession.sheet.send('登录过期时敲好的长评论也不能丢')).toBe(false)
    expect(expiredSession.login).toHaveBeenCalledTimes(1)
    // Canceled login while localStorage still holds the rejected expired token must not misfire.
    expect(takePendingCommentDraft('v1', 'expired-token')).toBeNull()
    expect(takePendingCommentDraft('v1', 'renewed-token')).toBe('登录过期时敲好的长评论也不能丢')
    expect(takePendingCommentDraft('v1', 'renewed-token')).toBeNull()

    stashPendingCommentDraft('v1', '切走其他视频时清掉旧草稿', null, 1_000)
    expect(takePendingCommentDraft('v2', 'fresh-token', 2_000)).toBeNull()
    expect(takePendingCommentDraft('v1', 'fresh-token', 2_000)).toBeNull()

    stashPendingCommentDraft('v1', '超过十分钟自动失效', null, 1_000)
    expect(takePendingCommentDraft('v1', 'fresh-token', 1_000 + 10 * 60_000 + 1)).toBeNull()
  })

  it('queues a send tapped while comments are still loading and notifies on error instead of dropping the tap', async () => {
    let finishLoad!: (value: { total: number; hasMore: boolean; items: ContentComment[] }) => void
    const loadComments = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { finishLoad = resolve }))
      .mockRejectedValueOnce(new Error('offline'))
    const postComment = vi.fn().mockResolvedValueOnce(comment('c-queued', { mine: true, text: '回跳后立刻点发送' }))
    const { sheet, state, notify, posted } = sheetHarness({ loadComments, postComment })

    const opening = sheet.open('v1')
    expect(state().status).toBe('loading')

    const sending = sheet.send('回跳后立刻点发送')
    expect(state().sending).toBe(true)
    expect(await sheet.send('重复连点')).toBe(false)
    expect(notify).toHaveBeenCalledWith('上一条还在发送，稍等一下再发')

    finishLoad({ total: 1, hasMore: false, items: [comment('c1')] })
    await opening
    expect(await sending).toBe(true)
    expect(postComment).toHaveBeenCalledTimes(1)
    expect(state().items.map((item) => item.commentId)).toEqual(['c-queued', 'c1'])
    expect(state().total).toBe(2)
    expect(state().sending).toBe(false)
    expect(posted).toHaveBeenCalledWith('v1')

    await sheet.open('v1')
    expect(state().status).toBe('error')
    expect(await sheet.send('失败态点发送要有提示')).toBe(false)
    expect(notify).toHaveBeenCalledWith('评论加载失败，请先重新加载')
    expect(postComment).toHaveBeenCalledTimes(1)

    // Closing the sheet (comments = null -> emptyCommentSheet('')) while open() is still loading cancels queued send silently.
    let finishClosedLoad!: (value: { total: number; hasMore: boolean; items: ContentComment[] }) => void
    let closedState: CommentSheetState | null = emptyCommentSheet('v1')
    const closeNotify = vi.fn()
    const closePost = vi.fn()
    const closable = createCommentSheet({
      api: {
        loadComments: vi.fn().mockImplementationOnce(() => new Promise((resolve) => { finishClosedLoad = resolve })),
        postComment: closePost,
        reportComment: vi.fn(),
      },
      getAccessToken: () => 'token',
      getState: () => closedState ?? emptyCommentSheet(''),
      setState: (next) => { if (closedState) closedState = next },
      createKey: () => 'key-close',
      onLoginRequired: vi.fn(),
      notify: closeNotify,
    })
    const closedOpening = closable.open('v1')
    const canceledSend = closable.send('加载中关掉面板不再发也不误报失败')
    closedState = null
    finishClosedLoad({ total: 0, hasMore: false, items: [] })
    await closedOpening
    expect(await canceledSend).toBe(false)
    expect(closePost).not.toHaveBeenCalled()
    expect(closeNotify).not.toHaveBeenCalled()
  })
})
