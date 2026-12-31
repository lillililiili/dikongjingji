import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { jsonBody, recordingClient } from '@/core/http/recording-client'
import { createCircleApi } from './circle-api'
import FlightCircle from './FlightCircle.vue'

const mocks = vi.hoisted(() => ({
  http: { get: vi.fn(), post: vi.fn() }, confirm: vi.fn(), showError: vi.fn(),
}))
vi.mock('@/core/http', () => ({ http: mocks.http }))
vi.mock('@/core/ui/feedback', () => ({ confirmAction: mocks.confirm, showError: mocks.showError, notifyRecorded: vi.fn() }))

const base = '/api/v1/ops/content/circle'
const post = {
  id: 'post1', title: '测绘任务', cityName: '全国', categoryName: '技术交流', comments: 0, author: '测绘员',
  status: 'PUBLISHED', recommended: false, pinned: false, version: 4, createdAt: '2026-12-28T10:00:00Z',
}
const response = { items: [post], categories: [], total: 1, page: 1, size: 15, pending: 0, reported: 1 }

enableAutoUnmount(afterEach)
describe('飞行圈管理', () => {
  it('filters and paginates server-side, writing the version viewed by the moderator', async () => {
    const { http, requests } = recordingClient(response)
    const api = createCircleApi(http)
    await api.list({ tab: 'posts', keyword: '  测绘  ', category: 'TECH', status: 'PENDING' }, 2, 15)
    const url = new URL(requests[0]!.url, 'https://local.test')
    expect(url.pathname).toBe(base)
    expect(Object.fromEntries(url.searchParams)).toEqual({
      page: '2', size: '15', keyword: '测绘', category: 'TECH', status: 'PENDING', tab: 'posts',
    })
    await api.moderate({ action: 'RESOLVE', id: 'r1', reason: '已处理', version: 3 })
    expect(jsonBody(requests[1])).toEqual({ action: 'RESOLVE', id: 'r1', reason: '已处理', version: 3 })
  })

  it('keeps bearer downloads on the operator media endpoint, refusing wrong file types', async () => {
    const { http, requests } = recordingClient()
    const api = createCircleApi(http)
    const id = 'a3000000-2001-48b0-aff0-be1f40123782'
    for (const path of ['https://other.example/', '/api/v1/circle/media/../me', '/api/v1/circle/media/' + id + '?key=bad']) {
      await expect(api.media(path, false)).rejects.toThrow()
    }
    expect(requests).toHaveLength(0)
    await expect(api.media('/api/v1/circle/media/' + id, false)).rejects.toThrow('格式')
    expect(requests[0]!.url).toBe('/api/v1/ops/circle/media/' + id)
  })

  it('requires confirmation, refreshes the queue and changes tabs without reusing older filters', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { name: 'circle-admin', path: '/content/circle', component: FlightCircle },
    ] })
    mocks.http.get.mockResolvedValue(response)
    mocks.http.post.mockResolvedValue({ ok: true })
    mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await router.push('/content/circle?status=PUBLISHED')
    const wrapper = mount(FlightCircle, { global: { plugins: [router, ElementPlus] } })
    await flushPromises()
    expect(mocks.http.get).toHaveBeenCalledWith(base, expect.objectContaining({ status: 'PUBLISHED', tab: 'posts' }))
    expect(wrapper.text()).toContain('测绘任务')
    const pin = () => wrapper.findAll('button').find(b => b.text() === '置顶')!.trigger('click')
    await pin()
    await flushPromises()
    expect(mocks.http.post).not.toHaveBeenCalled()
    await pin()
    await flushPromises()
    expect(mocks.http.post).toHaveBeenCalledWith(base, expect.objectContaining({ id: 'post1', action: 'PIN', version: 4, value: true }))
    expect(mocks.http.get).toHaveBeenCalledTimes(2)
    mocks.http.get.mockResolvedValue({ ...response, items: [], total: 0 })
    await wrapper.get('#tab-reports').trigger('click')
    await flushPromises()
    expect(mocks.http.get).toHaveBeenLastCalledWith(base, expect.objectContaining({ tab: 'reports', status: undefined }))
    expect(wrapper.text()).not.toContain('测绘任务')
  })
})
