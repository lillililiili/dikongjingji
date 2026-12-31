import { compileScript, parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

import { useCurrentCityStore } from '../../../shared/city/state/current-city'
import * as pagedList from '../../../shared/list/paged-list-loader'
import * as catalog from '../presentation/catalog/model/inspection-catalog'
import * as portalNavigation from '../application/portal/build-portal-navigation'
import * as portalContent from '../application/portal/resolve-portal-content'
import portalPageSource from '../presentation/portal/pages/InspectionPortalPage.vue?raw'

interface PortalBindings {
  openService(serviceId: string): void
}

const CITY = { code: '370500', name: '东营市', provinceCode: '370000' }

function mountPortalPage(searchServices = vi.fn(async () => catalog.EMPTY_CATALOG_CONTENT)): PortalBindings {
  const filename = 'InspectionPortalPage.vue'
  const compiled = compileScript(parse(portalPageSource, { filename }).descriptor, {
    id: 'inspection-portal-hot-service-test',
  })
  const output = transpileModule(compiled.content, {
    compilerOptions: {
      esModuleInterop: true,
      module: ModuleKind.CommonJS,
      target: ScriptTarget.ES2020,
    },
  }).outputText.replaceAll('import.meta.env', 'testEnv')

  const dependencies: Record<string, unknown> = {
    vue: { ...Vue, onMounted: () => undefined },
    pinia: { storeToRefs },
    '@/shared/city/state/current-city': { useCurrentCityStore },
    '@/shared/list/paged-list-loader': pagedList,
    '../../catalog/model/inspection-catalog': catalog,
    '../../../data/service-flow/uni-booking-http-client': {
      inspectionCatalogApi: { loadPortal: async () => portalContent.EMPTY_PORTAL_CONTENT, searchServices },
    },
    '../../../application/portal/build-portal-navigation': portalNavigation,
    '../../../application/portal/resolve-portal-content': portalContent,
  }
  const testRequire = (request: string): unknown => {
    if (request.endsWith('.vue')) return { default: {} }
    const dependency = dependencies[request]
    if (!dependency) throw new Error(`Unexpected SFC dependency: ${request}`)
    return dependency
  }

  const testModule: {
    exports: {
      default?: { setup(props: object, context: object): PortalBindings }
    }
  } = { exports: {} }
  const evaluate = new Function('require', 'module', 'exports', 'testEnv', output)
  evaluate(testRequire, testModule, testModule.exports, { DEV: false })
  if (!testModule.exports.default) {
    throw new Error('Compiled SFC did not export a component')
  }

  return testModule.exports.default.setup({}, {
    expose: () => undefined,
    emit: () => undefined,
  })
}

describe('M01 city inspection services', () => {
  const navigateTo = vi.fn()

  beforeEach(() => {
    setActivePinia(createPinia())
    useCurrentCityStore().setCurrentCity(CITY)
    navigateTo.mockReset()
    vi.stubGlobal('uni', { navigateTo })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('opens the detail of the tapped service in the current city', () => {
    mountPortalPage().openService('service-1')

    expect(navigateTo).toHaveBeenCalledOnce()
    expect(navigateTo).toHaveBeenCalledWith({
      url: '/pages/service/inspection/detail?serviceId=service-1&cityCode=370500',
    })
  })

  it('restarts the full catalog from page one when the city changes', async () => {
    const searchServices = vi.fn(async () => catalog.EMPTY_CATALOG_CONTENT)
    mountPortalPage(searchServices)
    useCurrentCityStore().setCurrentCity({ ...CITY, code: '370100', name: '济南市' })
    await Vue.nextTick()
    for (const [index, cityCode] of ['370500', '370100'].entries()) {
      expect(searchServices).toHaveBeenNthCalledWith(index + 1, {
        cityCode, page: 1, size: catalog.CATALOG_PAGE_SIZE, position: null,
        query: catalog.DEFAULT_CATALOG_QUERY, filters: catalog.DEFAULT_CATALOG_FILTERS,
      })
    }
  })
})
