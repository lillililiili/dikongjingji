import { specText } from '../../mall/application/product-selection'
import type { MallMerchantKind, MallProductDetail } from '../../mall/domain/mall'
import {
  MALL_BADGE_LABELS,
  formatMallAmount,
  formatMallUnit,
} from '../../mall/presentation/shared/mall-format'

// The comparison table of board MallCompare, built from the mall's own product details: one column
// per product, one row per fact. A fact a product does not have is “—”. Rows whose values are not
// all the same are marked, for the highlight and for 只看不同.

export const COMPARE_MISSING = '—'

export interface CompareColumn {
  productId: string
  name: string
  // “¥1,299 起”, “¥380/天 起” or “询价”
  price: string
}

export interface CompareRow {
  key: string
  label: string
  values: string[]
  differs: boolean
}

export interface CompareTable {
  columns: CompareColumn[]
  rows: CompareRow[]
}

// Short words for the seller counts (board: “3 家（厂家 1 · 经销 2）”).
const KIND_WORDS: Record<MallMerchantKind, string> = {
  FACTORY_DIRECT: '厂家',
  AUTHORIZED_DEALER: '经销',
  LOCAL_STORE: '本地',
}
const KIND_ORDER: readonly MallMerchantKind[] = ['FACTORY_DIRECT', 'AUTHORIZED_DEALER', 'LOCAL_STORE']

const SALE_MODE_WORDS = { BUY: '购买', RENT: '租赁', INQUIRY: '询价' } as const

export function formatComparePrice(product: MallProductDetail): string {
  const priced = product.offers.filter((offer) => offer.amountMinor !== null)
  if (priced.length === 0) return '询价'
  const lowest = priced.reduce((min, offer) => ((offer.amountMinor ?? 0) < (min.amountMinor ?? 0) ? offer : min))
  const several = new Set(product.offers.map((offer) => offer.amountMinor)).size > 1
  const from = several || product.saleMode === 'RENT' ? ' 起' : ''
  return `${formatMallAmount(lowest.amountMinor ?? 0)}${formatMallUnit(lowest.unit)}${from}`
}

function sellers(product: MallProductDetail): string {
  const kinds = new Map<string, MallMerchantKind>()
  for (const offer of product.offers) kinds.set(offer.merchantId, offer.merchantKind)
  if (kinds.size === 0) return COMPARE_MISSING
  const parts = KIND_ORDER
    .map((kind) => [kind, [...kinds.values()].filter((value) => value === kind).length] as const)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${KIND_WORDS[kind]} ${count}`)
  return `${kinds.size} 家（${parts.join(' · ')}）`
}

function fulfilledFrom(product: MallProductDetail): string {
  const places = [...new Set(product.offers.map((offer) => offer.fulfilledFrom?.trim()).filter((place): place is string => !!place))]
  return places.length ? places.join(' / ') : COMPARE_MISSING
}

// Only normalize explicit, single measurements for the difference filter. Range conditions,
// units outside this list and vendor descriptions remain verbatim in both views.
const scales = new Map<string, [string, number]>([
  ['mm', ['mm', 1]], ['毫米', ['mm', 1]], ['cm', ['mm', 10]], ['厘米', ['mm', 10]],
  ['m', ['mm', 1000]], ['米', ['mm', 1000]], ['km', ['mm', 1000000]], ['公里', ['mm', 1000000]],
  ['g', ['g', 1]], ['克', ['g', 1]], ['kg', ['g', 1000]], ['千克', ['g', 1000]], ['公斤', ['g', 1000]],
  ['s', ['s', 1]], ['秒', ['s', 1]], ['min', ['s', 60]], ['分钟', ['s', 60]],
  ['h', ['s', 3600]], ['小时', ['s', 3600]], ['Wh', ['Wh', 1]], ['kWh', ['Wh', 1000]],
  ['mAh', ['mAh', 1]], ['Ah', ['mAh', 1000]],
])
function measurement(value: string): string {
  const match = /^(\d{1,9}(?:\.\d{1,6})?)\s*([^\s\d]+)$/.exec(value)
  if (!match) return value
  const scale = scales.get(match[2])
  if (!scale) return value
  const [unit, factor] = scale
  const micro = Math.round(Number(match[1]) * 1e6) * factor
  return Number.isSafeInteger(micro) ? JSON.stringify([micro, unit]) : value
}
function row(key: string, label: string, values: string[]): CompareRow {
  const comparable = key.startsWith('spec:') ? values.map(measurement) : values
  return { key, label, values, differs: new Set(comparable).size > 1 }
}

export function buildCompareTable(products: readonly MallProductDetail[]): CompareTable {
  const columns = products.map((product) => ({
    productId: product.productId,
    name: product.name,
    price: formatComparePrice(product),
  }))
  const rows: CompareRow[] = [
    row('sellers', '在售商家', products.map(sellers)),
    row('saleMode', '交易方式', products.map((product) => SALE_MODE_WORDS[product.saleMode])),
    row('experience', '体验方式', products.map((product) =>
      product.experienceBadge ? MALL_BADGE_LABELS[product.experienceBadge] : COMPARE_MISSING)),
  ]
  // The parameters each merchant filled in, by label, in the order they first appear.
  for (const [key, label] of [['brand', '品牌'], ['model', '型号']] as const) {
    if (products.some(product => product[key])) {
      rows.push(row(key, label, products.map(product => product[key] ||
        specText(product.specs.find(s => s.label.trim() === label && s.comparable !== false)) || COMPARE_MISSING)))
    }
  }
  const labels: string[] = []
  for (const product of products) {
    for (const spec of product.specs) {
      const label = spec.label.trim()
      if (spec.comparable !== false && label && !labels.includes(label) && !rows.some(r => r.label === label)) labels.push(label)
    }
  }
  for (const label of labels) {
    rows.push(row(`spec:${label}`, label, products.map((product) =>
      specText(product.specs.find(spec => spec.comparable !== false && spec.label.trim() === label)) || COMPARE_MISSING)))
  }
  const from = products.map(fulfilledFrom)
  if (from.some((value) => value !== COMPARE_MISSING)) rows.push(row('fulfilledFrom', '发货地', from))
  // Every seller issues its own invoice (R5 #11): the same words for all, as on the board.
  rows.push(row('invoice', '发票', products.map(() => '由销售方开具')))
  return { columns, rows }
}

export function visibleCompareRows(table: CompareTable, onlyDifferent: boolean): CompareRow[] {
  return onlyDifferent ? table.rows.filter((entry) => entry.differs) : table.rows
}
