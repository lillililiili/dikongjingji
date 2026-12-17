import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { computed, markRaw, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveDeskNoticeTarget } from '@/features/support-desk/desk-unread-notice'
import OpsNoticeBell from './OpsNoticeBell.vue'

const http = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/core/http', () => ({ http }))

enableAutoUnmount(afterEach)
beforeEach(() => {
  http.get.mockReset().mockResolvedValue({
    knowledgeReviews: 1, videoReviews: 0, qualificationReviews: 0, merchantProfileReviews: 0,
    providerProfileReviews: 0, pendingFeedback: 0, refundFailedOrders: 0,
  })
})

async function render(role: string) {
  const roles = [role]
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

  it('首次读取失败不误报暂无待办', async () => {
    http.get.mockRejectedValueOnce(new Error('offline'))
    const { trigger } = await render('PLATFORM_OPERATOR')
    expect(trigger.attributes('aria-label')).toContain('暂时无法获取待办')
  })

  it('机构账号仍一键进入客户咨询，不请求平台待办', async () => {
    const { router, trigger } = await render('PROVIDER_OPERATOR')
    await trigger.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/workbench/conversations')
    expect(http.get).not.toHaveBeenCalled()
  })
})
