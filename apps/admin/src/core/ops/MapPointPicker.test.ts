import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it, vi } from 'vitest'

import { http } from '@/core/http'
import MapPointPicker from './MapPointPicker.vue'

vi.mock('@/core/http', () => ({ http: { get: vi.fn(), download: vi.fn() } }))

function picker(merchant: boolean, pointLabel: string, optionalName: boolean) {
  return mount(MapPointPicker, {
    props: { cityCode: '370500', name: '', address: '', point: null, merchant, pointLabel, optionalName },
    global: { plugins: [ElementPlus], stubs: { ElDialog: {
      props: ['modelValue'], template: '<section v-if="modelValue"><slot/><slot name="footer"/></section>',
    } } },
  })
}

describe('活动和场馆地图选点', () => {
  it.each([
    { merchant: false, pointLabel: '集合点', optionalName: false, scope: 'ops' },
    { merchant: true, pointLabel: '导航点', optionalName: true, scope: 'provider' },
  ])('在 $scope 工作台为$pointLabel选择地点，使用定位坐标保存', async ({ merchant, pointLabel, optionalName, scope }) => {
    const point = { latitude: 37.40, longitude: 118.52 }
    const mapPoint = { latitude: 37.403, longitude: 118.524 }
    const place = { name: '园区南门', address: '北一路 124 号', point, mapPoint, source: '常用地点' }
    vi.mocked(http.get).mockResolvedValue({ places: [place], center: mapPoint, mapAvailable: false })
    const wrapper = picker(merchant, pointLabel, optionalName)
    try {
      await wrapper.get('.picker-entry button').trigger('click')
      await flushPromises()
      expect(http.get).toHaveBeenCalledWith('/api/v1/' + scope + '/activity-map/search', expect.objectContaining({ cityCode: '370500' }))
      const confirm = wrapper.findAll('button').find(b => b.text() === '使用此' + pointLabel)!
      expect(confirm.element.disabled).toBe(true)
      await wrapper.get('.place-list button').trigger('click')
      const placeName = wrapper.get('.selected-fields input')
      await placeName.setValue('')
      expect(confirm.element.disabled).toBe(!optionalName)
      if (!optionalName) await placeName.setValue(place.name)
      await confirm.trigger('click')
      expect(wrapper.emitted('confirm')).toEqual([[{
        name: optionalName ? '' : place.name, address: place.address, point: { ...point, cityCode: '370500' },
      }]])
    } finally {
      wrapper.unmount()
      vi.clearAllMocks()
    }
  })

  it('地图不可用且当前城市没有常用地点时，显示原因并可取消', async () => {
    vi.mocked(http.get).mockResolvedValue({ places: [], center: null, mapAvailable: false })
    const wrapper = picker(false, '导航点', true)
    try {
      await wrapper.get('.picker-entry button').trigger('click')
      await flushPromises()
      expect(wrapper.get('[role="status"]').text()).toContain('当前城市暂无常用地点')
      await wrapper.findAll('button').find(b => b.text() === '取消')!.trigger('click')
      expect(wrapper.find('section').exists()).toBe(false)
      expect(wrapper.emitted('confirm')).toBeUndefined()
    } finally {
      wrapper.unmount()
      vi.clearAllMocks()
    }
  })
})
