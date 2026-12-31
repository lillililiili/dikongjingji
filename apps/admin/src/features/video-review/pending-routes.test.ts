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
    global: { plugins: [router, ElementPlus], stubs: { OrganizationCreateDialog: true, SubmissionMedia: true } },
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

  it('独立资讯投稿入口默认只查图文且重置后仍停留在图文', async () => {
    const { wrapper } = await visit('/news-reviews?status=PENDING')
    const path = '/api/v1/ops/content/knowledge-submissions'
    expect(http.get).toHaveBeenCalledWith(path, { status: 'PENDING', page: 1, size: 20 })
    expect(wrapper.find('[data-testid="review-video"]').exists()).toBe(false)
    await wrapper.findAll('button').find(button => button.text() === '重置')!.trigger('click')
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith(path, { status: undefined, page: 1, size: 20 })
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
      items: [{ submissionId: 'k1', status: 'PENDING', body: '正文', coverUrl: '/preview/flight.jpg', imageUrls: [], title: '入门',
        authorName: '投稿人', cityCode: '370100', submittedAt: '2026-12-17T01:00:00Z' }],
    })
    const { wrapper } = await visit('/video-reviews?kind=KNOWLEDGE&status=PENDING')
    await wrapper.get('[data-testid="knowledge-review-approve-k1"]').trigger('click')
    await flushPromises()
    expect(http.post).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="knowledge-review-preview"] submission-media-stub').attributes('url')).toBe('/preview/flight.jpg')
    const confirm = wrapper.get('[data-testid="knowledge-review-confirm"]')
    expect(confirm.attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="knowledge-rights-checked"] input').setValue(true)
    await confirm.trigger('click')
    await flushPromises()
    expect(http.post).toHaveBeenCalledWith('/api/v1/ops/content/knowledge-submissions/k1/approve', { checked: true })
    expect(pendingNoticeRevision.value).toBe(previous + 1)
    expect(http.get).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="video-review-pending"]').text()).toContain('资讯待审核 0 条')
  })
})

describe('资讯投稿与举报作品定位', () => {
  const articleId = 'b0000000-0000-4000-8000-000000000001'
  const path = '/api/v1/ops/content/knowledge-submissions'
  const item = { submissionId: 'k1', articleId, status: 'APPROVED', body: '图文内容', coverUrl: '/preview/flight.jpg', imageUrls: [], title: '飞行日志',
    source: 'ORIGINAL', category: 'TECHNOLOGY', authorName: '投稿人', cityCode: 'ALL', submittedAt: '2026-12-17T01:00:00Z' }

  it('按关键字查询并重置，确认下架需要准确原因，已下架稿件展示下架原因', async () => {
    http.get.mockResolvedValue({ ...emptyPage, total: 1, items: [item] })
    const { wrapper } = await visit('/news-reviews')
    const input = wrapper.get('input[placeholder="标题、作者或城市"]')
    await input.setValue(' 东营 ')
    await wrapper.get('form').trigger('submit')
    expect(http.get).toHaveBeenLastCalledWith(path, expect.objectContaining({ keyword: '东营', page: 1 }))
    await wrapper.findAll('button').find(button => button.text() === '重置')!.trigger('click')
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith(path, { status: undefined, page: 1, size: 20 })
    expect(wrapper.text()).toContain('技术 · 用户原创')
    await wrapper.get('[data-testid="knowledge-review-remove-k1"]').trigger('click')
    await flushPromises()
    const confirm = wrapper.get('[data-testid="knowledge-review-remove-confirm"]')
    const reason = wrapper.get('textarea')
    for (const invalid of ['  ', '文'.repeat(201)]) {
      await reason.setValue(invalid)
      expect(confirm.attributes('disabled')).toBeDefined()
    }
    expect(http.post).not.toHaveBeenCalled()
    await reason.setValue('文'.repeat(200))
    expect(confirm.attributes('disabled')).toBeUndefined()
    await reason.setValue('  图片缺少授权  ')
    http.get.mockResolvedValueOnce({ ...emptyPage, total: 1, items: [{ ...item, status: 'REMOVED', rejectReason: '图片缺少授权' }] })
    await confirm.trigger('click')
    await flushPromises()
    expect(http.post).toHaveBeenCalledWith(path + '/k1/remove', { reason: '图片缺少授权' })
    expect(wrapper.text()).toContain('下架原因：图片缺少授权')
    expect(wrapper.find('[data-testid="knowledge-review-remove-k1"]').exists()).toBe(false)
  })

  it('精确定位用户投稿，不受旧状态限制，空结果、重名、分页、无效链接都不可误操作', async () => {
    http.get.mockResolvedValueOnce({ ...emptyPage, total: 1, items: [item] })
    const { router, wrapper } = await visit('/news-reviews?status=PENDING&articleId=' + articleId)
    expect(http.get).toHaveBeenCalledWith(path, { status: undefined, page: 1, size: 20, articleId })
    const canRemove = () => wrapper.find('[data-testid="knowledge-review-remove-k1"]').exists()
    expect(canRemove()).toBe(true)
    expect(wrapper.find('[placeholder="标题、作者或城市"]').exists()).toBe(false)
    for (const [index, result] of [
      emptyPage, { ...emptyPage, total: 1, items: [item] },
      { ...emptyPage, total: 40, hasMore: true, items: [{ ...item, articleId: articleId.slice(0, -1) + '4' }] },
    ].entries()) {
      http.get.mockResolvedValueOnce(result)
      await router.push('/news-reviews?articleId=' + articleId.slice(0, -1) + (index + 2))
      await flushPromises()
      expect(canRemove()).toBe(false)
    }
    for (const invalid of ['bad', '', articleId + '&articleId=' + articleId]) {
      await router.push('/news-reviews?articleId=' + invalid)
      await flushPromises()
      expect(canRemove()).toBe(false)
    }
    expect(http.get).toHaveBeenCalledTimes(4)
    http.get.mockResolvedValueOnce({ ...emptyPage, total: 1, items: [{
      submissionId: 'v1', title: item.title, videoId: articleId, status: 'APPROVED', cityCode: 'ALL', submittedAt: item.submittedAt,
    }] })
    await router.push('/video-reviews?kind=VIDEO&articleId=' + articleId)
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith('/api/v1/ops/content/video-submissions', { status: undefined, page: 1, size: 20, articleId })
    expect(wrapper.find('[data-testid="video-review-remove-v1"]').exists()).toBe(true)
  })
})
