import { mount, flushPromises } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PromotionTargetPicker from './PromotionTargetPicker.vue'
import {
  beijingInput, beijingInstant, blankPromotion, displayTitle, formProblems,
  promotions, selectTarget, stateLabel, type Promotion, type TargetOption,
} from './promotions'

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('@/core/http', () => ({ http }))
beforeEach(() => { for (const method of Object.values(http)) method.mockReset() })

const product: TargetOption = { id: 'robot', name: '编程机器人', imageUrl: '/robot.webp', detail: '可购买' }
const venue: TargetOption = { id: 'hall', name: '机器人体验馆', imageUrl: '/hall.webp', detail: '可预约' }
const city = '370100'
const complete = () => selectTarget(blankPromotion(), null, 'PRODUCT', product)
function existing(): Promotion {
  const draft = complete()
  return {
    cityCode: city, id: 'slide-1', version: 7, sortOrder: 1, state: 'LIVE', hasDraft: false, deletable: false,
    issue: null, targetName: product.name, liveTargetName: product.name, live: { ...draft }, draft,
  }
}

describe('轮播内容与发布', () => {
  it('选商品带出标题、主图、按钮和朗读名称，切换目标替换系统建议', () => {
    const content = complete()
    expect(content).toMatchObject({ title: product.name, imageUrl: product.imageUrl, actionLabel: '查看商品', imageAlt: '查看商品 · 编程机器人' })
    expect(selectTarget(content, product, 'VENUE', venue)).toMatchObject({
      title: venue.name, imageUrl: venue.imageUrl, actionLabel: '预约到馆', imageAlt: '预约到馆 · 机器人体验馆',
    })
  })
  it('切换城市或对象时保留运营改过的文案和海报，清除旧对象', () => {
    const custom = { ...complete(), layout: 'POSTER' as const, title: '暑期选购', imageUrl: '/poster.webp',
      actionLabel: '查看本期新品', imageAlt: '暑期教育产品专场' }
    const cleared = selectTarget(custom, product, 'PRODUCT', null)
    expect(cleared).toEqual({ ...custom, targetId: '' })
    expect(selectTarget(cleared, null, 'VENUE', venue)).toEqual({ ...custom, targetId: 'hall', targetType: 'VENUE' })
  })
  it('草稿允许缺少推广对象、素材，发布按画面类型逐字段校验', () => {
    expect(formProblems(city, blankPromotion(), 'DRAFT')).toEqual({})
    expect(formProblems('', blankPromotion(), 'PUBLISH')).toMatchObject({city: expect.any(String), target: expect.any(String),
      title: expect.any(String), image: expect.any(String), action: expect.any(String)})
    const poster = { ...complete(), layout: 'POSTER' as const, title: '', actionLabel: '', imageAlt: '' }
    expect(formProblems(city, poster, 'PUBLISH')).toEqual({alt: '请补充海报的朗读名称'})
    expect(formProblems(city, { ...poster, imageAlt: product.name }, 'PUBLISH')).toEqual({})
  })
  it('按北京时间回填与提交，允许长期展示，拒绝冲突排期', () => {
    expect(beijingInput('2030-03-01T16:00:00Z')).toBe('2030-03-02T00:00')
    expect(beijingInstant('2030-03-02T00:00')).toBe('2030-03-01T16:00:00.000Z')
    expect(beijingInstant('2030-03-02T00:00:00')).toBe('2030-03-01T16:00:00.000Z')
    expect(beijingInput(null)).toBe('')
    expect(beijingInstant('')).toBeNull()
    expect(beijingInstant('x')).toBeNull()
    const c = complete()
    expect(formProblems(city, c, 'PUBLISH')).toEqual({})
    expect(formProblems(city, {...c, startsAt: '2030-12-11T06:00:00Z', endsAt: '2030-12-11T06:00:00Z'}, 'PUBLISH').schedule).toBeTruthy()
    expect(formProblems(city, {...c, endsAt: '2020-12-11T06:00:00Z'}, 'PUBLISH').schedule).toBeTruthy()
  })
  it('工作台标明已失效的线上轮播，在列表折叠旧稿换行、编辑保留原文', () => {
    const row = existing()
    expect(stateLabel(row)).toBe('展示中')
    expect(stateLabel({ ...row, issue: '已下架' })).toBe('暂未展示')
    const legacy = { ...row.draft, title: '第一行\n第二行', layout: 'LEGACY' as const }
    expect(displayTitle(legacy)).toBe('第一行 第二行')
    expect(legacy.title).toBe('第一行\n第二行')
  })
  it('新建直接发布，草稿、下线、复制、排序与恢复都使用当前版本', async () => {
    const row = existing()
    const base = '/api/v1/ops/home/promotions/370100'
    const path = base+'/slide-1'
    await promotions.save(city, null, row.draft, 'PUBLISH')
    expect(http.post).toHaveBeenCalledWith(base, { content: row.draft, version: 0, action: 'PUBLISH' })
    await promotions.save(city, row, row.draft, 'DRAFT')
    expect(http.put).toHaveBeenCalledWith(path, {content: row.draft, version: 7, action: 'DRAFT'})
    await promotions.offline(row)
    expect(http.post).toHaveBeenCalledWith(path+'/offline', {version: 7})
    await promotions.copy(row, '370500')
    expect(http.post).toHaveBeenCalledWith(path+'/copy', {version: 7, cityCode: '370500'})
    await promotions.remove(row)
    expect(http.delete).toHaveBeenCalledWith(path, {query: {version: 7}})
    await promotions.saveOrder(city, [row, { ...row, id: 'slide-2', version: 4 }])
    expect(http.put).toHaveBeenCalledWith(base+'/order', {items: [{id:'slide-1',version:7},{id:'slide-2',version:4}]})
    await promotions.restore(row, 3)
    expect(http.post).toHaveBeenCalledWith(path+'/restore', {version: 7, revision: 3})
  })
})

