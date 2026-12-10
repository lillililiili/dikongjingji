import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { http } from '@/core/http'
import ReceptionActions from './ReceptionActions.vue'

vi.mock('@/core/http', () => ({ http: { get: vi.fn(), post: vi.fn() } }))
const assignment = { state: 'ACTIVE' as const, operatorId: 'a', operatorName: '甲',
  canReply: true, canEnd: true, canTransfer: true, waitingSince: null, version: 6 }
function open() {
  return mount(ReceptionActions, {
    props: { assignment, conversationId: 'chat', customer: '王女士' },
    global: { plugins: [ElementPlus], stubs: { teleport: true } },
  })
}
afterEach(() => vi.clearAllMocks())

describe('接待操作', () => {
  it('只列在线且能接手的其他人，选定后带已查看的版本提交', async () => {
    vi.mocked(http.get).mockResolvedValue({ items: [
      { operatorId: 'a', displayName: '甲', activeCount: 2 }, { operatorId: 'b', displayName: '乙', activeCount: 1 },
    ] })
    vi.mocked(http.post).mockResolvedValue(undefined)
    const wrapper = open()
    await wrapper.get('[data-testid=reception-transfer]').trigger('click')
    await flushPromises()
    const select = wrapper.get('[data-testid=transfer-target]')
    expect(select.text()).toContain('乙')
    expect(select.text()).not.toContain('甲')
    expect(wrapper.get('[data-testid=confirm-transfer]').attributes('disabled')).toBeDefined()
    await select.setValue('b')
    await wrapper.get('[data-testid=confirm-transfer]').trigger('click')
    await flushPromises()
    expect(http.post).toHaveBeenCalledWith('/api/v1/platform/support/conversations/chat/transfer', { operatorId: 'b', version: 6 })
    expect(wrapper.emitted('changed')).toHaveLength(1)
    wrapper.unmount()
  })
  it('结束时先确认，取消或会话中途变更不发送结束请求', async () => {
    const wrapper = open()
    await wrapper.get('[data-testid=reception-end]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.el-dialog__body').text()).toContain('确认已处理完「王女士」的问题')
    expect(wrapper.get('.el-dialog__body').text()).toContain('系统会在聊天中自动通知客户')
    await wrapper.get('.el-dialog__footer button').trigger('click')
    await flushPromises()
    expect(http.post).not.toHaveBeenCalled()
    await wrapper.get('[data-testid=reception-end]').trigger('click')
    await flushPromises()
    await wrapper.setProps({ assignment: { ...assignment, canEnd: false, version: 7 } })
    expect(wrapper.find('[data-testid=reception-end]').exists()).toBe(false)
    expect(http.post).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
