import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { computed, markRaw, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveDeskNoticeTarget } from '@/features/support-desk/desk-unread-notice'
import OpsNoticeBell from './OpsNoticeBell.vue'

const http = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/core/http', () => ({ http }))

const opsPayload = {
  knowledgeReviews: 1, videoReviews: 0, qualificationReviews: 0, merchantProfileReviews: 0,
  providerProfileReviews: 0, pendingFeedback: 0, refundFailedOrders: 0,
}

const providerPayload = {
  mallOrdersToShip: 2,
  mallOrdersToPickup: 0,
  aftersalesPendingReview: 0,
  aftersalesReturnShipped: 0,
  mallInquiriesToQuote: 0,
  rentalOrdersToHandover: 1,
  rentalPickupRequests: 0,
  rentalUpcoming: 0,
  rentalCollectToday: 0,
  rentalStoreToday: 0,
  rentalOverdue: 0,
  rentalInquiriesToQuote: 0,
  inspectionAwaitingPlan: 0,
  inspectionInProgressTodo: 0,
  serviceOrdersAwaitingPlan: 0,
  serviceOrdersAwaitingStart: 0,
  serviceOrdersRework: 0,
  demandsToQuote: 0,
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  http.get.mockReset().mockImplementation((url: string) =>
    Promise.resolve(url === '/api/v1/ops/content/circle/pending' ? { circleReviews: 0, circleReports: 0 } :
      url === '/api/v1/provider/workbench/pending' ? providerPayload : opsPayload),
  )
})

async function render(role: string) {
  const roles = role === 'PROVIDER_OPERATOR' ? [role, 'MERCHANT', 'SERVICE_PROVIDER'] : [role]
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
  })
  await router.push('/')
  const unreadCount = ref(0)
  const desk = markRaw({
    target: resolveDeskNoticeTarget(roles), unreadCount, badgeText: computed(() => String(unreadCount.value)),
    setUnread: vi.fn(), refresh: vi.fn(),
  })
  const wrapper = mount(OpsNoticeBell, {
    props: { roles, desk }, attachTo: document.body,
    global: { plugins: [router, ElementPlus] },
  })
  await flushPromises()
  return { router, wrapper, unreadCount, trigger: wrapper.get('[data-testid="header-message-bell"]') }
}

describe('消息与待办铃铛', () => {
  it('业务待办和实时未读相加，超过 99 仅收起角标数字', async () => {
    const { wrapper, unreadCount, trigger } = await render('PLATFORM_OPERATOR')
    const badge = () => wrapper.get('[data-testid="header-message-badge"]').text()
    expect(badge()).toBe('1')
    unreadCount.value = 99
    await flushPromises()
    expect(badge()).toBe('99+')
    expect(trigger.attributes('aria-label')).toContain('客服未读 99 条，待办 1 项')
    unreadCount.value = 2
    await flushPromises()
    expect(badge()).toBe('3')
  })

  it('平台客服无待处理反馈或退款异常时不显示运营审核角标', async () => {
    const { wrapper } = await render('PLATFORM_SUPPORT')
    expect(wrapper.find('[data-testid="header-message-badge"]').exists()).toBe(false)
  })

  it.each([
    ['circleReviews', '/content/circle?status=PENDING'],
    ['circleReports', '/content/circle?tab=reports&status=OPEN'],
  ])('运营通过 %s 直达飞行圈相应队列', async (key, destination) => {
    http.get.mockImplementation((url: string) => Promise.resolve(url === '/api/v1/ops/content/circle/pending'
      ? { circleReviews: 1, circleReports: 1 } : opsPayload))
    const { router, trigger } = await render('PLATFORM_OPERATOR')
    await trigger.trigger('click')
    const selector = '[data-testid="ops-notice-' + key + '"]'
    await vi.waitFor(() => expect(document.body.querySelector(selector)).not.toBeNull())
    document.body.querySelector<HTMLButtonElement>(selector)!.click()
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe(destination)
  })

  it('首次读取失败不误报暂无待办', async () => {
    http.get.mockRejectedValueOnce(new Error('offline'))
    const { trigger } = await render('PLATFORM_OPERATOR')
    expect(trigger.attributes('aria-label')).toContain('暂时无法获取待办')
  })

  it('机构账号点击铃铛展开消息与待办面板，并可带状态筛选直达业务列表', async () => {
    const { router, wrapper, unreadCount, trigger } = await render('PROVIDER_OPERATOR')
    expect(http.get).toHaveBeenCalledWith('/api/v1/provider/workbench/pending', {}, expect.any(AbortSignal))
    expect(wrapper.get('[data-testid="header-message-badge"]').text()).toBe('3')

    unreadCount.value = 2
    await flushPromises()
    expect(wrapper.get('[data-testid="header-message-badge"]').text()).toBe('5')
    expect(trigger.attributes('aria-label')).toContain('客户咨询未读 2 条，待办 3 项')

    await trigger.trigger('click')
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-testid="ops-notice-rentalOrdersToHandover"]')).not.toBeNull()
    })
    const rentalBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="ops-notice-rentalOrdersToHandover"]')!
    expect(rentalBtn.textContent).toContain('租赁待交接')
    expect(rentalBtn.textContent).toContain('1')
    rentalBtn.click()
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/workbench/rental-orders?status=AWAITING_HANDOVER')
  })
})
