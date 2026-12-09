import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { reactive } from 'vue'
import { describe, expect, it } from 'vitest'

import DeviceDialog from './DeviceDialog.vue'
import ProjectDialog from './ProjectDialog.vue'
import SessionGenerateDialog from './SessionGenerateDialog.vue'
import VenueCreateContents from './VenueCreateContents.vue'
import type { SessionTemplate, VenueContents } from './venue-api'
import { deviceDraftOf, projectDraftOf } from './venue-rules'

describe('新建场馆的项目、排期与设备', () => {
  it('多个项目分别维护排期，修改项目保留排期，取消和移除只更新当前表单', async () => {
    const contents = reactive<VenueContents>({ projects: [], devices: [] })
    const wrapper = mount(VenueCreateContents, {
      props: { modelValue: contents },
      global: { plugins: [ElementPlus], stubs: { ProjectDialog: true, DeviceDialog: true, SessionGenerateDialog: true } },
    })
    const click = async (text: string, index = 0) => {
      const buttons = wrapper.findAll('button').filter((button) => button.text() === text)
      await buttons[index]!.trigger('click')
    }
    const projectEditor = wrapper.getComponent(ProjectDialog)
    const planEditor = wrapper.getComponent(SessionGenerateDialog)
    const deviceEditor = wrapper.getComponent(DeviceDialog)
    const plan: SessionTemplate = { fromDate: '2027-01-06', toDate: '2027-01-06', weekdays: ['WEDNESDAY'], startTimes: ['09:00'], capacity: null }
    try {
      for (const name of ['飞行体验', '编程体验']) {
        await click('新建项目')
        projectEditor.vm.$emit('staged', { ...projectDraftOf(null), name })
        await flushPromises()
      }
      await click('添加排期', 1)
      expect(planEditor.props('project')?.name).toBe('编程体验')
      planEditor.vm.$emit('staged', plan)
      await flushPromises()
      await click('编辑项目', 1)
      projectEditor.vm.$emit('staged', { ...projectEditor.props('initial'), name: '机器人编程' })
      await flushPromises()
      expect(contents.projects.map((row) => [row.project.name, row.sessionPlans.length])).toEqual([['飞行体验', 0], ['机器人编程', 1]])
      await click('编辑排期')
      expect(planEditor.props('initial')).toEqual(plan)
      planEditor.vm.$emit('close')
      await flushPromises()
      await click('移除项目', 0)
      expect(contents.projects[0]?.sessionPlans).toEqual([plan])
      await click('移除排期')
      expect(contents.projects[0]?.sessionPlans).toEqual([])
      await click('新增设备')
      deviceEditor.vm.$emit('staged', { ...deviceDraftOf(null), name: '机器人' })
      await flushPromises()
      await click('编辑')
      expect(deviceEditor.props('initial')?.name).toBe('机器人')
      deviceEditor.vm.$emit('close')
      await flushPromises()
      await click('移除')
      expect(contents.devices).toEqual([])
    } finally {
      wrapper.unmount()
    }
  })
})
