import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import ProServiceListPage from './ProServiceListPage.vue'

const { get, remove, confirmAction, showError } = vi.hoisted(() => ({
  get: vi.fn(), remove: vi.fn(), confirmAction: vi.fn(), showError: vi.fn(),
}))
vi.mock('@/core/http', () => ({ http: { get, delete: remove } }))
vi.mock('@/core/ui/feedback', () => ({ confirmAction, showError }))

it('两个未上架服务只给已核实的草稿显示删除，遇到版本冲突后刷新', async () => {
  const draft = {
    serviceId: 'unused', type: 'AERIAL', categoryCode: 'TOURISM', priceMode: 'PROJECT',
    status: 'UNPUBLISHED', title: '草稿', updatedAt: '2026-12-01T02:00:00Z', deletable: true, version: 2,
  }
  const previous = { ...draft, serviceId: 'previous', title: '曾上架的服务', deletable: false }
  get.mockResolvedValueOnce({ items: [draft, previous], total: 2 })
    .mockResolvedValue({ items: [{ ...draft, deletable: false }, previous], total: 2 })
  const conflict = new Error('版本已变更')
  remove.mockRejectedValueOnce(conflict)
  confirmAction.mockResolvedValue(true)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/services', component: ProServiceListPage }],
  })
  await router.push('/services')
  const wrapper = mount(ProServiceListPage, { global: { plugins: [router, ElementPlus], stubs: { DataOriginColumn: true } } })
  try {
    await flushPromises()
    const buttons = wrapper.findAll('button').filter((button) => button.text() === '删除')
    expect(buttons).toHaveLength(1)
    await buttons[0]!.trigger('click')
    await flushPromises()
    expect(remove).toHaveBeenCalledWith('/api/v1/ops/pro-services/unused', { query: { version: 2 } })
    expect(showError).toHaveBeenCalledWith(conflict)
    expect(wrapper.text()).toContain('曾上架的服务')
    expect(wrapper.findAll('button').filter((button) => button.text() === '删除')).toHaveLength(0)
  } finally {
    wrapper.unmount()
  }
})
