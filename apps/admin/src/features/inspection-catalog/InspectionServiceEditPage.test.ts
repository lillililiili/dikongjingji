import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import InspectionItemTagEditor from './InspectionItemTagEditor.vue'
import InspectionServiceEditPage from './InspectionServiceEditPage.vue'
import { ITEM_SECTIONS, type ItemRow } from './inspection-catalog-rules'

vi.mock('@/core/http', () => ({ http: { get: vi.fn().mockResolvedValue([]) } }))

describe('InspectionServiceEditPage 服务项目与详情', () => {
  it('使用六张标签与步骤卡片维护名称，不再展示无用的说明和图标键输入框', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/inspection-services/new', component: InspectionServiceEditPage }],
    })
    await router.push('/inspection-services/new')
    const wrapper = mount(InspectionServiceEditPage, {
      global: {
        plugins: [router, ElementPlus],
        stubs: { ProviderSelect: true, CityMultiSelect: true, MediaField: true },
      },
    })
    try {
      await flushPromises()
      const editors = wrapper.findAllComponents(InspectionItemTagEditor)
      expect(editors).toHaveLength(6)
      const methods = wrapper.findAll('.el-form-item').find(row => row.text().includes('巡检方式'))!
      expect(methods.findAll('.el-checkbox').map(box => box.text())).toEqual(['机器人', '无人机'])
      expect(wrapper.text()).not.toContain('含巡检报告')
      const placeholders = wrapper.findAll('input').map((input) => input.attributes('placeholder') ?? '')
      expect(placeholders.some((text) => text.includes('说明（选填）'))).toBe(false)
      expect(placeholders.some((text) => text.includes('图标键'))).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('支持顿号批量添加、快捷常用项、就地改名（保留原编码）、调序与删除', async () => {
    let rows: ItemRow[] = [
      { code: 'EXISTING_CODE', title: '既有项目', description: '旧说明', iconKey: 'tower' },
    ]
    const wrapper = mount(InspectionItemTagEditor, {
      props: {
        modelValue: rows,
        section: ITEM_SECTIONS[0]!,
        'onUpdate:modelValue': (next: ItemRow[]) => {
          rows = next
          void wrapper.setProps({ modelValue: next })
        },
      },
      global: { plugins: [ElementPlus] },
    })
    try {
      // 1. 顿号批量输入
      const composerInput = wrapper.find('.item-card__composer input')
      await composerInput.setValue('线路巡检、杆塔检测、线路巡检')
      await composerInput.trigger('keydown.enter')
      expect(rows.map((item) => item.title)).toEqual(['既有项目', '线路巡检', '杆塔检测'])

      // 2. 点击常用快捷项添加
      const preset = wrapper.findAll('.preset-pill').find((btn) => btn.text().includes('红外测温检测'))!
      await preset.trigger('click')
      expect(rows.map((item) => item.title)).toEqual(['既有项目', '线路巡检', '杆塔检测', '红外测温检测'])

      // 3. 点击已有标签就地改名且保留原 code
      await wrapper.find('.tag-chip__label').trigger('click')
      const inlineInput = wrapper.find('.tag-chip__edit-input')
      await inlineInput.setValue('升级巡检项')
      await inlineInput.trigger('keydown.enter')
      expect(rows[0]).toEqual({
        code: 'EXISTING_CODE',
        title: '升级巡检项',
        description: '旧说明',
        iconKey: 'tower',
      })

      // 4. 后移与删除
      await wrapper.find('button[title="后移"]').trigger('click')
      expect(rows.map((item) => item.title)).toEqual(['线路巡检', '升级巡检项', '杆塔检测', '红外测温检测'])
      await wrapper.find('.tag-chip__remove').trigger('click')
      expect(rows.map((item) => item.title)).toEqual(['升级巡检项', '杆塔检测', '红外测温检测'])
    } finally {
      wrapper.unmount()
    }
  })
})
