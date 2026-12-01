import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElCascader } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('@/core/http', () => ({ http: { get } }))

const directory = {
  provinces: [
    { code: '370000', name: '山东省', cities: [
      { code: '370100', name: '济南市' }, { code: '370500', name: '东营市' },
    ] },
    { code: '110000', name: '北京市', cities: [{ code: '110100', name: '北京市' }] },
  ],
}
const global = { plugins: [ElementPlus] }

describe('省市两级级联选择器', () => {
  beforeEach(() => {
    vi.resetModules()
    get.mockReset()
  })

  it('仅展示接口省市，直辖市分两级，多选保持原主城市的顺序', async () => {
    get.mockResolvedValue(directory)
    const { default: CityMultiSelect } = await import('@/features/organization/CityMultiSelect.vue')
    const wrapper = mount(CityMultiSelect, { global, props: { modelValue: ['370500', '370100'] } })
    try {
      await flushPromises()
      const cascader = wrapper.getComponent(ElCascader)
      expect(get).toHaveBeenCalledWith('/api/v1/platform/cities')
      expect(cascader.props('disabled')).toBe(false)
      expect(cascader.props('options')).toHaveLength(2)
      expect(cascader.props('options')?.[1]).toEqual({
        value: 'province:110000', label: '北京市', children: [{ value: '110100', label: '北京市' }],
      })
      cascader.vm.$emit('update:modelValue', ['370100', '370500', '110100'])
      expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([['370500', '370100', '110100']])
    } finally { wrapper.unmount() }
  })

  it('单选和多选共享请求，失败和空目录分别提示，保留已有城市并可重试恢复', async () => {
    let fail!: (error: Error) => void
    get.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
      .mockResolvedValueOnce({ provinces: [] })
      .mockResolvedValueOnce(directory)
    const { default: CityPicker } = await import('@/features/content/components/CityPicker.vue')
    const { default: CityMultiSelect } = await import('@/features/organization/CityMultiSelect.vue')
    const single = mount(CityPicker, { global, props: { modelValue: '' } })
    const multi = mount(CityMultiSelect, { global, props: {
      modelValue: ['123456'], knownNames: { '123456': '历史城市' },
    } })
    try {
      expect(get).toHaveBeenCalledTimes(1)
      await flushPromises()
      expect(single.text()).toContain('正在加载城市')
      expect(single.getComponent(ElCascader).props('options')).toEqual([])
      fail(new Error('offline'))
      await flushPromises()
      expect(single.text()).toContain('城市目录加载失败')
      expect(single.getComponent(ElCascader).props('disabled')).toBe(true)
      expect(multi.getComponent(ElCascader).props('options')).toEqual([
        { value: 'province:_selected', label: '已选城市', children: [{ value: '123456', label: '历史城市' }] },
      ])
      await single.get('button').trigger('click')
      await flushPromises()
      expect(multi.text()).toContain('暂无可选城市')
      expect(single.getComponent(ElCascader).props('options')).toEqual([])
      expect(single.getComponent(ElCascader).props('disabled')).toBe(true)
      await multi.get('button').trigger('click')
      await flushPromises()
      expect(single.getComponent(ElCascader).props('options')).toHaveLength(2)
      expect(multi.getComponent(ElCascader).props('disabled')).toBe(false)
      expect(multi.getComponent(ElCascader).props('modelValue')).toEqual(['123456'])
      expect(single.emitted('update:modelValue')).toBeUndefined()
      expect(multi.emitted('update:modelValue')).toBeUndefined()
      expect(get).toHaveBeenCalledTimes(3)
    } finally { single.unmount(); multi.unmount() }
  })
})
