import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '@/core/http/api-error'
import DeleteDraftButton from '@/core/ops/DeleteDraftButton.vue'
import VenueListPage from './VenueListPage.vue'
import OnlineExperiencePage from './OnlineExperiencePage.vue'

const { http, confirmAction, showError } = vi.hoisted(() => ({ http: { get: vi.fn(), post: vi.fn(), delete: vi.fn() }, confirmAction: vi.fn(), showError: vi.fn() }))
vi.mock('@/core/http', () => ({ http }))
vi.mock('@/core/ui/feedback', () => ({ confirmAction, notifyRecorded: vi.fn(), showError }))
vi.mock('vue-router', async (original) => ({ ...await original<typeof import('vue-router')>(), useRouter: () => ({}) }))

describe('场馆和线上体验列表', () => {
  afterEach(() => vi.resetAllMocks())

  it('线上体验仍只允许删除可删草稿，提交显示时的版本', async () => {
    const path = '/api/v1/ops/experience-items'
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
    const wrapper = mount(OnlineExperiencePage, { global: { plugins: [ElementPlus], stubs: { CityPicker: true } } })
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

  it.each([false, true])('场馆按当前状态上下线，删除需确认并提交当前版本，机构工作台 %s', async (merchant) => {
    const path = merchant ? '/api/v1/provider/venues' : '/api/v1/ops/venues'
    http.get.mockImplementation(async (url: string) => url === path ? {
      page: 1, size: 20, total: 2, items: [
        { venueId: 'one', name: '未上线馆', version: 2, status: 'OFFLINE', deletable: true },
        { venueId: 'two', name: '已上线馆', version: 4, status: 'PUBLISHED', deletable: false },
      ],
    } : [])
    const wrapper = mount(VenueListPage, { props: { merchant }, global: { plugins: [ElementPlus], stubs: { CityPicker: true } } })
    const buttons = (label: string) => wrapper.findAll('button').filter((button) => button.text() === label)
    try {
      await flushPromises()
      expect(buttons('删除')).toHaveLength(2)
      expect(wrapper.text()).not.toContain('草稿')
      confirmAction.mockResolvedValueOnce(false)
      await buttons('删除')[0]!.trigger('click')
      await flushPromises()
      expect(http.delete).not.toHaveBeenCalled()
      confirmAction.mockResolvedValue(true)
      await buttons('上线')[0]!.trigger('click')
      await flushPromises()
      expect(http.post).toHaveBeenCalledWith(path + '/one/publish', { version: 2, note: null })
      http.post.mockRejectedValueOnce(new ApiRequestError(422, 'OPS_PUBLISH_INCOMPLETE', '', null, { missing: ['coverUrl', 'sessions'] }))
      await buttons('上线')[0]!.trigger('click')
      await flushPromises()
      expect(showError).toHaveBeenCalledWith(expect.objectContaining({ message: '上线前还差：封面、至少一场没开始的在售场次。请点击场馆名称进入详情，补齐后再上线。' }))
      await buttons('下线')[0]!.trigger('click')
      await flushPromises()
      expect(http.post).toHaveBeenCalledWith(path + '/two/offline', { version: 4, note: null })
      await buttons('删除')[1]!.trigger('click')
      await flushPromises()
      expect(http.delete).toHaveBeenCalledWith(path + '/two', { query: { version: 4 } })
      expect(http.get.mock.calls.filter(([url]) => url === path)).toHaveLength(5)
    } finally {
      wrapper.unmount()
    }
  })
})
