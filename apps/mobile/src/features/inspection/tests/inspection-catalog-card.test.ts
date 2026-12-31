import { compileScript, parse } from '@vue/compiler-sfc'
import {
  createRenderer,
  defineComponent,
  h,
  type App,
  type Component,
} from '@vue/runtime-core'
import * as VueRuntime from '@vue/runtime-core'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'

import * as catalogModel from '../presentation/catalog/model/inspection-catalog'
import type { InspectionCatalogService } from '../presentation/catalog/model/inspection-catalog'
import cardSource from '../presentation/catalog/components/InspectionServiceCard.vue?raw'
import filterSheetSource from '../presentation/catalog/components/CatalogFilterSheet.vue?raw'
import headerSource from '../presentation/catalog/components/CatalogHeader.vue?raw'
import pagesJson from '../../../pages.json'

interface HostNode {
  type: string
  props: Record<string, unknown>
  children: HostNode[]
  parent: HostNode | null
  text: string
}

const UniIconsMock = defineComponent({
  name: 'UniIconsMock',
  props: { type: String, size: [String, Number], color: String },
  setup(props) {
    return () => h('uni-icons-mock', { ...props })
  },
})

function compileCard(): Component {
  const parsed = parse(cardSource, { filename: 'InspectionServiceCard.vue' })
  if (parsed.errors.length > 0) {
    throw new Error(`SFC parse failed: ${String(parsed.errors[0])}`)
  }
  const compiled = compileScript(parsed.descriptor, {
    id: 'inspection-service-card-test',
    inlineTemplate: true,
    templateOptions: {
      compilerOptions: {
        isCustomElement: (tag) => tag === tag.toLocaleLowerCase(),
      },
    },
  })
  const output = transpileModule(compiled.content, {
    compilerOptions: {
      esModuleInterop: true,
      module: ModuleKind.CommonJS,
      target: ScriptTarget.ES2020,
    },
  }).outputText
  const testModule: { exports: { default?: Component } } = { exports: {} }
  const testRequire = (request: string): unknown => {
    if (request === 'vue') return { ...VueRuntime, withModifiers: (handler: unknown) => handler }
    if (request === '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue') return UniIconsMock
    if (request === '../model/inspection-catalog') return catalogModel
    throw new Error(`Unexpected SFC dependency: ${request}`)
  }
  new Function('require', 'module', 'exports', output)(testRequire, testModule, testModule.exports)
  if (!testModule.exports.default) throw new Error('Compiled SFC did not export a component')
  return testModule.exports.default
}

const InspectionServiceCard = compileCard()

function createHostNode(type: string, text = ''): HostNode {
  return { type, props: {}, children: [], parent: null, text }
}

const renderer = createRenderer<HostNode, HostNode>({
  patchProp(element, key, _previous, next) {
    if (next == null) delete element.props[key]
    else element.props[key] = next
  },
  insert(child, parent, anchor) {
    if (child.parent) {
      const index = child.parent.children.indexOf(child)
      if (index >= 0) child.parent.children.splice(index, 1)
    }
    child.parent = parent
    const anchorIndex = anchor ? parent.children.indexOf(anchor) : -1
    if (anchorIndex >= 0) parent.children.splice(anchorIndex, 0, child)
    else parent.children.push(child)
  },
  remove(child) {
    if (!child.parent) return
    const index = child.parent.children.indexOf(child)
    if (index >= 0) child.parent.children.splice(index, 1)
    child.parent = null
  },
  createElement: (type) => createHostNode(type),
  createText: (text) => createHostNode('#text', text),
  createComment: () => createHostNode('#comment'),
  setText(node, text) {
    node.text = text
  },
  setElementText(element, text) {
    element.children = []
    element.text = text
  },
  parentNode: (node) => node.parent,
  nextSibling(node) {
    if (!node.parent) return null
    return node.parent.children[node.parent.children.indexOf(node) + 1] ?? null
  },
  querySelector: () => null,
  setScopeId(element, id) {
    element.props[id] = ''
  },
  insertStaticContent(content, parent, anchor) {
    const node = createHostNode('#static', content)
    node.parent = parent
    const anchorIndex = anchor ? parent.children.indexOf(anchor) : -1
    if (anchorIndex >= 0) parent.children.splice(anchorIndex, 0, node)
    else parent.children.push(node)
    return [node, node]
  },
})

