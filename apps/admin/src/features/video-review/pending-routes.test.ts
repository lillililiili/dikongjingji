import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { feedbackModule } from '@/features/feedback/feedback-module'
import { merchantProfileReviewModule } from '@/features/merchant-profile-review/merchant-profile-review-module'
import { pendingNoticeRevision } from '@/features/ops-notices/refresh'
import { organizationModule } from '@/features/organization/organization-module'
import { providerProfileReviewModule } from '@/features/provider-profile-review/provider-profile-review-module'
import { videoReviewModule } from './video-review-module'

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/core/http', () => ({ http }))
vi.mock('@/core/ui/use-city-names', () => ({ useCityNames: () => ({ cityName: () => '济南市' }) }))
vi.mock('@/core/ui/feedback', () => ({
  confirmAction: async () => true, notifyRecorded: vi.fn(), showError: vi.fn(),
}))

enableAutoUnmount(afterEach)
const emptyPage = { items: [], pendingCount: 0, total: 0, page: 1, size: 20, hasMore: false }
beforeEach(() => {
  http.get.mockReset().mockResolvedValue(emptyPage)
  http.post.mockReset()
})

async function visit(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [videoReviewModule, organizationModule, merchantProfileReviewModule, providerProfileReviewModule,
      feedbackModule].flatMap((feature) => feature.routes),
  })
  await router.push(path)
  const wrapper = mount(RouterView, {
    global: { plugins: [router, ElementPlus], stubs: { OrganizationCreateDialog: true } },
  })
  await flushPromises()
  return { router, wrapper }
}

describe('顶栏待办入口', () => {
  it.each([
    { path: '/organizations?qualificationStatus=SUBMITTED', endpoint: 'organizations', filters: { qualificationStatus: 'SUBMITTED' } },
    { path: '/merchant-profiles?status=SUBMITTED', endpoint: 'mall/merchant-profiles', filters: { status: 'SUBMITTED' } },
    { path: '/provider-profiles?status=PENDING', endpoint: 'provider-profiles', filters: { status: 'PENDING' } },
    { path: '/feedback?handleStatus=PENDING', endpoint: 'feedback', filters: { handleStatus: 'PENDING' } },
  ])('首次进入 $path 只查询待办队列', async ({ path, endpoint, filters }) => {
    await visit(path)
    expect(http.get).toHaveBeenCalledTimes(1)
    expect(http.get).toHaveBeenCalledWith('/api/v1/ops/' + endpoint, expect.objectContaining({ ...filters, page: 1 }))
  })

  it('同页可切换知识、视频待审，重置后查询全部状态，离开页面不再重复请求', async () => {
    const { router, wrapper } = await visit('/video-reviews?kind=KNOWLEDGE&status=PENDING')
    const video = '/api/v1/ops/content/video-submissions'
    const pending = { status: 'PENDING', page: 1, size: 20 }
    expect(http.get).toHaveBeenCalledWith('/api/v1/ops/content/knowledge-submissions', pending)
    await router.push('/video-reviews?kind=VIDEO&status=PENDING')
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith(video, pending)
    await wrapper.findAll('button').find((button) => button.text() === '重置')!.trigger('click')
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith(video, { ...pending, status: undefined })
    await router.push('/organizations')
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith('/api/v1/ops/organizations', expect.objectContaining({ qualificationStatus: '' }))
    expect(http.get).toHaveBeenCalledTimes(4)
  })

  it('只允许复核人工待审视频，自动发布后仍可下线', async () => {
    http.get.mockResolvedValueOnce({
      ...emptyPage, pendingCount: 4, total: 6,
      items: [
        { submissionId: 'checking', status: 'PENDING', reviewMode: 'AUTO' },
        { submissionId: 'published', status: 'APPROVED', reviewMode: 'AUTO' },
        { submissionId: 'manual', status: 'PENDING', reviewMode: 'MANUAL', reviewReason: 'RISK' },
        { submissionId: 'timeout', status: 'PENDING', reviewMode: 'MANUAL', reviewReason: 'TIMEOUT' },
        { submissionId: 'failed', status: 'PENDING', reviewMode: 'MANUAL', reviewReason: 'UNAVAILABLE' },
        { submissionId: 'legacy', status: 'PENDING' },
      ].map(item => ({ ...item, title: '入门', durationSeconds: 15, submitterName: '投稿人',
        cityCode: '370100', submittedAt: '2026-12-17T01:00:00Z' })),
    })
    const { wrapper } = await visit('/video-reviews')
    expect(wrapper.get('[data-testid="video-review-pending"]').text()).toBe('视频待人工复核 4 条')
    expect(wrapper.text()).toContain('复核原因：内容可能存在风险')
    expect(wrapper.text()).toContain('复核原因：自动审核不可用')
    expect(wrapper.text()).toContain('复核原因：自动审核超时')
    expect(wrapper.text()).toContain('自动审核中')
    expect(wrapper.text()).toContain('已自动发布')
    for (const action of ['approve', 'reject']) {
      for (const id of ['checking', 'published', 'manual', 'legacy']) {
        expect(wrapper.find(`[data-testid="video-review-${action}-${id}"]`).exists()).toBe(['manual', 'legacy'].includes(id))
      }
    }
    await wrapper.get('[data-testid="video-review-remove-published"]').trigger('click')
    await flushPromises()
    expect(http.post).toHaveBeenCalledWith('/api/v1/ops/content/video-submissions/published/remove')
  })

  it('通过知识投稿后刷新一次顶栏和当前待审列表', async () => {
    const previous = pendingNoticeRevision.value
    http.get.mockResolvedValueOnce({
      ...emptyPage, pendingCount: 1, total: 1,
      items: [{ submissionId: 'k1', status: 'PENDING', body: '正文', imageUrls: [], title: '入门',
        authorName: '投稿人', cityCode: '370100', submittedAt: '2026-12-17T01:00:00Z' }],
    })
    const { wrapper } = await visit('/video-reviews?kind=KNOWLEDGE&status=PENDING')
    await wrapper.get('[data-testid="knowledge-review-approve-k1"]').trigger('click')
    await flushPromises()
    expect(http.post).toHaveBeenCalledWith('/api/v1/ops/content/knowledge-submissions/k1/approve')
    expect(pendingNoticeRevision.value).toBe(previous + 1)
    expect(http.get).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="video-review-pending"]').text()).toContain('知识待审核 0 条')
  })
})
