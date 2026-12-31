import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { jsonBody, recordingClient } from '@/core/http/recording-client'
import { createModerationApi, moderationActions, workLocation, type QueueEntry } from './social-api'
import SocialModeration from './SocialModeration.vue'

const mocks = vi.hoisted(() => ({
  http: { get: vi.fn(), post: vi.fn() }, confirm: vi.fn(), showError: vi.fn(),
}))
vi.mock('@/core/http', () => ({ http: mocks.http }))
vi.mock('@/core/ui/feedback', () => ({ confirmAction: mocks.confirm, showError: mocks.showError, notifyRecorded: vi.fn() }))

const row: QueueEntry = {
  id: 'r:1', type: 'REPORT', articleId: 'a1', kind: 'KNOWLEDGE', authorKind: 'USER', commentId: 'c1',
  title: '摄影入门', body: '评论内容', reason: 'AD_SPAM', createdAt: '2026-12-28T10:00:00Z',
  hidden: false, closed: false, enabled: true, version: 3, threadVersion: 9,
}
const base = '/api/v1/ops/content/social/'
const response = { items: [row], pendingCount: 1, total: 1, hasMore: false }

enableAutoUnmount(afterEach)
describe('评论与举报', () => {
  it('uses server paging and sends a separate version for thread actions', async () => {
    const { http, requests } = recordingClient(response)
    const api = createModerationApi(http)
    const result = await api.list({ tab: 'pending', subject: 'comment', keyword: '  摄影  ' }, 2, 10)
    expect(result).toMatchObject({ page: 2, size: 10, pendingCount: 1 })
    const url = new URL(requests[0]!.url, 'https://local.test')
    expect(url.pathname).toBe(base + 'moderation')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      page: '2', pageSize: '10', tab: 'pending', subject: 'comment', keyword: '摄影',
    })
    await api.moderate(row, 'hide')
    await api.moderate(row, 'disable-comments')
    await api.moderate(row, 'close')
    expect(requests.slice(1).map(request => jsonBody(request))).toEqual([
      { id: row.id, action: 'hide', version: 3 },
      { id: row.id, action: 'disable-comments', version: 9 },
      { id: row.id, action: 'close', version: 3 },
    ])
    await expect(api.moderate(row, 'restore')).rejects.toThrow()
  })

  it('separates reports, comments, video actions and original work routes', () => {
    expect(moderationActions({ ...row, hidden: true, enabled: false, closed: true })).toEqual(['restore', 'enable-comments'])
    expect(moderationActions({ ...row, type: 'COMMENT' })).toEqual(['hide', 'disable-comments'])
    expect(moderationActions({ ...row, commentId: null })).toEqual(['disable-comments', 'close'])
    expect(moderationActions({ ...row, kind: 'VIDEO', commentId: null })).toEqual(['close'])
    expect(workLocation(row)).toEqual({ name: 'news-reviews', query: { kind: 'KNOWLEDGE', articleId: 'a1' } })
    expect(workLocation({ ...row, kind: 'VIDEO', commentId: null })).toEqual({
      name: 'video-reviews', query: { kind: 'VIDEO', articleId: 'a1' },
    })
    expect(workLocation({ ...row, authorKind: 'PLATFORM' })).toMatchObject({ name: 'content-article', params: { articleId: 'a1' } })
  })

  it('requires confirmation, reloads state on conflict and switches server queues', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ name: 'content-moderation', path: '/content/social', component: SocialModeration }],
    })
    mocks.http.get.mockResolvedValue({ ...response, items: [{ ...row, enabled: false }] })
    mocks.http.post.mockRejectedValueOnce(new Error('version conflict'))
    mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await router.push('/content/social')
    const wrapper = mount(SocialModeration, { global: { plugins: [router, ElementPlus] } })
    await flushPromises()
    expect(wrapper.text()).toContain('广告营销')
    expect(wrapper.text()).toContain('评论已关闭')
    expect(wrapper.text()).toContain('本条未隐藏')
    expect(wrapper.text()).not.toContain('评论可见')
    const hide = () => wrapper.get('[data-testid="social-hide-r:1"]').trigger('click')
    await hide()
    await flushPromises()
    expect(mocks.http.post).not.toHaveBeenCalled()
    await hide()
    await flushPromises()
    expect(mocks.http.post).toHaveBeenCalledWith(base + 'moderate', { id: row.id, action: 'hide', version: 3 })
    expect(mocks.showError).toHaveBeenCalled()
    expect(mocks.http.get).toHaveBeenCalledTimes(2)
    await wrapper.get('#tab-comments').trigger('click')
    await flushPromises()
    expect(mocks.http.get).toHaveBeenLastCalledWith(base + 'moderation', expect.objectContaining({ tab: 'comments' }))
  })
})
