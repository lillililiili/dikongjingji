import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { ApiRequestError } from '@/core/http/api-error'
import { recordingClient } from '@/core/http/recording-client'

import { createCatalogApi, MERCHANT_CATALOG_BASE, type OpsProductStatus } from './catalog-api'

const confirmAction = vi.fn()
const showError = vi.fn()
vi.mock('@/core/ui/feedback', () => ({ confirmAction, notifyRecorded: vi.fn(), showError }))

const http = { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn(), request: vi.fn(), download: vi.fn() }
vi.mock('@/core/http', () => ({ http }))

const { default: ProductListPage } = await import('./ProductListPage.vue')
const { default: ProductDetailPage } = await import('./ProductDetailPage.vue')

function summary(productId: string, status: OpsProductStatus, deletable: boolean = status !== 'PUBLISHED') {
  return {
    productId,
    category: 'ROBOT',
    name: `商品 ${productId}`,
    saleMode: 'RENT',
    status,
    deletable,
    coverUrl: null,
    skuCount: 0,
    activeOfferCount: 0,
    updatedAt: '2026-11-25T03:25:22Z',
    version: 4,
    ownerOrganizationId: 'o-1',
    ownerName: '示例机器人商家',
  }
}

function detail(status: OpsProductStatus) {
  return {
    product: { ...summary('p-1', status), summary: null, experienceBadge: null, sortOrder: 0, createdAt: '2026-11-25T03:23:39Z' },
    sellingPoints: [],
    specs: [],
    packItems: [],
    gallery: [],
    introBlocks: [],
    skus: [],
    offers: [],
    publishBlockers: ['SUMMARY_MISSING'],
  }
}

async function mountPage(component: object, merchant: boolean) {
  const page = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: page },
      { path: '/workbench/products', name: 'workbench-products', component: page },
      { path: '/workbench/products/:productId', name: 'workbench-product-detail', component: page },
      { path: '/catalog/products', name: 'catalog-products', component: page },
      { path: '/catalog/products/:productId', name: 'catalog-product-detail', component: page },
    ],
  })
  await router.push(merchant ? '/workbench/products/p-1' : '/catalog/products/p-1')
  const wrapper = mount(component, { props: { merchant }, global: { plugins: [ElementPlus, router] } })
  await flushPromises()
  return { wrapper, router }
}

