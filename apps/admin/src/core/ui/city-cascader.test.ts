import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'

import CityPicker from '@/features/content/components/CityPicker.vue'
import CityMultiSelect from '@/features/organization/CityMultiSelect.vue'
import { useCityNames } from './use-city-names'

describe('省市两级级联选择器', () => {
  it('生成 省份 → 城市 两级级联树，省份节点带前缀避免与直辖市编码冲突', () => {
    let options: ReturnType<typeof useCityNames>['cascaderOptions']['value'] = []
    const Probe = {
      setup() {
        const { cascaderOptions } = useCityNames()
        options = cascaderOptions.value
        return () => null
      },
    }
    const wrapper = mount(Probe)
    try {
      const shandong = options.find((item) => item.label === '山东省')
      expect(shandong?.value).toBe('province:370000')
      expect(shandong?.children?.some((city) => city.value === '370500' && city.label === '东营市')).toBe(true)

      const beijing = options.find((item) => item.label === '北京市')
      expect(beijing?.value).toBe('province:110000')
      expect(beijing?.children?.[0]).toEqual({ value: '110100', label: '北京市' })
    } finally {
      wrapper.unmount()
    }
  })

  it('单选 CityPicker 与多选 CityMultiSelect 均渲染为 el-cascader 且多选保持先后顺序', async () => {
    const single = mount(CityPicker, {
      props: { modelValue: '370500', placeholder: '请选择省份 / 城市' },
      global: { plugins: [ElementPlus] },
    })
    const multi = mount(CityMultiSelect, {
      props: { modelValue: ['370500', '370100'], knownNames: { '370500': '东营市', '370100': '济南市' } },
      global: { plugins: [ElementPlus] },
    })
    try {
      await flushPromises()
      expect(single.find('.el-cascader').exists()).toBe(true)
      expect(multi.find('.el-cascader').exists()).toBe(true)

      const cascaderVm = multi.findComponent({ name: 'ElCascader' })
      cascaderVm.vm.$emit('update:modelValue', ['370100', '370500', '370200'])
      expect(multi.emitted('update:modelValue')?.[0]).toEqual([['370500', '370100', '370200']])
    } finally {
      single.unmount()
      multi.unmount()
    }
  })
})