const mountedApps: App[] = []
afterEach(() => {
  mountedApps.splice(0).forEach((app) => app.unmount())
})

function descendants(node: HostNode): HostNode[] {
  return node.children.flatMap((child) => [child, ...descendants(child)])
}

function textOf(node: HostNode): string {
  return `${node.text}${node.children.map(textOf).join('')}`
}

function hasClass(node: HostNode, className: string): boolean {
  return String(node.props.class ?? '').split(/\s+/).includes(className)
}

function renderCard(overrides: Partial<InspectionCatalogService> = {}): HostNode {
  const service: InspectionCatalogService = {
    id: 'power-001',
    category: 'TRANSMISSION',
    categoryLabel: '输电',
    title: '输电线路无人机巡检',
    description: '杆塔精细巡检 · 导线通道检测',
    tags: ['高精度建模', '巡检报告'],
    imageUrl: '/static/images/inspection/service-power-line.webp',
    price: { mode: 'STARTING_PRICE', amountFen: 69900, unitLabel: '公里起' },
    ...overrides,
  }
  const root = createHostNode('root')
  const app = renderer.createApp(defineComponent({
    setup() {
      return () => h(InspectionServiceCard, { service })
    },
  }))
  app.mount(root)
  mountedApps.push(app)
  return root
}

function priceNoteNodes(root: HostNode): HostNode[] {
  return descendants(root).filter((node) => hasClass(node, 'inspection-card__price-note'))
}

describe('M02 service card price note (T04)', () => {
  it('shows the server price note on the line under the price', () => {
    const root = renderCard({ priceNote: '含现场巡检和报告' })

    const notes = priceNoteNodes(root)
    expect(notes).toHaveLength(1)
    expect(textOf(notes[0]).trim()).toBe('含现场巡检和报告')
    expect(textOf(root)).toContain('¥699')
  })

  it('renders no note element at all when the service has none', () => {
    const root = renderCard()

    expect(priceNoteNodes(root)).toHaveLength(0)
    expect(textOf(root)).toContain('¥699')
  })

  it('shows the server wording for project-quote services next to 按项目报价', () => {
    const root = renderCard({
      price: { mode: 'PROJECT_QUOTE' },
      priceNote: '方案确认后定价',
    })

    expect(textOf(root)).toContain('按项目报价')
    expect(textOf(priceNoteNodes(root)[0]).trim()).toBe('方案确认后定价')
  })
})

describe('M02 header copy (T04)', () => {
  it('titles the list 巡检服务 and prioritises drone inspection in the V2 search placeholder', () => {
    expect(headerSource).toContain('title="巡检服务"')
    expect(headerSource).not.toContain('电力巡检')
    expect(headerSource).toContain('placeholder="搜索无人机巡检、场景或关键词"')
  })

  it('keeps the pages.json catalog title in step with the header', () => {
    const catalog = (pagesJson as { pages: Array<{ path: string; style?: { navigationBarTitleText?: string } }> })
      .pages.find((page) => page.path === 'pages/service/inspection/catalog')
    expect(catalog?.style?.navigationBarTitleText).toBe('巡检服务')
  })
})

