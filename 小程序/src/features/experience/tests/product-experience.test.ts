import { describe, expect, it, vi } from 'vitest'

import {
  loadProductExperienceView,
  productExperienceVenueDevicesUrl,
  resolveProductExperienceTarget,
  toProductExperienceView,
} from '../application/product-experience'
import { createExperienceApi } from '../data/experience-api'
import type { ProductExperiences } from '../domain/experience'

import mallProductPageSource from '../../mall/presentation/product/MallProductPage.vue?raw'

const KIT = 'c2000000-0000-4000-8000-000000000101'
const VENUE = 'b2000000-0000-4000-8000-000000000001'
const CAMP = 'b2000000-0000-4000-8000-000000000002'
const DEMO = 'b1000000-0000-4000-8000-000000000003'

function data(overrides: Partial<ProductExperiences> = {}): ProductExperiences {
  return {
    productId: KIT,
    experiences: [
      { experienceId: DEMO, type: 'RECORDED_DEMO', title: '3 分钟看懂编程机器人', summary: null },
      { experienceId: 'b1000000-0000-4000-8000-000000000004', type: 'SOFTWARE_TRIAL', title: '图形化编程软件试用', summary: null },
    ],
    venues: [{ venueId: VENUE, name: '东营低空与机器人体验馆', deviceName: '编程机器人探索套装' }],
    ...overrides,
  }
}

describe('product experience API (1.2.0)', () => {
  it('reads by product and city and keeps known types and one row per venue', async () => {
    const request = vi.fn().mockResolvedValue({
      productId: KIT,
      experiences: [
        { experienceId: DEMO, type: 'RECORDED_DEMO', title: '编程机器人演示', summary: ' ' },
        { experienceId: 'x', type: 'GAME', title: '不认识的类型', summary: null },
      ],
      venues: [
        { venueId: VENUE, name: '东营低空与机器人体验馆', deviceName: '编程机器人探索套装' },
        { venueId: VENUE, name: '东营低空与机器人体验馆', deviceName: '编程机器人探索套装' },
      ],
    })

    const loaded = await createExperienceApi({ request }).loadProductExperiences(KIT, '370500')

    expect(request.mock.calls[0][0]).toEqual({
      method: 'GET',
      url: `/api/v1/experience/product-experiences?productId=${KIT}&cityCode=370500`,
    })
    expect(loaded.experiences).toEqual([
      { experienceId: DEMO, type: 'RECORDED_DEMO', title: '编程机器人演示', summary: null },
    ])
    expect(loaded.venues).toHaveLength(1)
  })
})

describe('商品详情的演示与到馆入口', () => {
  it('offers the linked video first and identifies the bookable venue', () => {
    const view = toProductExperienceView(data())

    expect(view?.pills.map((pill) => [pill.way, pill.label, pill.targets])).toEqual([
      ['RECORDED_DEMO', '看演示', [{ targetId: DEMO, title: '3 分钟看懂编程机器人', meta: null }]],
      ['VENUE', '预约到馆', [{ targetId: VENUE, title: '东营低空与机器人体验馆', meta: '编程机器人探索套装' }]],
    ])
    expect(view?.venueNote).toBe('东营低空与机器人体验馆有这款设备')
    expect(view?.venueId).toBe(VENUE)
  })

  it('preserves all playable demos and venues in service order', () => {
    const rental = toProductExperienceView(data({
      experiences: [
        { experienceId: DEMO, type: 'RECORDED_DEMO', title: '巡检机器狗演示', summary: null },
        { experienceId: 'second', type: 'RECORDED_DEMO', title: '户外演示', summary: '越障' },
      ],
      venues: [
        { venueId: VENUE, name: '东营低空与机器人体验馆', deviceName: '巡检机器狗' },
        { venueId: CAMP, name: '黄河口户外飞行营地', deviceName: '巡检机器狗' },
      ],
    }))
    expect(rental?.pills.map((pill) => pill.targets.map(target => target.targetId))).toEqual([[DEMO, 'second'], [VENUE, CAMP]])
    expect(rental?.venueNote).toBe('东营低空与机器人体验馆等 2 处有这款设备')

    const online = toProductExperienceView(data({ venues: [] }))
    expect(online?.pills.map((pill) => pill.way)).toEqual(['RECORDED_DEMO'])
    expect(online?.venueNote).toBeNull()
    expect(online && productExperienceVenueDevicesUrl(online, '370500')).toBeNull()
  })

  it('is hidden without a link, or with only trials that get no pill', () => {
    expect(toProductExperienceView(data({ experiences: [], venues: [] }))).toBeNull()
    expect(toProductExperienceView(data({
      experiences: [{ experienceId: 'c', type: 'COURSE_TRIAL', title: '试听', summary: null }],
      venues: [],
    }))).toBeNull()
  })

  it('opens the venue and the recorded demo', () => {
    const view = toProductExperienceView(data())!

    expect(resolveProductExperienceTarget('VENUE', VENUE, '370500', true)).toEqual({
      kind: 'NAVIGATE',
      url: `/pages/venue/detail?venueId=${VENUE}&cityCode=370500`,
    })
    expect(resolveProductExperienceTarget('RECORDED_DEMO', DEMO, '370500', true))
      .toEqual({ kind: 'NAVIGATE', url: `/pages/experience/recorded?experienceId=${DEMO}` })
    expect(resolveProductExperienceTarget('RECORDED_DEMO', DEMO, '370500', false)).toEqual({ kind: 'NONE' })
    expect(productExperienceVenueDevicesUrl(view, '370500'))
      .toBe(`/pages/venue/devices?venueId=${VENUE}&cityCode=370500`)
  })

  it('hides the block when the read fails or there is nothing to ask for', async () => {
    const failing = { loadProductExperiences: vi.fn().mockRejectedValue(new Error('offline')) }
    expect(await loadProductExperienceView(failing, KIT, '370500')).toBeNull()

    const api = { loadProductExperiences: vi.fn().mockResolvedValue(data()) }
    expect(await loadProductExperienceView(api, '', '370500')).toBeNull()
    expect(api.loadProductExperiences).not.toHaveBeenCalled()
    expect((await loadProductExperienceView(api, KIT, '370500'))?.pills).toHaveLength(2)
  })
})

describe('product page placement', () => {
  it('puts 先体验 under the price card and 相关内容 after the folds, each behind its module flag', () => {
    const template = mallProductPageSource.slice(mallProductPageSource.indexOf('<template>'))
    const lead = template.indexOf('mall-product__card--lead')
    const tryFirst = template.indexOf('<ProductTryFirst')
    const terms = template.indexOf('mall-product__card--terms')
    const merchants = template.indexOf('选择在售商家')
    const folds = template.indexOf('mall-product__card--folds')
    const related = template.indexOf('<ContentRelatedBlock')
    const bar = template.indexOf('mall-product__actions')

    expect(lead).toBeGreaterThan(0)
    expect(tryFirst).toBeGreaterThan(lead)
    expect(tryFirst).toBeLessThan(terms)
    expect(tryFirst).toBeLessThan(merchants)
    expect(related).toBeGreaterThan(folds)
    expect(related).toBeLessThan(bar)
    expect(template.indexOf('data-testid="mall-product-try-first"')).toBeGreaterThan(bar)
    expect(mallProductPageSource).toContain('if (EXPERIENCE_PREVIEW_ENABLED)')
    expect(mallProductPageSource).toContain('if (CONTENT_PREVIEW_ENABLED)')
  })
})
