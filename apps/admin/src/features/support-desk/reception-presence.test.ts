import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { http } from '@/core/http'
import { ApiRequestError } from '@/core/http/api-error'
import { provideReception } from './reception-presence'

vi.mock('@/core/http', () => ({ http: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }))
function open(roles = ['PLATFORM_SUPPORT']) {
  return mount(defineComponent({
    setup() { return provideReception(() => roles) },
    template: '<span>{{ status?.accepting }}</span>',
  }))
}

describe('工作台接待租约', () => {
  afterEach(() => { vi.clearAllMocks(); vi.useRealTimers() })

  it('打开时只查询；选择接待后按服务器间隔续租，租约过期后须主动再次开启', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const resting = { accepting: false, operatorId: 'agent', heartbeatSeconds: 3 }
    vi.mocked(http.get).mockResolvedValue(resting)
    vi.mocked(http.put).mockResolvedValue({ ...resting, accepting: true })
    vi.mocked(http.post).mockResolvedValueOnce({ ...resting, accepting: true }).mockResolvedValue(resting)
    const shell = open()
    try {
      await flushPromises()
      expect(http.put).not.toHaveBeenCalled()
      expect(http.post).not.toHaveBeenCalled()
      await shell.vm.setAccepting(true)
      expect(shell.vm.status?.accepting).toBe(true)
      await vi.advanceTimersByTimeAsync(3000)
      expect(http.post).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(3000)
      expect(shell.vm.status?.accepting).toBe(false)
      await vi.advanceTimersByTimeAsync(3000)
      expect(http.post).toHaveBeenCalledTimes(2)
    } finally { shell.unmount() }
    await vi.advanceTimersByTimeAsync(60_000)
    expect(http.put).toHaveBeenCalledTimes(1)
    expect(http.post).toHaveBeenCalledTimes(2)
  })

  it('纯主管只管理接待，无自动在线或心跳', async () => {
    const shell = open(['PLATFORM_OPERATOR'])
    expect(shell.vm.supervisor).toBe(true)
    expect(shell.vm.eligible).toBe(false)
    await shell.vm.setAccepting(true)
    expect(http.get).not.toHaveBeenCalled()
    expect(http.put).not.toHaveBeenCalled()
    shell.unmount()
  })

  it('账号失去接待权限时清空接待状态并停止自动续租', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.mocked(http.get).mockResolvedValue({ accepting: true, operatorId: 'agent', heartbeatSeconds: 2 })
    vi.mocked(http.post).mockRejectedValue(new ApiRequestError(403, 'COMMON_FORBIDDEN', '', null))
    const shell = open()
    try {
      await flushPromises()
      await vi.advanceTimersByTimeAsync(20_000)
      expect(shell.vm.status).toBeNull()
      expect(shell.vm.error).toBeTruthy()
      expect(http.post).toHaveBeenCalledTimes(1)
      expect(http.get).toHaveBeenCalledTimes(1)
    } finally { shell.unmount() }
  })
})
