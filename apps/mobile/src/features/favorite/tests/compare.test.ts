import { describe, expect, it } from 'vitest'

import type { MallOffer, MallProductDetail } from '../../mall/domain/mall'
import { loadCompareProducts } from '../application/compare-load'
import { MAX_COMPARE_ITEMS, createCompareSelection, type ComparePick } from '../application/compare-selection'
import { COMPARE_MISSING, buildCompareTable, formatComparePrice, visibleCompareRows } from '../application/compare-table'

function memory(initial: unknown = null) {
  let stored: unknown = initial
  return {
    read: () => stored,
    write: (value: ComparePick[]) => { stored = value },
    get stored() { return stored },
  }
}

const robot = (productId: string): ComparePick => ({ productId, category: 'ROBOT' })

describe('compare selection', () => {
  it('keeps at most three products of one category and stores them', () => {
    const storage = memory()
    const selection = createCompareSelection(storage)

    expect(selection.toggle(robot('kit'))).toBe('ADDED')
    expect(selection.toggle(robot('arm'))).toBe('ADDED')
    expect(selection.blockedReason({ productId: 'drone', category: 'DRONE' })).toBe('OTHER_CATEGORY')
    expect(selection.toggle({ productId: 'drone', category: 'DRONE' })).toBe('OTHER_CATEGORY')
    expect(selection.toggle(robot('dog'))).toBe('ADDED')
    expect(selection.toggle(robot('car'))).toBe('FULL')
    expect(selection.picks).toHaveLength(MAX_COMPARE_ITEMS)
    expect(selection.blockedReason(robot('kit'))).toBeNull()
    expect(selection.toggle(robot('kit'))).toBe('REMOVED')
    expect(selection.isPicked('kit')).toBe(false)
    expect(storage.stored).toEqual([robot('arm'), robot('dog')])

    selection.clear()
    expect(selection.toggle({ productId: 'drone', category: 'DRONE' })).toBe('ADDED')
  })

  it('reads back only a clean selection from storage', () => {
    const selection = createCompareSelection(memory([
      robot('kit'), robot('kit'), { productId: 'x', category: 'SHOES' }, { productId: 'd', category: 'DRONE' },
      robot('arm'), robot('dog'), robot('car'), 'junk',
    ]))
    expect(selection.picks.map((pick) => pick.productId)).toEqual(['kit', 'arm', 'dog'])
    expect(createCompareSelection(memory('broken')).picks).toEqual([])
  })
})

function offer(merchantId: string, kind: MallOffer['merchantKind'], amountMinor: number | null, extra: Partial<MallOffer> = {}): MallOffer {
  return {
    offerId: `${merchantId}-${amountMinor}`,
    skuId: 'sku',
    skuName: '标准套装',
    merchantId,
    merchantName: merchantId,
    merchantKind: kind,
    amountMinor,
    unit: 'ITEM',
    deliveryNote: null,
    shippingNote: null,
    fulfilledFrom: null,
    onlinePayment: true,
    stockQuantity: null,
    invoiceIssuer: null,
    aftersaleParty: null,
    ...extra,
  }
}

function product(productId: string, overrides: Partial<MallProductDetail>): MallProductDetail {
  return {
    productId,
    category: 'ROBOT',
    name: productId,
    summary: null,
    coverImage: null,
    saleMode: 'BUY',
    experienceBadge: null,
    offers: [],
    specs: [],
    packItems: [],
    sellingPoints: [],
    skus: [],
    gallery: [],
    introBlocks: [],
    noReasonReturn: false,
    ...overrides,
  }
}

const kit = product('kit', {
  name: '编程机器人探索套装',
  experienceBadge: 'ONLINE_EXPERIENCE',
  offers: [offer('f1', 'FACTORY_DIRECT', 129_900, { fulfilledFrom: '东营仓' }), offer('d1', 'AUTHORIZED_DEALER', 139_900), offer('d2', 'AUTHORIZED_DEALER', 135_000)],
  specs: [{ label: '适用年龄', value: '8 岁以上' }, { label: '编程方式', value: '图形化 / Python' }],
})
const arm = product('arm', {
  name: '桌面六轴机械臂 教学版',
  offers: [offer('f2', 'FACTORY_DIRECT', 980_000), offer('l1', 'LOCAL_STORE', 980_000)],
  specs: [{ label: '编程方式', value: '图形化 / Python / ROS' }, { label: '适用年龄', value: '8 岁以上' }, { label: '负载', value: '500 g' }],
})

