import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ApiClient } from '@/core/http/api-client'
import { ApiRequestError } from '@/core/http/api-error'

import { type PendingCounts, usePendingNotices } from './pending-notices'
import { refreshPendingNotices } from './refresh'

const sample: PendingCounts = {
  knowledgeReviews: 1, videoReviews: 2, qualificationReviews: 3, merchantProfileReviews: 4,
  providerProfileReviews: 5, pendingFeedback: 6, refundFailedOrders: 7,
}
const operator = 'PLATFORM_OPERATOR'
const support = 'PLATFORM_SUPPORT'
const get = vi.fn()
let hidden = false

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  hidden = false
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  get.mockReset().mockResolvedValue(sample)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function start(...roles: string[]) {
  let state!: ReturnType<typeof usePendingNotices>
  const wrapper = mount(defineComponent({
    setup() {
      state = usePendingNotices(() => roles, { get } as unknown as ApiClient)
      return () => h('div')
    },
  }))
  return { wrapper, state }
}

describe('顶栏业务待办', () => {
  it.each([
    { roles: [operator], total: 22, length: 6 },
    { roles: [support], total: 13, length: 2 },
    { roles: [support, operator], total: 28, length: 7 },
    { roles: ['PROVIDER_OPERATOR'], total: 0, length: 0 },
  ])('按登录角色 $roles 过滤入口和数量，多角色不重复统计', async ({ roles, total, length }) => {
    const { state } = start(...roles)
    await flushPromises()
    expect(get).toHaveBeenCalledTimes(total ? 1 : 0)
    expect(state.total.value).toBe(total)
    expect(state.rows.value).toHaveLength(length)
    expect(state.rows.value.some(row => row.key === 'pendingFeedback')).toBe(roles.includes(support))
    expect(state.rows.value.some(row => row.key === 'knowledgeReviews')).toBe(roles.includes(operator))
  })

  it('仅轮询待办，隐藏时停止，恢复和处理后重新统计，卸载后清理', async () => {
    const { state, wrapper } = start(operator)
    await flushPromises()
    expect(get).toHaveBeenCalledWith('/api/v1/ops/dashboard/pending', {}, expect.any(AbortSignal))
    await vi.advanceTimersByTimeAsync(15_000)
    expect(get).toHaveBeenCalledTimes(2)
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(45_000)
    expect(get).toHaveBeenCalledTimes(2)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(get).toHaveBeenCalledTimes(3)
    get.mockResolvedValue({ ...sample, knowledgeReviews: 0 })
    refreshPendingNotices()
    await flushPromises()
    expect(state.total.value).toBe(21)
    expect(state.rows.value.some(row => row.key === 'knowledgeReviews')).toBe(false)
    wrapper.unmount()
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(15_000)
    expect(get).toHaveBeenCalledTimes(4)
  })

  it('旧请求晚到也不会把处理过的任务加回去', async () => {
    let finish!: (data: PendingCounts) => void
    get.mockReturnValueOnce(new Promise<PendingCounts>(resolve => { finish = resolve }))
    const { state } = start(operator)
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
    const { state } = start(operator)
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
