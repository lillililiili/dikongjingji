import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ApiClient } from '@/core/http/api-client'
import { ApiRequestError } from '@/core/http/api-error'
import OperationStart from '@/features/dashboard/OperationStart.vue'

import {
  type OpsPendingCounts,
  type PendingNoticeIncrease,
  type ProviderPendingCounts,
  providePendingNotices,
  usePendingNotices,
} from './pending-notices'
import { refreshPendingNotices } from './refresh'

const sample: OpsPendingCounts = {
  knowledgeReviews: 1, videoReviews: 2, qualificationReviews: 3, merchantProfileReviews: 4,
  providerProfileReviews: 5, pendingFeedback: 6, refundFailedOrders: 7,
}

const providerSample: ProviderPendingCounts = {
  mallOrdersToShip: 2,
  mallOrdersToPickup: 1,
  aftersalesPendingReview: 1,
  aftersalesReturnShipped: 0,
  mallInquiriesToQuote: 0,
  rentalOrdersToHandover: 3,
  rentalPickupRequests: 0,
  rentalUpcoming: 0,
  rentalCollectToday: 1,
  rentalStoreToday: 0,
  rentalOverdue: 0,
  rentalInquiriesToQuote: 0,
  inspectionAwaitingPlan: 0,
  inspectionInProgressTodo: 2,
  serviceOrdersAwaitingPlan: 1,
  serviceOrdersAwaitingStart: 0,
  serviceOrdersRework: 0,
  demandsToQuote: 4,
}

const operator = 'PLATFORM_OPERATOR'
const support = 'PLATFORM_SUPPORT'
const provider = 'PROVIDER_OPERATOR'
const get = vi.fn()
const circleEndpoint = '/api/v1/ops/content/circle/pending'
const mainFetches = () => get.mock.calls.filter(([path]) => path === '/api/v1/ops/dashboard/pending').length
let hidden = false

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  hidden = false
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  get.mockReset().mockImplementation((url: string) =>
    Promise.resolve(url === circleEndpoint ? { circleReviews: 0, circleReports: 0 } :
      url === '/api/v1/provider/workbench/pending' ? providerSample : sample),
  )
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function start(roles: string[], onIncreased?: (items: PendingNoticeIncrease[]) => void) {
  let state!: ReturnType<typeof usePendingNotices>
  const wrapper = mount(defineComponent({
    setup() {
      state = usePendingNotices(() => roles, { client: { get } as unknown as ApiClient, onIncreased })
      return () => h('div')
    },
  }))
  return { wrapper, state }
}