describe('M02 filter sheet layout and interaction', () => {
  function compileFilterSheet(): Component {
    const parsed = parse(filterSheetSource, { filename: 'CatalogFilterSheet.vue' })
    if (parsed.errors.length > 0) {
      throw new Error(`SFC parse failed: ${String(parsed.errors[0])}`)
    }
    const compiled = compileScript(parsed.descriptor, {
      id: 'catalog-filter-sheet-test',
      inlineTemplate: true,
      templateOptions: {
        compilerOptions: {
          isCustomElement: (tag) => tag === tag.toLocaleLowerCase(),
        },
      },
    })
    const output = transpileModule(compiled.content, {
      compilerOptions: {
        esModuleInterop: true,
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2020,
      },
    }).outputText
    const testModule: { exports: { default?: Component } } = { exports: {} }
    const LineIconMock = defineComponent({
      name: 'LineIconMock',
      props: { name: String, size: Number, color: String, strokeWidth: Number },
      setup(props) {
        return () => h('line-icon-mock', { ...props })
      },
    })
    const testRequire = (request: string): unknown => {
      if (request === 'vue') return { ...VueRuntime, withModifiers: (handler: unknown) => handler }
      if (request === '@/shared/ui/LineIcon.vue') return LineIconMock
      throw new Error(`Unexpected SFC dependency: ${request}`)
    }
    new Function('require', 'module', 'exports', output)(testRequire, testModule, testModule.exports)
    if (!testModule.exports.default) throw new Error('Compiled SFC did not export a component')
    return testModule.exports.default
  }

  const CatalogFilterSheet = compileFilterSheet()

  it('resets uni-button default auto margins and fills 3-column grid tracks', () => {
    expect(filterSheetSource).toMatch(/button\s*\{[^}]*margin:\s*0;/)
    expect(filterSheetSource).toMatch(/\.catalog-sheet__option\s*\{[^}]*width:\s*100%;/)
  })

  it('updates draft options on tap, resets draft immediately on 重置, and emits apply', async () => {
    const applied: catalogModel.CatalogFilterValue[] = []
    let resetCount = 0
    const root = createHostNode('root')
    const app = renderer.createApp(defineComponent({
      setup() {
        return () => h(CatalogFilterSheet, {
          modelValue: catalogModel.DEFAULT_CATALOG_FILTERS,
          methods: [
            { code: 'UAV', label: '无人机' },
            { code: 'ROBOT', label: '智能设备' },
          ],
          showReport: true,
          onApply: (value: catalogModel.CatalogFilterValue) => applied.push(value),
          onReset: () => {
            resetCount += 1
          },
        })
      },
    }))
    app.mount(root)
    mountedApps.push(app)

    const byTestId = (id: string): HostNode | undefined =>
      descendants(root).find((node) => node.props['data-testid'] === id)

    ;(byTestId('catalog-filter-method-robot')?.props.onClick as () => void)()
    ;(byTestId('catalog-filter-price-project_quote')?.props.onClick as () => void)()
    ;(byTestId('catalog-filter-report')?.props.onClick as () => void)()
    await VueRuntime.nextTick()

    expect(byTestId('catalog-filter-method-robot')?.props['aria-pressed']).toBe('true')
    expect(byTestId('catalog-filter-price-project_quote')?.props['aria-pressed']).toBe('true')
    expect(byTestId('catalog-filter-report')?.props['aria-pressed']).toBe('true')

    ;(byTestId('catalog-filter-reset')?.props.onClick as () => void)()
    await VueRuntime.nextTick()

    expect(resetCount).toBe(1)
    expect(byTestId('catalog-filter-method-all')?.props['aria-pressed']).toBe('true')
    expect(byTestId('catalog-filter-price-all')?.props['aria-pressed']).toBe('true')
    expect(byTestId('catalog-filter-report')?.props['aria-pressed']).toBe('false')

    ;(byTestId('catalog-filter-method-uav')?.props.onClick as () => void)()
    ;(byTestId('catalog-filter-apply')?.props.onClick as () => void)()

    expect(applied).toEqual([
      { method: 'UAV', priceMode: 'ALL', includesReport: false },
    ])
  })
})
