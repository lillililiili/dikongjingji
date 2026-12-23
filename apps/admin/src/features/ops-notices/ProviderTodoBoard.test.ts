import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { computed, defineComponent, h, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSessionStore } from '@/core/auth/session'
import RentalOrderListPage from '@/features/rental-workbench/RentalOrderListPage.vue'
import { resolveDeskNoticeTarget } from '@/features/support-desk/desk-unread-notice'

import { providePendingNotices } from './pending-notices'
import ProviderTodoBoard from './ProviderTodoBoard.vue'

const http = vi.hoisted(() => ({ get: vi.fn() }))
const mockDesk = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('@/core/http', () => ({ http }))
vi.mock('@/features/support-desk/desk-unread-notice', async (original) => {
  const actual = await original<typeof import('@/features/support-desk/desk-unread-notice')>()
  return {
    ...actual,
    useDeskNotice: () => mockDesk.current,
  }
})

enableAutoUnmount(afterEach)

beforeEach(() => {
  http.get.mockReset()
  mockDesk.current = null
})

describe('机构首页待办看板与列表筛选联动', () => {
  it('首页看板将有待办的卡片置顶高亮，点击直达对应筛选列表', async () => {
    http.get.mockImplementation((url: string) => {
      if (url === '/api/v1/provider/workbench/pending') {
        return Promise.resolve({
          mallOrdersToShip: 0,
          mallOrdersToPickup: 0,
          aftersalesPendingReview: 0,
          aftersalesReturnShipped: 0,
          mallInquiriesToQuote: 0,
          rentalOrdersToHandover: 2,
          rentalPickupRequests: 0,
          rentalUpcoming: 0,
          rentalCollectToday: 0,
          rentalStoreToday: 0,
          rentalOverdue: 0,
          rentalInquiriesToQuote: 0,
          inspectionAwaitingPlan: 0,
          inspectionInProgressTodo: 0,
          serviceOrdersAwaitingPlan: 1,
          serviceOrdersAwaitingStart: 0,
          serviceOrdersRework: 0,
          demandsToQuote: 0,
        })
      }
      return Promise.resolve({ page: 1, size: 20, total: 0, hasMore: false, items: [] })
    })

    const roles = ['PROVIDER_OPERATOR', 'MERCHANT', 'SERVICE_PROVIDER']
    const unreadCount = ref(1)
    mockDesk.current = {
      target: resolveDeskNoticeTarget(roles),
      unreadCount,
      badgeText: computed(() => '1'),
      setUnread: vi.fn(),
      refresh: vi.fn(),
    }

    const pinia = createPinia()
    setActivePinia(pinia)
    const session = useSessionStore(pinia)
    session.account = {
      displayName: '测试商家',
      organizationName: '泉城机器人租赁',
      organizationType: 'PROVIDER',
      roles,
    }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/workbench/rental-orders', component: RentalOrderListPage },
      ],
    })
    await router.push('/')

    const Host = defineComponent({
      setup() {
        providePendingNotices(() => roles)
        return () => h(ProviderTodoBoard)
      },
    })

    const wrapper = mount(Host, { global: { plugins: [pinia, router, ElementPlus] } })
    await flushPromises()

    expect(wrapper.get('[data-testid="provider-todo-total"]').text()).toContain('待处理 4 项')
    const cards = wrapper.findAll('.todo-card')
    // 有待办的 3 张卡片（客服未读 1、租赁待交接 2、服务订单待出方案 1）排在最前面。
    expect(cards.slice(0, 3).map(card => card.attributes('data-testid'))).toEqual([
      'provider-todo-conversations',
      'provider-todo-rentalOrdersToHandover',
      'provider-todo-serviceOrdersAwaitingPlan',
    ])

    await wrapper.get('[data-testid="provider-todo-rentalOrdersToHandover"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/workbench/rental-orders?status=AWAITING_HANDOVER')

    // 挂载租赁订单列表页时，自动按 URL 上的 status=AWAITING_HANDOVER 发起查询；后续切换 URL 参数也联动重查。
    mount(RentalOrderListPage, { global: { plugins: [router, ElementPlus] } })
    await flushPromises()
    expect(http.get).toHaveBeenCalledWith('/api/v1/provider/rental-orders', {
      status: 'AWAITING_HANDOVER',
      page: 1,
      size: 20,
    })

    await wrapper.get('[data-testid="provider-todo-rentalCollectToday"]').trigger('click')
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith('/api/v1/provider/rental-orders', {
      returnTask: 'COLLECT', page: 1, size: 20,
    })

    await router.push('/workbench/rental-orders?status=IN_USE')
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith('/api/v1/provider/rental-orders', {
      status: 'IN_USE',
      page: 1,
      size: 20,
    })
  })
})