describe('顶栏业务待办', () => {
  it('运营首页与铃铛读取同一份飞行圈计数，零值也正常显示', async () => {
    get.mockImplementation((path: string) => Promise.resolve(path === circleEndpoint
      ? { circleReviews: 0, circleReports: 3 } : sample))
    const wrapper = mount(defineComponent({
      setup() {
        providePendingNotices(() => [operator], { client: { get } as unknown as ApiClient })
        return () => h(OperationStart)
      },
    }), {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' }, ElIcon: true, ElButton: true } },
    })
    await flushPromises()
    const rows = wrapper.findAll('.jobs a').map(row => row.text())
    expect(rows).toContain('0飞行圈帖子待审')
    expect(rows).toContain('3飞行圈举报待处理')
  })
  it.each([
    { roles: [operator], endpoint: '/api/v1/ops/dashboard/pending', total: 22, length: 6 },
    { roles: [support], endpoint: '/api/v1/ops/dashboard/pending', total: 13, length: 2 },
    { roles: [support, operator], endpoint: '/api/v1/ops/dashboard/pending', total: 28, length: 7 },
    { roles: [provider, 'MERCHANT', 'SERVICE_PROVIDER'], endpoint: '/api/v1/provider/workbench/pending', total: 15, length: 8 },
    { roles: ['CUSTOMER'], endpoint: null, total: 0, length: 0 },
  ])('按登录角色 $roles 走对应待办接口并过滤入口和数量', async ({ roles, endpoint, total, length }) => {
    const { state } = start(roles)
    await flushPromises()
    if (endpoint) {
      expect(get).toHaveBeenCalledWith(endpoint, {}, expect.any(AbortSignal))
    } else {
      expect(get).not.toHaveBeenCalled()
    }
    expect(state.total.value).toBe(total)
    expect(state.rows.value).toHaveLength(length)
    expect(state.rows.value.some(row => row.key === 'pendingFeedback')).toBe(roles.includes(support))
    expect(state.rows.value.some(row => row.key === 'knowledgeReviews')).toBe(roles.includes(operator))
    expect(state.rows.value.some(row => row.key === 'rentalOrdersToHandover')).toBe(roles.includes(provider))
    expect(get.mock.calls.some(([path]) => path === circleEndpoint)).toBe(roles.includes(operator))
  })

  it('仅聚合两条飞行圈待办，单独失败不影响其他运营数量', async () => {
    const more = vi.fn()
    get.mockImplementation((path: string) => Promise.resolve(path === circleEndpoint
      ? { circleReviews: 2, circleReports: 3 } : sample))
    const { state } = start([operator], more)
    await flushPromises()
    expect(state.total.value).toBe(27)
    expect(state.menuCounts.value['/content/circle']).toBe(5)
    expect(state.rows.value.filter(r => r.menuPath === '/content/circle').map(r => r.to)).toEqual([
      '/content/circle?status=PENDING', '/content/circle?tab=reports&status=OPEN',
    ])
    expect(more).not.toHaveBeenCalled()
    get.mockImplementation((path: string) => Promise.resolve(path === circleEndpoint
      ? { circleReviews: 3, circleReports: 1 } : sample))
    await state.refresh()
    expect(more).toHaveBeenCalledWith([expect.objectContaining({ key: 'circleReviews', delta: 1 })])
    get.mockImplementation((path: string) => path === circleEndpoint ? Promise.reject(new Error('unavailable')) : Promise.resolve(sample))
    await state.refresh()
    expect(state.total.value).toBe(22)
    expect(state.circleUnavailable.value).toBe(true)
    expect(state.failed.value).toBe(false)
  })

  it('机构待办按菜单路径聚合侧栏角标，并在轮询新增待办时触发轻提示回调（首屏不打扰）', async () => {
    const onIncreased = vi.fn()
    const { state } = start([provider, 'MERCHANT', 'SERVICE_PROVIDER'], onIncreased)
    await flushPromises()

    expect(onIncreased).not.toHaveBeenCalled()
    expect(state.menuCounts.value['/workbench/mall-orders']).toBe(3)
    expect(state.menuCounts.value['/workbench/rental-orders']).toBe(4)
    expect(state.menuCounts.value['/workbench/inspection']).toBe(2)

    get.mockResolvedValueOnce({
      ...providerSample,
      rentalOrdersToHandover: 5,
      mallOrdersToShip: 1,
    })
    await vi.advanceTimersByTimeAsync(15_000)
    await flushPromises()

    expect(onIncreased).toHaveBeenCalledTimes(1)
    expect(onIncreased.mock.calls[0]![0]).toEqual([
      expect.objectContaining({
        key: 'rentalOrdersToHandover',
        label: '租赁待交接',
        delta: 2,
        count: 5,
        to: '/workbench/rental-orders?status=AWAITING_HANDOVER',
      }),
    ])
  })

  it('仅轮询待办，隐藏时停止，恢复和处理后重新统计，卸载后清理', async () => {
    const { state, wrapper } = start([operator])
    await flushPromises()
    expect(get).toHaveBeenCalledWith('/api/v1/ops/dashboard/pending', {}, expect.any(AbortSignal))
    await vi.advanceTimersByTimeAsync(15_000)
    expect(mainFetches()).toBe(2)
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(45_000)
    expect(mainFetches()).toBe(2)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(mainFetches()).toBe(3)
    get.mockResolvedValue({ ...sample, knowledgeReviews: 0 })
    refreshPendingNotices()
    await flushPromises()
    expect(state.total.value).toBe(21)
    expect(state.rows.value.some(row => row.key === 'knowledgeReviews')).toBe(false)
    wrapper.unmount()
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(15_000)
    expect(mainFetches()).toBe(4)
  })

  it('旧请求晚到也不会把处理过的任务加回去', async () => {
    let finish!: (data: OpsPendingCounts) => void
    get.mockReturnValueOnce(new Promise<OpsPendingCounts>(resolve => { finish = resolve }))
    const { state } = start([operator])
    const signal = get.mock.calls[0]![2] as AbortSignal
    get.mockResolvedValue({ ...sample, videoReviews: 0 })
    refreshPendingNotices()
    await flushPromises()
    expect(signal.aborted).toBe(true)
    finish(sample)
    await flushPromises()
    expect(state.total.value).toBe(20)
  })

  it('故障保留最近有效统计，权限失效清除，重试成功后恢复', async () => {
    const { state } = start([operator])
    await flushPromises()
    get.mockResolvedValueOnce({ ...sample, videoReviews: -1 })
    await state.refresh()
    expect(state.failed.value).toBe(true)
    expect(state.total.value).toBe(22)
    get.mockRejectedValueOnce(new ApiRequestError(403, 'FORBIDDEN', '无权限', null))
    await state.refresh()
    expect(state.counts.value).toBeUndefined()
    expect(state.total.value).toBe(0)
    await state.refresh()
    expect(state.failed.value).toBe(false)
    expect(state.total.value).toBe(22)
  })
})