describe('排期和推广对象', () => {
  it('打开推广对象下拉框即可选首批候选，无需先输入关键词', async () => {
    http.get.mockResolvedValue({items: [product]})
    const wrapper = mount(PromotionTargetPicker, {
      props: {city, type:'PRODUCT', selected:null, startsAt:null},
      global: {plugins:[ElementPlus], stubs:{MediaPreview:true}}, attachTo: document.body,
    })
    try {
      await flushPromises()
      await wrapper.get('[aria-label="推广对象"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[aria-label="推广对象"]').attributes('aria-expanded')).toBe('true')
      const option = document.querySelector<HTMLElement>('.promotion-target-options [role=option]')
      expect(option?.textContent).toContain(product.name)
      option!.click()
      await flushPromises()
      expect(wrapper.emitted('choose')).toEqual([[product]])
    } finally { wrapper.unmount() }
  })

  it('旧排期或无排期查当前可推广内容，未来开始的轮播按计划时间查询', async () => {
    const path = '/api/v1/ops/home/promotions/targets'
    for (const time of [null, '2020-12-10T16:00:00.000Z']) {
      await promotions.targets(city, 'VENUE', '机器人', time)
      expect(http.get).toHaveBeenLastCalledWith(path, {cityCode:city,type:'VENUE',q:'机器人',at:undefined})
    }
    await promotions.targets(city, 'VENUE', '机器人', '2090-12-10T16:00:00.000Z')
    expect(http.get).toHaveBeenLastCalledWith(path, {cityCode:city,type:'VENUE',q:'机器人',at:'2090-12-10T16:00:00.000Z'})
  })
  it('切换排期不清空选中对象，较晚到达的旧搜索结果也不会覆盖新结果', async () => {
    let finishOld!: (response: {items: TargetOption[]}) => void
    const newTime = '2090-12-11T00:00:00Z'
    const revised = { ...venue, detail: '新排期有场次' }
    http.get.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
      .mockResolvedValueOnce({items: [revised]})
    const wrapper = mount(PromotionTargetPicker, {
      props: { city, type: 'VENUE', selected: venue, startsAt: null },
      global: { stubs: { ElSelect: { template: '<div><slot /></div>' }, ElOption: {template:'<div><slot /></div>'},
        ElFormItem: {template:'<div><slot /></div>'}, ElButton:true, MediaPreview:true } },
    })
    await wrapper.setProps({ startsAt: newTime })
    await flushPromises()
    expect(wrapper.text()).toContain('新排期有场次')
    expect(wrapper.emitted('resolved')).toEqual([[revised]])
    finishOld({items: [{ ...venue, detail: '旧排期' }]})
    await flushPromises()
    expect(wrapper.text()).not.toContain('旧排期')
    expect(wrapper.emitted('choose')).toBeUndefined()
    expect(wrapper.emitted('changeType')).toBeUndefined()
    wrapper.unmount()
  })
})
