import { compileScript, parse } from '@vue/compiler-sfc'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { expect, it, vi } from 'vitest'
import * as Vue from 'vue'
import source from '../presentation/ShopComparePicker.vue?raw'
import { MAX_COMPARE_ITEMS } from '../application/compare-selection'

const { descriptor } = parse(source, { filename: 'ShopComparePicker.vue' })
const script = compileScript(descriptor, { id: 'compare-picker' })
const js = transpileModule(script.content, {
  compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
}).outputText
const drone = { productId: 'a', category: 'DRONE' }
const robot = { productId: 'b', category: 'ROBOT' }
const other = { productId: 'c', category: 'DRONE' }
type Card = typeof drone
interface Picker {
  choices: Vue.ComputedRef<Card[]>
  picks: Vue.ComputedRef<string[]>
  toggle: (item: Card) => void
  apply: () => void
}

async function mount(props: object) {
  const api = {
    loadProducts: vi.fn(async (_query: object) => ({ items: [drone, robot, other, drone], hasMore: false })),
    loadProduct: vi.fn().mockResolvedValue(drone),
  }
  let mounted: () => void = () => undefined
  const modules: Record<string, unknown> = {
    vue: { ...Vue, onMounted: (fn: () => void) => { mounted = fn } },
    '../application/compare-selection': { MAX_COMPARE_ITEMS },
    '@/features/mall/data/mall-api-client': { mallApi: api },
    '@/features/mall/presentation/shared/mall-format': { MALL_CATEGORY_LABELS: {} },
  }
  const mod = { exports: {} as { default: { setup: (props: object, ctx: object) => Picker } } }
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => modules[id])
  const emit = vi.fn()
  const picker = mod.exports.default.setup({ cityCode: '370500', ...props }, { emit, expose: () => undefined })
  mounted()
  await vi.waitFor(() => expect(picker.choices.value.length).toBeGreaterThan(1))
  return { picker, emit, api }
}

it('opens an empty shelf, narrows to the first category, and applies only matching IDs', async () => {
  const { picker, api, emit } = await mount({ nationwide: true })
  expect(api.loadProducts.mock.calls[0]?.[0]).toMatchObject({ category: null, shelf: 'NATIONWIDE' })
  expect(picker.choices.value).toEqual([drone, robot, other])
  picker.toggle(drone)
  await vi.waitFor(() => expect(picker.choices.value).toEqual([drone, other]))
  picker.toggle(robot)
  picker.apply()
  expect(emit).not.toHaveBeenCalled()
  picker.toggle(other)
  picker.apply()
  expect(emit).toHaveBeenCalledWith('apply', ['a', 'c'], [drone, other])
})

it('recovers a stored selection and allows a new category after removing the last pick', async () => {
  const { picker, api } = await mount({ seed: drone })
  expect(api.loadProduct).toHaveBeenCalledWith('a', '370500')
  expect(picker.picks.value).toEqual(['a'])
  picker.toggle(drone)
  await vi.waitFor(() => expect(picker.choices.value).toContainEqual(robot))
})

it('starts the product detail comparison with the current product and avoids loading it twice', async () => {
  const { picker, api } = await mount({ products: [drone] })
  expect(api.loadProduct).not.toHaveBeenCalled()
  expect(picker.choices.value).toEqual([drone, other])
})
