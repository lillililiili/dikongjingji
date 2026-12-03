import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElOption, ElSelect } from 'element-plus'
import { expect, it, vi } from 'vitest'

import ActivityEnrollmentsPage from './activity/ActivityEnrollmentsPage.vue'
import VenueBookingsPage from './venue/VenueBookingsPage.vue'

const { get } = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/core/http', () => ({ http: { get } }))

const cases = [
  { component: ActivityEnrollmentsPage, resource: 'activities', records: 'activity-enrollments', id: 'activityId', label: 'title' },
  { component: VenueBookingsPage, resource: 'venues', records: 'venue-bookings', id: 'venueId', label: 'name' },
]

it.each(cases)('$resource 筛选能选到第二页的第 51 项，并用对应 ID 查询记录', async ({ component, resource, records, id, label }) => {
  const optionsPath = '/api/v1/provider/' + resource
  const recordsPath = '/api/v1/provider/' + records
  get.mockReset().mockImplementation(async (path: string, query: { page: number, size: number }) => {
    if (path === recordsPath) return { items: [], total: 0, hasMore: false }
    expect(path).toBe(optionsPath)
    const start = (query.page - 1) * query.size
    const items = Array.from({ length: Math.min(query.size, 51 - start) }, (_, i) => ({
      [id]: String(start + i + 1), [label]: '项目 ' + (start + i + 1),
    }))
    return { items, total: 51, hasMore: start + items.length < 51 }
  })
  const wrapper = mount(component, { global: { plugins: [ElementPlus] } })
  try {
    await flushPromises()
    expect(get.mock.calls.filter(([path]) => path === optionsPath).map(([, query]) => [query.page, query.size]))
      .toEqual([[1, 50], [2, 50]])
    const select = wrapper.findComponent(ElSelect)
    const options = select.findAllComponents(ElOption)
    expect(options).toHaveLength(51)
    const last = options[50]!
    expect(last.props('label')).toBe('项目 51')
    select.vm.$emit('update:modelValue', last.props('value'))
    select.vm.$emit('change', last.props('value'))
    await flushPromises()
    expect(get).toHaveBeenCalledWith(recordsPath, expect.objectContaining({ [id]: '51', page: 1 }))
  } finally {
    wrapper.unmount()
  }
})

it.each(cases)('$resource 读取失败后重新打开筛选框可以重试', async ({ component, resource, id, label }) => {
  const path = '/api/v1/provider/' + resource
  let attempts = 0
  get.mockReset().mockImplementation(async (url: string) => {
    if (url !== path) return { items: [], total: 0, hasMore: false }
    if (++attempts === 1) throw new Error('连接超时')
    return { items: [{ [id]: 'one', [label]: '恢复后的选项' }], total: 1, hasMore: false }
  })
  const wrapper = mount(component, { global: { plugins: [ElementPlus] } })
  try {
    await flushPromises()
    const select = wrapper.findComponent(ElSelect)
    expect(select.findAllComponents(ElOption)).toHaveLength(0)
    select.vm.$emit('visible-change', true)
    await flushPromises()
    expect(select.findComponent(ElOption).props('value')).toBe('one')
    expect(attempts).toBe(2)
  } finally {
    wrapper.unmount()
  }
})
