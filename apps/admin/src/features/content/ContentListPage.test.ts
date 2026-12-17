import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import ContentListPage from './ContentListPage.vue'

const { get, remove, confirmAction, showError } = vi.hoisted(() => ({
  get: vi.fn(), remove: vi.fn(), confirmAction: vi.fn(), showError: vi.fn(),
}))
vi.mock('@/core/http', () => ({ http: { get, delete: remove } }))
vi.mock('@/core/ui/feedback', () => ({ confirmAction, showError }))
vi.mock('@/core/ui/use-city-names', () => ({ useCityNames: () => ({ cityName: () => '济南' }) }))

describe('内容列表删除草稿', () => {
  beforeEach(() => vi.resetAllMocks())

  it.each(['articles', 'videos'])('%s 只对服务端允许的草稿显示删除，确认后按版本删除并刷新',
    async (collection) => {
      const row = {
        contentId: 'draft', kind: collection === 'videos' ? 'VIDEO' : 'KNOWLEDGE', title: '误建草稿',
        status: 'DRAFT', deletable: true, version: 2, updatedAt: '2026-12-01T02:00:00Z',
      }
      const kept = { ...row, contentId: 'used', title: '受保护草稿', deletable: false }
      get.mockResolvedValueOnce({ items: [row, kept], total: 2 }).mockResolvedValue({ items: [kept], total: 1 })
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/content', component: ContentListPage }],
      })
      await router.push({ path: '/content', query: { tab: collection } })
      const wrapper = mount(ContentListPage, {
        global: { plugins: [router, ElementPlus], stubs: { DataOriginColumn: true, CityPicker: true } },
      })
      try {
        await flushPromises()
        expect(wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual(['图文', '视频'])
        const buttons = wrapper.findAll('button').filter((button) => button.text() === '删除草稿')
        expect(buttons).toHaveLength(1)
        confirmAction.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
        await buttons[0]!.trigger('click')
        await flushPromises()
        expect(remove).not.toHaveBeenCalled()
        await buttons[0]!.trigger('click')
        await flushPromises()
        expect(remove).toHaveBeenCalledWith(`/api/v1/ops/content/${collection}/draft`, { query: { version: 2 } })
        expect(wrapper.text()).toContain('受保护草稿')
        expect(wrapper.text()).not.toContain('误建草稿')
      } finally {
        wrapper.unmount()
      }
    })
})