describe('商品的编辑和删除', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    http.get.mockResolvedValue({ items: [summary('p-1', 'DRAFT'), summary('p-2', 'PUBLISHED'), summary('p-3', 'OFFLINE')],
      page: 1, size: 20, total: 3 })
    http.delete.mockResolvedValue(undefined)
    confirmAction.mockResolvedValue(true)
  })

  it('删除请求按契约发出：DELETE 商品、规格和供给均带版本号', async () => {
    const { http: client, requests } = recordingClient()
    const api = createCatalogApi(client, MERCHANT_CATALOG_BASE)
    await api.removeDraft('p-1', 4)
    await api.removeSku('p-1', 's-1', 2)
    await api.removeOffer('p-1', 'off-1', 3)
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'DELETE /api/v1/provider/catalog/products/p-1?version=4',
      'DELETE /api/v1/provider/catalog/products/p-1/skus/s-1?version=2',
      'DELETE /api/v1/provider/catalog/products/p-1/offers/off-1?version=3',
    ])
  })

  it('列表每行有编辑；商家可删草稿和已下架且无占用的商品，已上架商品不能直接删', async () => {
    const { wrapper, router } = await mountPage(ProductListPage, true)
    expect(wrapper.text()).not.toContain('数据来源')
    expect(http.get.mock.calls.some(([path]) => path.startsWith('/api/v1/ops/data-origins/'))).toBe(false)
    expect(wrapper.findAll('[data-testid="product-edit"]')).toHaveLength(3)
    const removes = wrapper.findAll('[data-testid="product-remove"]')
    expect(removes).toHaveLength(2)

    await removes[0]!.trigger('click')
    await flushPromises()
    expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({ title: '确认删除草稿', danger: true }))
    expect(http.delete).toHaveBeenCalledWith('/api/v1/provider/catalog/products/p-1', { query: { version: 4 } })
    expect(http.get).toHaveBeenCalledTimes(2)

    await wrapper.findAll('[data-testid="product-edit"]')[1]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/workbench/products/p-2')
  })

  it('取消不删；后端拒绝时提示，列表不重读', async () => {
    const { wrapper } = await mountPage(ProductListPage, true)
    confirmAction.mockResolvedValueOnce(false)
    await wrapper.get('[data-testid="product-remove"]').trigger('click')
    await flushPromises()
    expect(http.delete).not.toHaveBeenCalled()

    http.delete.mockRejectedValueOnce(new ApiRequestError(409, 'OPS_PRODUCT_NOT_DELETABLE', '', null, null))
    await wrapper.get('[data-testid="product-remove"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledTimes(1)
    expect(http.get).toHaveBeenCalledTimes(1)
  })

  it('运营端可编辑商家商品并区分数据来源，商家草稿由商家自己删除', async () => {
    http.get.mockResolvedValueOnce({ items: [summary('p-1', 'DRAFT'), summary('p-2', 'PUBLISHED'), summary('p-3', 'OFFLINE')],
      page: 1, size: 20, total: 3 })
      .mockResolvedValueOnce([
        { id: 'p-1', origin: 'RECORDED_CREATION' },
        { id: 'p-2', origin: 'DEVELOPMENT_SEED' },
        { id: 'p-3', origin: 'UNVERIFIED' },
      ])
    const { wrapper } = await mountPage(ProductListPage, false)
    expect(wrapper.findAll('[data-testid="product-edit"]')).toHaveLength(3)
    expect(wrapper.find('[data-testid="product-remove"]').exists()).toBe(false)
    expect(http.get).toHaveBeenCalledWith('/api/v1/ops/data-origins/PRODUCT', { ids: 'p-1,p-2,p-3' }, expect.any(AbortSignal))
    expect(wrapper.text()).toContain('数据来源')
    for (const label of ['业务录入', '预置示例', '来源待核实']) {
      expect(wrapper.text()).toContain(label)
    }
    expect(wrapper.text()).not.toContain('有变更记录')
  })

  it('商家删除自己草稿或已下架商品后返回列表，已上架商品及运营查看的商家商品不显示删除', async () => {
    http.get.mockResolvedValue(detail('DRAFT'))
    const { wrapper, router } = await mountPage(ProductDetailPage, true)
    await wrapper.get('[data-testid="product-remove"]').trigger('click')
    await flushPromises()
    expect(http.delete).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.fullPath).toBe('/workbench/products')

    expect((await mountPage(ProductDetailPage, false)).wrapper.find('[data-testid="product-remove"]').exists()).toBe(false)
    http.get.mockResolvedValue(detail('PUBLISHED'))
    expect((await mountPage(ProductDetailPage, true)).wrapper.find('[data-testid="product-remove"]').exists()).toBe(false)
    http.get.mockResolvedValue(detail('OFFLINE'))
    const offlinePage = await mountPage(ProductDetailPage, true)
    expect(offlinePage.wrapper.get('[data-testid="product-remove"]').text()).toBe('删除商品')
  })

  it('平台只删除平台自建且服务端确认可删的草稿，详情删除返回平台列表', async () => {
    const own = { ...summary('p-1', 'DRAFT'), ownerOrganizationId: null, ownerName: null }
    const imported = { ...own, productId: 'imported', deletable: false }
    http.get.mockResolvedValue({ items: [own, imported, summary('shop', 'DRAFT')], total: 3, page: 1, size: 20 })
    const { wrapper } = await mountPage(ProductListPage, false)
    expect(wrapper.findAll('[data-testid="product-remove"]')).toHaveLength(1)
    await wrapper.get('[data-testid="product-remove"]').trigger('click')
    await flushPromises()
    expect(http.delete).toHaveBeenCalledWith('/api/v1/ops/catalog/products/p-1', { query: { version: 4 } })

    const ownDetail = detail('DRAFT')
    http.get.mockResolvedValue({ ...ownDetail, product: { ...ownDetail.product, ...own } })
    const page = await mountPage(ProductDetailPage, false)
    await page.wrapper.get('[data-testid="product-remove"]').trigger('click')
    await flushPromises()
    expect(page.router.currentRoute.value.path).toBe('/catalog/products')
  })
})
