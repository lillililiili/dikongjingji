import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, ref } from 'vue'

import { ApiRequestError } from '@/core/http/api-error'
import TopicItemsField from './components/TopicItemsField.vue'
import type { TopicSelection } from './content-rules'
import { searchTopicTargets, type TopicKind } from './topic-targets'

const get = vi.hoisted(() => vi.fn())
vi.mock('@/core/http', () => ({ http: { get } }))

const first = 'a1000000-0000-4000-8000-000000000001'
const second = 'a1000000-0000-4000-8000-000000000002'
const merchant = { organizationId: 'c1000000-0000-4000-8000-000000000001', name: '东营商家' }
const missing = new ApiRequestError(404, 'COMMON_NOT_FOUND', '', null)

function mountField(kind: TopicKind, city = '370500') {
  return mount(defineComponent({
    components: { TopicItemsField },
    setup: () => ({ kind, city: ref(city), items: ref<TopicSelection[]>([]) }),
    template: '<TopicItemsField v-model="items" :kind="kind" :city-code="city" :limit="2" :disabled="false" />',
  }), { global: { plugins: [ElementPlus] }, attachTo: document.body })
}

describe('专题按名称选择', () => {
  beforeEach(() => { get.mockReset() })

  it('同一轮加载城市和旧关联时还原名称，切城后保留不可见项，失败可重试，不改表单', async () => {
    const wrapper = mountField('VENUE', '')
    try {
      expect(wrapper.get('input').attributes('disabled')).toBeDefined()
      get.mockResolvedValueOnce({ name: '体验馆' })
      wrapper.vm.items = [{ id: first }]
      wrapper.vm.city = '370500'
      await flushPromises()
      expect(wrapper.text()).toContain('体验馆')
      expect(wrapper.text()).not.toContain(first)
      get.mockRejectedValueOnce(new Error('连接中断')).mockRejectedValueOnce(missing).mockResolvedValueOnce({ name: '体验馆' })
      wrapper.vm.city = '370100'
      await flushPromises()
      expect(wrapper.text()).toContain('连接中断')
      await wrapper.get('.warning button').trigger('click')
      await flushPromises()
      expect(get).toHaveBeenCalledWith(`/api/v1/venues/${first}`, { cityCode: '370100' })
      expect(wrapper.text()).toContain('当前城市不可见')
      expect(wrapper.text()).toContain('体验馆')
      expect(wrapper.vm.items).toEqual([{ id: first }])
      expect(wrapper.getComponent(TopicItemsField).emitted('update:modelValue')).toBeUndefined()
    } finally {
      wrapper.unmount()
    }
  })

  it('按名称添加活动，已选项不再可选，达到上限仍可调序、移除', async () => {
    get.mockImplementation(async (url: string) => {
      if (url.endsWith('/activities')) return {
        items: [first, second].map((activityId, i) => ({
          activityId, title: i ? '研学日' : '体验日', type: 'OPEN_DAY', organizer: { name: '主办方' },
        })),
      }
      return { title: url.endsWith(first) ? '体验日' : '研学日' }
    })
    const wrapper = mountField('ACTIVITY')
    try {
      wrapper.vm.items = [{ id: first }]
      await flushPromises()
      await wrapper.get('[aria-label="搜索活动"]').trigger('click')
      await flushPromises()
      expect(get).toHaveBeenCalledWith('/api/v1/ops/activities', expect.objectContaining({ cityCode: '370500', status: 'PUBLISHED' }))
      const choices = Array.from(document.querySelectorAll<HTMLElement>('[role=option]'))
      expect(choices.find(o => o.textContent?.includes('体验日'))?.textContent).toContain('已添加')
      choices.find(o => o.textContent?.includes('研学日'))!.click()
      await flushPromises()
      expect(wrapper.get('input').attributes('disabled')).toBeDefined()
      await wrapper.get('[aria-label="前移第 2 项"]').trigger('click')
      expect(wrapper.vm.items).toEqual([{ id: second }, { id: first }])
      await wrapper.get('[aria-label="移除第 2 项"]').trigger('click')
      expect(wrapper.vm.items).toEqual([{ id: second }])
    } finally {
      wrapper.unmount()
    }
  })

  it('查询专题城市的案例和知识，保留全国知识，排除视频', async () => {
    get.mockResolvedValueOnce({ items: [
      { articleId: first, title: '航测案例', kind: 'CASE', author: { name: '服务商' } },
      { articleId: 'video', kind: 'VIDEO' },
    ], hasMore: false }).mockResolvedValueOnce({ items: [
      { articleId: second, title: '航测知识', kind: 'KNOWLEDGE', cityCode: null, author: { name: '平台' } },
    ], hasMore: true })
    const page = await searchTopicTargets('ARTICLE', '370500', '航测', 2)
    expect(get).toHaveBeenCalledWith('/api/v1/content/feed', {
      cityCode: '370500', channel: 'KNOWLEDGE', keyword: '航测', page: 2, size: 20,
    })
    expect(page.items.map(o => o.name)).toEqual(['航测案例', '航测知识'])
    expect(page.hasMore).toBe(true)
  })

  it('切城后忽略旧城市迟到的候选，当前城市的空结果明确提示', async () => {
    const wrapper = mountField('VENUE')
    try {
      let finish!: (data: unknown) => void
      get.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
        .mockResolvedValueOnce({ items: [], hasMore: false })
      await wrapper.get('[aria-label="搜索场馆"]').trigger('click')
      await flushPromises()
      wrapper.vm.city = '370100'
      await flushPromises()
      await wrapper.get('[aria-label="搜索场馆"]').trigger('click')
      await flushPromises()
      finish({ items: [{ venueId: first, name: '旧城市的场馆', operatorName: '旧运营方' }] })
      await flushPromises()
      expect(document.body.textContent).toContain('没有匹配的场馆')
      expect(document.body.textContent).not.toContain('旧城市的场馆')
    } finally {
      wrapper.unmount()
    }
  })

  it('按本城在售供给去重，新增时自动选唯一商家，切城后保留原商家并提示', async () => {
    const wrapper = mountField('PRODUCT')
    try {
      get.mockResolvedValueOnce({ items: [{ productId: first, name: '机器人', category: 'ROBOT', sellerCount: 1 }] })
        .mockResolvedValueOnce({ name: '机器人', offers: [{ merchant }, { merchant }] })
      await wrapper.get('[aria-label="搜索商品"]').trigger('click')
      await flushPromises()
      expect(get).toHaveBeenCalledTimes(1)
      expect(get).toHaveBeenCalledWith('/api/v1/mall/products', expect.objectContaining({ cityCode: '370500' }))
      document.querySelector<HTMLElement>('[role=option]')!.click()
      await flushPromises()
      expect(wrapper.vm.items).toEqual([{ id: first, merchant }])
      get.mockResolvedValueOnce({ name: '机器人', offers: [{ merchant: { organizationId: second, name: '济南商家' } }] })
      wrapper.vm.city = '370100'
      await flushPromises()
      expect(wrapper.text()).toContain('原商家在本城未售此商品')
      expect(wrapper.text()).toContain(merchant.name)
      expect(wrapper.vm.items).toEqual([{ id: first, merchant }])
    } finally {
      wrapper.unmount()
    }
  })
})
