import { mount, flushPromises } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CarouselPreview from './CarouselPreview.vue'
import PromotionOrder from './PromotionOrder.vue'
import PromotionTargetPicker from './PromotionTargetPicker.vue'
import {
  beijingInput, beijingInstant, blankPromotion, displayTitle, formProblems,
  liveSlides, pinChange, promotions, selectTarget, stateLabel, type Promotion, type TargetOption,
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
  it('快捷置顶仅使用无待发布修改的展示版，清除排期且不改原记录', () => {
    const row = existing()
    const live = { ...row.live!, endsAt: '2030-12-11T06:00:00Z' }
    const pinned = pinChange({ ...row, live })
    expect(pinned).toEqual({ ...live, pinned: true, startsAt: null, endsAt: null })
    expect(live.endsAt).toBeTruthy()
    expect(pinChange({ ...row, live: pinned })).toEqual({ ...pinned, pinned: false })
    for (const unavailable of [{ hasDraft: true }, { live: null }, { issue: '已下架' }, { state: 'SCHEDULED' as const }]) {
      expect(pinChange({ ...row, ...unavailable })).toBeNull()
    }
  })
  it('首页预览只取有效展示版，置顶在前，其余保留播放顺序，忽略未发布的草稿', () => {
    const row = existing()
    const slides = liveSlides([
      { ...row, hasDraft: true, draft: { ...row.draft, pinned: true, title: '待发布' } },
      { ...row, id: 'issue', issue: '已下架' }, { ...row, id: 'later', state: 'SCHEDULED' },
      { ...row, id: 'first', live: { ...row.live!, pinned: true } }, { ...row, id: 'last' },
    ])
    expect(slides.map(item => item.id)).toEqual(['first', row.id, 'last'])
    expect(slides[1]!.live.title).toBe(product.name)
  })
  it('手机预览按城市开通情况展示新版频道、扫码入口和轮播位置', async () => {
    http.get.mockResolvedValue({ provinces: [{ code: '370000', name: '山东省', cities: [
      { code: '370500', name: '东营市', serviceStatus: 'OPEN' },
      { code: city, name: '济南市', serviceStatus: 'PREPARING' },
    ] }] })
    const wrapper = mount(CarouselPreview, {
      props: { content: complete(), city: '370500', cityName: '东营市', index: 1, count: 3 },
      global: { plugins: [ElementPlus] },
    })
    try {
      await flushPromises()
      expect(wrapper.get('.home-header__city-name').text()).toBe('东营')
      expect(wrapper.findAll('.home-header__channel').map(el => el.text())).toEqual(['推荐', '专业服务', '赛事研学'])
      expect(wrapper.find('.home-header__scan').exists()).toBe(true)
      expect(wrapper.findAll('.position span').map(el => el.classes().includes('current'))).toEqual([false, true, false])
      await wrapper.setProps({ city, cityName: '济南市', count: 1, index: 0 })
      expect(wrapper.get('.home-header__channel-track').text()).toBe('推荐')
      expect(wrapper.get('.home-header__entry-text').text()).toBe('搜索全国发货商品')
      expect(wrapper.get('.city-closed__summary').text()).toContain('济南城市站筹备中 · 可选全国发货商品')
      expect(wrapper.find('.position').exists()).toBe(false)
    } finally { wrapper.unmount() }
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

describe('播放顺序弹窗（支持全部城市下直接打开并切换城市）', () => {
  const stubs = {
    ElDialog: { props: ['title'], template: '<div class="dialog-stub"><h2>{{ title }}</h2><slot /><slot name="footer" /></div>' },
    CityPicker: { props: ['modelValue'], template: '<input class="city-picker-stub" :value="modelValue" />' },
    MediaPreview: true,
  }

  it('置顶项在第一张且不能移动，保存其他轮播顺序时保留它取消置顶后的位置', async () => {
    const row = existing()
    const pinned = { ...row, id: 'pin', live: { ...row.live!, pinned: true } }
    http.get.mockResolvedValue({ items: [row, pinned, { ...row, id: 'last' }] })
    const wrapper = mount(PromotionOrder, { props: { city }, global: { plugins: [ElementPlus], stubs } })
    try {
      await flushPromises()
      const items = wrapper.findAll('ol li')
      expect(items[0]!.text()).toContain('已置顶')
      expect(items[0]!.attributes('draggable')).toBe('false')
      expect(items[0]!.find('.order-buttons').exists()).toBe(false)
      expect(items[1]!.get('.order-buttons button').attributes('disabled')).toBeDefined()
      await items[2]!.get('.order-buttons button').trigger('click')
      await wrapper.findAll('button').find(b => b.text().includes('保存顺序'))!.trigger('click')
      await flushPromises()
      expect(http.put).toHaveBeenCalledWith('/api/v1/ops/home/promotions/370100/order', {
        items: ['last', 'pin', row.id].map(id => ({ id, version: row.version })),
      })
    } finally { wrapper.unmount() }
  })

  it('未选筛选城市但列表已有城市时，默认载入首个城市轮播并支持快捷切城与保存顺序', async () => {
    const first = existing()
    const second: Promotion = { ...existing(), id: 'slide-2', version: 3, draft: { ...first.draft, title: '岩石体验馆' }, live: { ...first.draft, title: '岩石体验馆' } }
    const dongyingSlide: Promotion = { ...existing(), cityCode: '370500', id: 'dy-1', version: 2 }

    http.get.mockImplementation((url: string) => {
      if (url === '/api/v1/ops/home/promotions/370100/order') return Promise.resolve({ items: [first, second] })
      if (url === '/api/v1/ops/home/promotions/370500/order') return Promise.resolve({ items: [dongyingSlide] })
      return Promise.resolve({ provinces: [] })
    })
    http.put.mockResolvedValue(undefined)

    const wrapper = mount(PromotionOrder, {
      props: {
        city: '',
        cityName: '',
        suggestedCities: [
          { code: '370100', name: '济南市' },
          { code: '370500', name: '东营市' },
        ],
      },
      global: { plugins: [ElementPlus], stubs },
    })

    try {
      await flushPromises()
      expect(http.get).toHaveBeenCalledWith('/api/v1/ops/home/promotions/370100/order')
      expect(wrapper.get('h2').text()).toBe('济南市 · 播放顺序')
      expect(wrapper.findAll('ol li')).toHaveLength(2)

      // 点击快捷城市标签切换到东营市
      const tags = wrapper.findAll('.order-city-tag')
      expect(tags).toHaveLength(2)
      await tags[1]!.trigger('click')
      await flushPromises()
      expect(http.get).toHaveBeenCalledWith('/api/v1/ops/home/promotions/370500/order')
      expect(wrapper.get('h2').text()).toBe('东营市 · 播放顺序')
      expect(wrapper.findAll('ol li')).toHaveLength(1)

      // 切回济南市并调整顺序后保存
      await tags[0]!.trigger('click')
      await flushPromises()
      const moveDownBtn = wrapper.findAll('ol li')[0]!.findAll('button').find(b => b.text() === '下移')!
      await moveDownBtn.trigger('click')
      const saveBtn = wrapper.findAll('button').find(b => b.text().includes('保存顺序'))!
      await saveBtn.trigger('click')
      await flushPromises()

      expect(http.put).toHaveBeenCalledWith('/api/v1/ops/home/promotions/370100/order', {
        items: [{ id: 'slide-2', version: 3 }, { id: 'slide-1', version: 7 }],
      })
      expect(wrapper.emitted('saved')).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('无任何候选城市时提示先选择城市，不发起空城市接口请求', async () => {
    const wrapper = mount(PromotionOrder, {
      props: { city: '', cityName: '', suggestedCities: [] },
      global: { plugins: [ElementPlus], stubs },
    })
    try {
      await flushPromises()
      expect(http.get).not.toHaveBeenCalledWith('/api/v1/ops/home/promotions//order')
      expect(wrapper.text()).toContain('请先在上方选择一个城市')
    } finally {
      wrapper.unmount()
    }
  })
})

it('置顶轮播只允许立即长期展示，普通轮播仍可排期', () => {
  const content = { ...complete(), pinned: true }
  expect(formProblems(city, content, 'PUBLISH')).toEqual({})
  const timed = { ...content, startsAt: '2032-01-01T00:00:00Z' }
  expect(formProblems(city, timed, 'PUBLISH').schedule).toContain('如需设置时间，请先取消置顶')
  expect(formProblems(city, { ...timed, pinned: false }, 'PUBLISH')).toEqual({})
  expect(selectTarget(content, product, 'VENUE', venue).pinned).toBe(true)
})