describe('compare table (board MallCompare)', () => {
  it('lines the facts up row by row and marks the rows that differ', () => {
    const table = buildCompareTable([kit, arm])

    expect(table.columns).toEqual([
      { productId: 'kit', name: '编程机器人探索套装', price: '¥1,299 起' },
      { productId: 'arm', name: '桌面六轴机械臂 教学版', price: '¥9,800' },
    ])
    expect(table.rows.map((row) => [row.label, ...row.values, row.differs])).toEqual([
      ['在售商家', '3 家（厂家 1 · 经销 2）', '2 家（厂家 1 · 本地 1）', true],
      ['交易方式', '购买', '购买', false],
      ['体验方式', '可线上体验', COMPARE_MISSING, true],
      ['适用年龄', '8 岁以上', '8 岁以上', false],
      ['编程方式', '图形化 / Python', '图形化 / Python / ROS', true],
      ['负载', COMPARE_MISSING, '500 g', true],
      ['发货地', '东营仓', COMPARE_MISSING, true],
      ['发票', '由销售方开具', '由销售方开具', false],
    ])
    expect(visibleCompareRows(table, true).map((row) => row.label))
      .toEqual(['在售商家', '体验方式', '编程方式', '负载', '发货地'])
  })

  it('keeps model and brand, appends a separate unit once and honours comparable flags', () => {
    const table = buildCompareTable([
      product('a', { brand: '甲', model: 'M1', specs: [
        { label: '重量', value: '500', unit: 'g' }, { label: '备注', value: '展示用', comparable: false },
      ] }),
      product('b', { brand: '甲', model: 'M2', specs: [{ label: '重量', value: '0.5kg', unit: 'kg' }] }),
    ])
    expect(table.rows.find(row => row.label === '重量')).toMatchObject({ values: ['500g', '0.5kg'], differs: false })
    expect(table.rows.some(row => row.label === '备注')).toBe(false)
    expect(visibleCompareRows(table, true).map(row => row.label)).toEqual(['型号'])
  })

  it('compares explicit measurements without guessing units or hiding missing specifications', () => {
    const withSpecs = (id: string, weight: string, time: string, note: string) => product(id, {
      specs: [{ label: '重量', value: weight }, { label: '续航', value: time }, { label: '实测', value: note }],
    })
    const table = buildCompareTable([
      withSpecs('a', '0.5 kg', '1 小时', '约 1km'),
      withSpecs('b', '500克', '60 min', '1000m'),
    ])
    expect(table.rows.find(r => r.label === '重量')).toMatchObject({ values: ['0.5 kg', '500克'], differs: false })
    expect(visibleCompareRows(table, true).map(r => r.label)).toEqual(['实测'])
    const missing = buildCompareTable([withSpecs('a', '', '0', '123'), withSpecs('b', '0 kg', '0 s', '123 m')])
    expect(visibleCompareRows(missing, true).map(r => r.label)).toEqual(['重量', '续航', '实测'])
  })

  it('prices rentals from their day price and inquiries as 询价', () => {
    expect(formatComparePrice(product('dog', { saleMode: 'RENT', offers: [offer('r', 'LOCAL_STORE', 38_000, { unit: 'DAY' })] })))
      .toBe('¥380/天 起')
    expect(formatComparePrice(product('big', { saleMode: 'INQUIRY', offers: [offer('q', 'FACTORY_DIRECT', null)] }))).toBe('询价')
  })

  it('leaves out products the city no longer sells and fails on other errors', async () => {
    const notFound = Object.assign(new Error('gone'), { status: 404 })
    const result = await loadCompareProducts(['kit', 'gone', 'arm'], '370500', async (id) => {
      if (id === 'gone') throw notFound
      return id === 'kit' ? kit : arm
    })
    expect(result.products.map((item) => item.productId)).toEqual(['kit', 'arm'])
    expect(result.missing).toEqual(['gone'])
    await expect(loadCompareProducts(['kit'], '370500', async () => { throw Object.assign(new Error('down'), { status: 500 }) }))
      .rejects.toThrow('down')
  })
})
