import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as http from '@/shared/http/public-api-request'

import { createKnowledgeEngagement } from '../application/knowledge-engagement'
import { createKnowledgeEngagementApi, type KnowledgeEngagement } from '../data/knowledge-engagement-api'

const summary = { articleId: 'article', readerCount: 5, likeCount: 1, liked: false }
const liked = { ...summary, likeCount: 2, liked: true }
const expired = new http.ApiRequestError('登录已过期', 401, 'COMMON_UNAUTHORIZED')

function pending() {
  let resolve!: (result: KnowledgeEngagement) => void
  const promise = new Promise<KnowledgeEngagement>((done) => { resolve = done })
  return { promise, resolve }
}

function setup(token: string | null = 'first') {
  const api = {
    load: vi.fn(async (_token: string | null) => ({ ...summary })),
    read: vi.fn(async (_token: string) => ({ ...summary, readerCount: 6 })),
    setLiked: vi.fn(async (yes: boolean, _token: string) => ({ ...(yes ? liked : summary) })),
  }
  const options = { api, getAccessToken: vi.fn(() => token), login: vi.fn(), notify: vi.fn() }
  return { ...options, ...createKnowledgeEngagement(options) }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('知识详情互动', () => {
  it('uses the article and selected city, with a bearer only for signed-in requests', async () => {
    const send = vi.spyOn(http, 'publicRequest').mockResolvedValue(summary)
    const api = createKnowledgeEngagementApi(summary.articleId, '370500')
    await api.load(null)
    await api.load('token')
    await api.read('token')
    await api.setLiked(true, 'token')
    await api.setLiked(false, 'token')
    const headers = { Authorization: 'Bearer token' }
    const url = (action: string) => `/api/v1/content/articles/article/${action}?cityCode=370500`
    expect(send.mock.calls).toEqual([
      [{ url: url('engagement'), method: 'GET', headers: undefined }],
      [{ url: url('engagement'), method: 'GET', headers }],
      [{ url: url('read'), method: 'PUT', headers }],
      [{ url: url('like'), method: 'PUT', headers }],
      [{ url: url('like'), method: 'DELETE', headers }],
    ])
    send.mockResolvedValueOnce({ ...summary, articleId: 'other' })
    await expect(api.load(null)).rejects.toThrow('知识互动数据异常')
    send.mockResolvedValueOnce({ ...summary, readerCount: -1 })
    await expect(api.load(null)).rejects.toThrow('知识互动数据异常')
  })

  it('never records guest reads and prompts for login only on an explicit like', async () => {
    const page = setup(null)
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(page.api.load).toHaveBeenCalledWith(null)
    expect(page.api.read).not.toHaveBeenCalled()
    expect(page.login).not.toHaveBeenCalled()
    await page.toggleLike()
    expect(page.login).toHaveBeenCalledOnce()
    expect(page.api.setLiked).not.toHaveBeenCalled()
  })

  it('waits for a pending like before reloading the same article', async () => {
    const slow = pending()
    const send = vi.spyOn(http, 'publicRequest').mockReturnValueOnce(slow.promise).mockResolvedValueOnce(liked)
    const save = createKnowledgeEngagementApi(summary.articleId, '370500').setLiked(true, 'token')
    const load = createKnowledgeEngagementApi(summary.articleId, '370500').load('token')
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledOnce()
    slow.resolve(liked)
    await save
    await expect(load).resolves.toEqual(liked)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('requires 8 continuous visible seconds and does not resubmit a confirmed read', async () => {
    const page = setup()
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(7_999)
    page.setVisible(false)
    await vi.advanceTimersByTimeAsync(20_000)
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(7_999)
    expect(page.api.read).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(page.api.read).toHaveBeenCalledWith('first')
    expect(page.stats.value?.readerCount).toBe(6)
    page.setVisible(false)
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(8_000)
    expect(page.api.read).toHaveBeenCalledOnce()
  })

  it('keeps the server like after a slower read, debounces taps and supports unlike', async () => {
    const page = setup()
    const read = pending()
    page.api.read.mockReturnValueOnce(read.promise)
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(8_000)
    await Promise.all([page.toggleLike(), page.toggleLike()])
    expect(page.api.setLiked).toHaveBeenCalledOnce()
    read.resolve({ ...summary, readerCount: 6 })
    await vi.advanceTimersByTimeAsync(0)
    expect(page.stats.value).toEqual({ ...liked, readerCount: 6 })
    await page.toggleLike()
    expect(page.api.setLiked.mock.calls).toEqual([[true, 'first'], [false, 'first']])
    expect(page.stats.value).toEqual({ ...summary, readerCount: 6 })
  })

  it('ignores delayed replies after hiding and resets the read timer on account change', async () => {
    const page = setup()
    const stale = pending()
    page.api.load.mockReturnValueOnce(stale.promise)
    page.setVisible(true)
    page.setVisible(false)
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(7_999)
    stale.resolve(liked)
    await vi.advanceTimersByTimeAsync(0)
    expect(page.stats.value).toEqual(summary)
    page.getAccessToken.mockReturnValue('second')
    await vi.advanceTimersByTimeAsync(1)
    expect(page.api.read).not.toHaveBeenCalled()
    expect(page.api.load).toHaveBeenLastCalledWith('second')
    await vi.advanceTimersByTimeAsync(8_000)
    expect(page.api.read).toHaveBeenCalledWith('second')
  })

  it('allows retry after a failed fetch or mutation without inventing counters', async () => {
    const page = setup()
    page.api.load.mockRejectedValueOnce(new Error('offline'))
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(page.stats.value).toBeNull()
    expect(page.errorText.value).toBeTruthy()
    await page.refresh()
    expect(page.stats.value).toEqual(summary)
    page.api.setLiked.mockRejectedValueOnce(new Error('offline'))
    await page.toggleLike()
    expect(page.notify).toHaveBeenCalledOnce()
    expect(page.stats.value).toEqual(summary)
    await page.toggleLike()
    expect(page.stats.value).toEqual(liked)
  })

  it('falls back to anonymous stats on an expired session without interrupting the article', async () => {
    const page = setup()
    page.api.load.mockRejectedValueOnce(expired)
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(page.api.load).toHaveBeenLastCalledWith(null)
    expect(page.stats.value).toEqual(summary)
    expect(page.api.read).not.toHaveBeenCalled()
    expect(page.login).not.toHaveBeenCalled()
    await page.toggleLike()
    expect(page.login).toHaveBeenCalledOnce()
    expect(page.api.setLiked).not.toHaveBeenCalled()
  })

  it('retries failed reads only while visible and handles login expiry on a write', async () => {
    const page = setup()
    page.api.read.mockRejectedValueOnce(new Error('offline'))
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(8_000)
    expect(page.errorText.value).toBeTruthy()
    expect(page.stats.value).toEqual(summary)
    await page.refresh()
    await vi.advanceTimersByTimeAsync(8_000)
    expect(page.api.read).toHaveBeenCalledTimes(2)
    expect(page.stats.value?.readerCount).toBe(6)
    page.api.setLiked.mockRejectedValueOnce(expired)
    await page.toggleLike()
    expect(page.login).toHaveBeenCalledOnce()
    expect(page.stats.value?.liked).toBe(false)
  })

  it('keeps existing stats visible during share-close/onShow revalidation and reports 404 via onMissing instead of retry error', async () => {
    const onMissing = vi.fn()
    let currentToken: string | null = 'first'
    const api = {
      load: vi.fn(async (_token: string | null) => ({ ...liked })),
      read: vi.fn(async (_token: string) => ({ ...liked, readerCount: 6 })),
      setLiked: vi.fn(async (yes: boolean, _token: string) => ({ ...(yes ? liked : summary) })),
    }
    const page = createKnowledgeEngagement({
      api,
      getAccessToken: () => currentToken,
      login: vi.fn(),
      notify: vi.fn(),
      onMissing,
    })

    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(page.stats.value).toEqual(liked)

    // Opening and closing ShareSheet triggers setVisible(false) -> setVisible(true) with a slow reload:
    // stats must NOT drop to null while re-fetching, and updated counts replace smoothly on resolve.
    const slowReload = pending()
    api.load.mockReturnValueOnce(slowReload.promise)
    page.setVisible(false)
    page.setVisible(true)
    expect(page.stats.value).toEqual(liked)
    slowReload.resolve({ ...liked, readerCount: 9, likeCount: 4 })
    await vi.advanceTimersByTimeAsync(0)
    expect(page.stats.value).toEqual({ ...liked, readerCount: 9, likeCount: 4 })

    // If user logged out while away, liked immediately clears to false without flashing readerCount/likeCount blank.
    const guestReload = pending()
    currentToken = null
    api.load.mockReturnValueOnce(guestReload.promise)
    page.setVisible(false)
    page.setVisible(true)
    expect(page.stats.value).toEqual({ ...liked, readerCount: 9, likeCount: 4, liked: false })
    guestReload.resolve({ ...summary, readerCount: 9, likeCount: 4, liked: false })
    await vi.advanceTimersByTimeAsync(0)

    // If article was offlined in Admin (404), refresh reports onMissing instead of showing '互动信息加载失败'.
    const notFound = new http.ApiRequestError('内容不存在', 404, 'CONTENT_NOT_FOUND')
    api.load.mockRejectedValueOnce(notFound)
    page.setVisible(false)
    page.setVisible(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(onMissing).toHaveBeenCalledTimes(1)
    expect(page.errorText.value).toBe('')
    expect(page.stats.value).toBeNull()
  })
})
