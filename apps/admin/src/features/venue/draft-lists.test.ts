import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DeleteDraftButton from '@/core/ops/DeleteDraftButton.vue'
import VenueListPage from './VenueListPage.vue'
import OnlineExperiencePage from './OnlineExperiencePage.vue'

const { http } = vi.hoisted(() => ({ http: { get: vi.fn(), delete: vi.fn() } }))
vi.mock('@/core/http', () => ({ http }))
vi.mock('vue-router', async (original) => ({ ...await original<typeof import('vue-router')>(), useRouter: () => ({}) }))

describe('场馆和线上体验列表', () => {
  afterEach(() => vi.resetAllMocks())

  it.each([
    { component: VenueListPage, path: '/api/v1/ops/venues' },
    { component: OnlineExperiencePage, path: '/api/v1/ops/experience-items' },
  ])('只有服务端判定可删的行有删除入口，提交显示时的版本 $path', async ({ component, path }) => {
    http.get.mockImplementation(async (url: string) => {
      if (url !== path) return []
      const row = { venueId: 'ready', id: 'ready', name: '新草稿', title: '新草稿',
        type: 'RECORDED_DEMO', status: 'DRAFT', version: 2, updatedAt: '2026-12-01T00:00:00Z' }
      return { page: 1, size: 20, total: 3, hasMore: false, items: [
        { ...row, deletable: true },
        { ...row, venueId: 'linked', id: 'linked', deletable: false },
        { ...row, venueId: 'published', id: 'published', status: 'PUBLISHED', deletable: false },
      ] }
    })
    const wrapper = mount(component, { global: { plugins: [ElementPlus], stubs: { CityPicker: true } } })
    try {
      await flushPromises()
      const buttons = wrapper.findAllComponents(DeleteDraftButton)
      expect(buttons).toHaveLength(1)
      expect(buttons[0]!.props('name')).toBe('新草稿')
      await buttons[0]!.props('remove')()
      expect(http.delete).toHaveBeenCalledWith(path+'/ready', { query: { version: 2 } })
      buttons[0]!.vm.$emit('refresh')
      await flushPromises()
      expect(http.get.mock.calls.filter(([url]) => url === path)).toHaveLength(2)
    } finally {
      wrapper.unmount()
    }
  })
})
