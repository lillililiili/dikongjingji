import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import ContentListPage from './ContentListPage.vue'

const { get, post, remove, confirmAction, showError } = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), remove: vi.fn(), confirmAction: vi.fn(), showError: vi.fn(),
}))
vi.mock('@/core/http', () => ({ http: { get, post, delete: remove } }))
vi.mock('@/core/ui/feedback', () => ({ confirmAction, showError }))
vi.mock('@/core/ui/use-city-names', () => ({ useCityNames: () => ({ cityName: () => '济南' }) }))

describe('知识和视频列表操作', () => {
  beforeEach(() => vi.resetAllMocks())

  async function openList(tab: string, status = 'PUBLISHED') {
    const row = {
      contentId: 'item-1', kind: tab === 'videos' ? 'VIDEO' : 'KNOWLEDGE', title: '航拍入门',
      status, deletable: status === 'OFFLINE', version: 4, updatedAt: '2026-12-01T02:00:00Z',
    }
    get.mockResolvedValue({ items: [row], total: 1 })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/content', component: ContentListPage },
        { path: '/content/articles/:articleId', name: 'content-article', component: {} },
        { path: '/content/videos/:videoId', name: 'content-video', component: {} },
      ],
    })
    await router.push({ path: '/content', query: { tab } })
    const wrapper = mount(ContentListPage, {
      global: { plugins: [router, ElementPlus], stubs: { DataOriginColumn: true, CityPicker: true } },
    })
    await flushPromises()
    const action = (name: string) => wrapper.findAll('button').find(button => button.text() === name)!
    return { wrapper, router, action }
  }

  it.each(['articles', 'videos'])('%s 已上线可编辑，取消不写入，确认后下线并用返回的新版本删除', async (tab) => {
    const { wrapper, router, action } = await openList(tab)
    try {
      await action('编辑').trigger('click')
      await flushPromises()
      expect(router.currentRoute.value.path).toBe('/content/' + tab + '/item-1')
      await router.push({ path: '/content', query: { tab } })
      confirmAction.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
      await action('删除').trigger('click')
      await flushPromises()
      expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('航拍入门'), confirmText: '下线并删除', danger: true,
      }))
      expect(post).not.toHaveBeenCalled()
      expect(remove).not.toHaveBeenCalled()
      post.mockResolvedValue({ status: 'OFFLINE', version: 8 })
      get.mockResolvedValue({ items: [], total: 0 })
      const button = action('删除')
      await Promise.all([button.trigger('click'), button.trigger('click')])
      await flushPromises()
      const url = '/api/v1/ops/content/' + tab + '/item-1'
      expect(post).toHaveBeenCalledExactlyOnceWith(url + '/offline', { version: 4 })
      expect(remove).toHaveBeenCalledExactlyOnceWith(url, { query: { version: 8 } })
      expect(wrapper.text()).not.toContain('航拍入门')
    } finally {
      wrapper.unmount()
    }
  })

  it('已下线的内容直接按列表版本删除', async () => {
    const { wrapper, action } = await openList('articles', 'OFFLINE')
    try {
      confirmAction.mockResolvedValue(true)
      await action('删除').trigger('click')
      await flushPromises()
      expect(post).not.toHaveBeenCalled()
      expect(remove).toHaveBeenCalledExactlyOnceWith('/api/v1/ops/content/articles/item-1', { query: { version: 4 } })
    } finally {
      wrapper.unmount()
    }
  })

  it('其他运营修改后下线失败，停止删除并刷新列表', async () => {
    const { wrapper, action } = await openList('videos')
    try {
      const failure = new Error('版本已变化')
      confirmAction.mockResolvedValue(true)
      post.mockRejectedValue(failure)
      await action('删除').trigger('click')
      await flushPromises()
      expect(remove).not.toHaveBeenCalled()
      expect(showError).toHaveBeenCalledWith(failure)
      expect(get).toHaveBeenCalledTimes(2)
      expect(action('删除').attributes('disabled')).toBeUndefined()
    } finally {
      wrapper.unmount()
    }
  })

  it('下线成功但删除失败时说明下线已生效，刷新后允许重试', async () => {
    const { wrapper, action } = await openList('articles')
    try {
      confirmAction.mockResolvedValue(true)
      post.mockResolvedValue({ status: 'OFFLINE', version: 5 })
      remove.mockRejectedValueOnce(new Error('请求超时'))
      get.mockResolvedValue({ items: [{ contentId: 'item-1', kind: 'KNOWLEDGE', title: '航拍入门',
        status: 'OFFLINE', deletable: true, version: 5 }], total: 1 })
      await action('删除').trigger('click')
      await flushPromises()
      expect(showError.mock.calls[0]?.[0].message).toMatch(/已下线.*请求超时/)
      expect(wrapper.text()).toContain('已下线')
      await action('删除').trigger('click')
      await flushPromises()
      expect(post).toHaveBeenCalledTimes(1)
      expect(remove).toHaveBeenCalledTimes(2)
    } finally {
      wrapper.unmount()
    }
  })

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
        expect(wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual(['知识', '视频'])
        expect(wrapper.text()).toContain('知识与视频')
        expect(wrapper.text()).toContain(collection === 'videos' ? '新建视频' : '新建知识')
        expect(wrapper.text()).not.toMatch(/类型|案例/)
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
