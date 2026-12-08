import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it, vi } from 'vitest'

import { ApiRequestError } from '@/core/http/api-error'
import { recordingClient } from '@/core/http/recording-client'
import { createCatalogApi, type OpsOffer, type OpsProductDetail } from './catalog-api'

const confirmAction = vi.fn()
vi.mock('@/core/ui/feedback', () => ({ confirmAction, notifyRecorded: vi.fn(), showError: vi.fn() }))
const { default: OfferDialog } = await import('./OfferDialog.vue')
const { default: OfferPanel } = await import('./OfferPanel.vue')

describe('可售库存编辑', () => {
  it('旧版本被拒后禁止再次保存，点击重新加载才读回当前库存及版本', async () => {
    confirmAction.mockResolvedValue(true)
    const offer: OpsOffer = {
      offerId: 'o1', skuId: 's1', skuName: '标准版', merchantId: 'm1', merchantName: '商家',
      merchantKind: 'LOCAL_STORE', cityCode: null, cityName: null, priceAmountMinor: 100,
      priceUnit: 'ITEM', stockQuantity: 2, expressAvailable: true, shippingFeeMinor: 0, pickupPoint: null,
      deliveryNote: null, shippingNote: null, fulfilledFrom: null, status: 'ACTIVE',
      merchantCollecting: true, updatedAt: '2026-11-27T00:00:00Z', version: 3,
    }
    const detail: OpsProductDetail = {
      product: {
        productId: 'p1', category: 'ROBOT', name: '机器人', saleMode: 'BUY', status: 'PUBLISHED',
        summary: '测试商品', coverUrl: null, experienceBadge: null, sortOrder: 1, createdAt: offer.updatedAt,
        updatedAt: offer.updatedAt, version: 1, ownerOrganizationId: offer.merchantId, ownerName: offer.merchantName, deletable: false,
      },
      sellingPoints: [], specs: [], packItems: [], gallery: [], introBlocks: [], publishBlockers: [],
      skus: [{ skuId: offer.skuId, name: offer.skuName, sortOrder: 1, status: 'ACTIVE', version: 1 }], offers: [offer],
    }
    const latest = { ...offer, stockQuantity: 1, version: 4 }
    const updated = { ...detail, offers: [latest] }
    const updateOffer = vi.fn().mockRejectedValue(new ApiRequestError(412, 'OPS_VERSION_CONFLICT', '供给已变化', null))
    const read = vi.fn().mockResolvedValue(updated)
    const page = mount(OfferDialog, {
      props: { api: { ...createCatalogApi(recordingClient().http), updateOffer, detail: read }, detail, target: offer, merchant: true },
      global: { plugins: [ElementPlus] }, attachTo: document.body,
    })
    try {
      await vi.waitFor(() => expect(document.querySelector('input[placeholder="空着表示不限"]')).toBeTruthy())
      await flushPromises()
      const save = [...document.body.querySelectorAll<HTMLButtonElement>('.el-dialog__footer button')].find(button => button.textContent?.trim() === '保存')!
      save.click()
      await vi.waitFor(() => expect(updateOffer).toHaveBeenCalledWith('p1', 'o1', expect.objectContaining({ stockQuantity: 2 }), 3))
      await vi.waitFor(() => expect(save.disabled).toBe(true))
      expect(read).not.toHaveBeenCalled()
      expect(page.emitted('changed')).toBeUndefined()
      document.body.querySelector<HTMLButtonElement>('[data-testid="offer-reload"]')!.click()
      await flushPromises()
      expect(read).toHaveBeenCalledWith('p1')
      expect(page.emitted('reloaded')?.[0]).toEqual([updated, latest])
    } finally {
      page.unmount()
    }
  })

  it('允许输入 0 元且失焦不拦截，点击保存时阻止提交并显示红色提示，改为有效价格后可正常保存', async () => {
    confirmAction.mockClear()
    confirmAction.mockResolvedValue(true)
    const offer: OpsOffer = {
      offerId: 'o1', skuId: 's1', skuName: '标准版', merchantId: 'm1', merchantName: '商家',
      merchantKind: 'LOCAL_STORE', cityCode: null, cityName: null, priceAmountMinor: 100,
      priceUnit: 'ITEM', stockQuantity: 2, expressAvailable: true, shippingFeeMinor: 0, pickupPoint: null,
      deliveryNote: null, shippingNote: null, fulfilledFrom: null, status: 'ACTIVE',
      merchantCollecting: true, updatedAt: '2026-11-27T00:00:00Z', version: 3,
    }
    const detail: OpsProductDetail = {
      product: {
        productId: 'p1', category: 'ROBOT', name: '机器人', saleMode: 'BUY', status: 'PUBLISHED',
        summary: '测试商品', coverUrl: null, experienceBadge: null, sortOrder: 1, createdAt: offer.updatedAt,
        updatedAt: offer.updatedAt, version: 1, ownerOrganizationId: offer.merchantId, ownerName: offer.merchantName, deletable: false,
      },
      sellingPoints: [], specs: [], packItems: [], gallery: [], introBlocks: [], publishBlockers: [],
      skus: [{ skuId: offer.skuId, name: offer.skuName, sortOrder: 1, status: 'ACTIVE', version: 1 }], offers: [offer],
    }
    const updateOffer = vi.fn().mockResolvedValue(detail)
    const page = mount(OfferDialog, {
      props: { api: { ...createCatalogApi(recordingClient().http), updateOffer }, detail, target: offer, merchant: true },
      global: { plugins: [ElementPlus] }, attachTo: document.body,
    })
    try {
      await vi.waitFor(() => expect(document.querySelector('input[placeholder="启用前必填"]')).toBeTruthy())
      await flushPromises()
      const priceInput = document.querySelector<HTMLInputElement>('input[placeholder="启用前必填"]')!

      // 1. 输入 0 并失焦：值保持 0（不被自动改回 0.01），且失焦时不弹红色错误提示。
      priceInput.value = '0'
      priceInput.dispatchEvent(new Event('input', { bubbles: true }))
      priceInput.dispatchEvent(new Event('change', { bubbles: true }))
      priceInput.dispatchEvent(new FocusEvent('blur'))
      await flushPromises()
      expect(Number(priceInput.value)).toBe(0)
      expect(document.body.querySelector('.el-form-item__error')).toBeNull()

      // 2. 点击保存：阻止提交并在价格输入框下方显示指定红色提示文案。
      const save = [...document.body.querySelectorAll<HTMLButtonElement>('.el-dialog__footer button')]
        .find(button => button.textContent?.trim() === '保存')!
      save.click()
      await vi.waitFor(() => {
        expect(document.body.querySelector('.el-form-item__error')?.textContent?.trim())
          .toBe('价格输入错误，商品价格不能是0元，最少是0.01元。')
      })
      expect(confirmAction).not.toHaveBeenCalled()
      expect(updateOffer).not.toHaveBeenCalled()

      // 3. 重新输入非 0 有效价格（如 19.9）：红色提示清除，点击保存可正常提交。
      priceInput.value = '19.9'
      priceInput.dispatchEvent(new Event('input', { bubbles: true }))
      priceInput.dispatchEvent(new Event('change', { bubbles: true }))
      priceInput.dispatchEvent(new FocusEvent('blur'))
      await vi.waitFor(() => expect(document.body.querySelector('.el-form-item__error')).toBeNull())

      save.click()
      await vi.waitFor(() => expect(updateOffer).toHaveBeenCalledWith(
        'p1', 'o1', expect.objectContaining({ priceAmountMinor: 1990 }), 3,
      ))
    } finally {
      page.unmount()
    }
  })

  it('商家工作台供给面板仅渲染本机构供给，运营端展示全部共售商家供给', async () => {
    const ownOffer: OpsOffer = {
      offerId: 'o1', skuId: 's1', skuName: '标准版', merchantId: 'm1', merchantName: '示例机器人商家',
      merchantKind: 'FACTORY_DIRECT', cityCode: null, cityName: null, priceAmountMinor: 129900,
      priceUnit: 'ITEM', stockQuantity: 12, expressAvailable: true, shippingFeeMinor: 0, pickupPoint: null,
      deliveryNote: null, shippingNote: null, fulfilledFrom: null, status: 'ACTIVE',
      merchantCollecting: true, updatedAt: '2026-11-27T00:00:00Z', version: 1,
    }
    const coSellerOffer: OpsOffer = {
      ...ownOffer, offerId: 'o2', merchantId: 'm2', merchantName: '云翼科技', priceAmountMinor: 500000, stockQuantity: 20,
    }
    const detail: OpsProductDetail = {
      product: {
        productId: 'p1', category: 'ROBOT', name: '合售机器人', saleMode: 'BUY', status: 'PUBLISHED',
        summary: '测试商品', coverUrl: null, experienceBadge: null, sortOrder: 1, createdAt: ownOffer.updatedAt,
        updatedAt: ownOffer.updatedAt, version: 1, ownerOrganizationId: 'm1', ownerName: '示例机器人商家', deletable: false,
      },
      sellingPoints: [], specs: [], packItems: [], gallery: [], introBlocks: [], publishBlockers: [],
      skus: [{ skuId: 's1', name: '标准版', sortOrder: 1, status: 'ACTIVE', version: 1 }],
      offers: [ownOffer, coSellerOffer],
    }

    const merchantPanel = mount(OfferPanel, {
      props: { api: createCatalogApi(recordingClient().http), detail, merchant: true },
      global: { plugins: [ElementPlus] },
    })
    const opsPanel = mount(OfferPanel, {
      props: { api: createCatalogApi(recordingClient().http), detail, merchant: false },
      global: { plugins: [ElementPlus] },
    })
    try {
      await flushPromises()
      expect(merchantPanel.text()).toContain('示例机器人商家')
      expect(merchantPanel.text()).not.toContain('云翼科技')
      expect(opsPanel.text()).toContain('示例机器人商家')
      expect(opsPanel.text()).toContain('云翼科技')
    } finally {
      merchantPanel.unmount()
      opsPanel.unmount()
    }
  })

  it('仅运营端对停用供给显示删除按钮并调用删除接口，商家工作台不显示供给删除', async () => {
    confirmAction.mockClear()
    confirmAction.mockResolvedValue(true)
    const activeOwnOffer: OpsOffer = {
      offerId: 'o1', skuId: 's1', skuName: '标准版', merchantId: 'm1', merchantName: '示例机器人商家',
      merchantKind: 'LOCAL_STORE', cityCode: null, cityName: null, priceAmountMinor: 10000,
      priceUnit: 'ITEM', stockQuantity: 5, expressAvailable: true, shippingFeeMinor: 0, pickupPoint: null,
      deliveryNote: null, shippingNote: null, fulfilledFrom: null, status: 'DISABLED',
      merchantCollecting: true, updatedAt: '2026-11-27T00:00:00Z', version: 2,
    }
    const disabledCoOffer: OpsOffer = {
      ...activeOwnOffer, offerId: 'o2', merchantId: 'm2', merchantName: '云翼科技', status: 'DISABLED', version: 4,
    }
    const enabledOffer: OpsOffer = {
      ...activeOwnOffer, offerId: 'o3', merchantId: 'm3', merchantName: '鲁东数码', status: 'ACTIVE', version: 1,
    }
    const detail: OpsProductDetail = {
      product: {
        productId: 'p1', category: 'ROBOT', name: '合售草稿机器人', saleMode: 'BUY', status: 'DRAFT',
        summary: '测试商品', coverUrl: null, experienceBadge: null, sortOrder: 1, createdAt: activeOwnOffer.updatedAt,
        updatedAt: activeOwnOffer.updatedAt, version: 1, ownerOrganizationId: 'm1', ownerName: '示例机器人商家', deletable: false,
      },
      sellingPoints: [], specs: [], packItems: [], gallery: [], introBlocks: [], publishBlockers: [],
      skus: [{ skuId: 's1', name: '标准版', sortOrder: 1, status: 'ACTIVE', version: 1 }],
      offers: [activeOwnOffer, disabledCoOffer, enabledOffer],
    }
    const afterRemoved: OpsProductDetail = {
      ...detail,
      product: { ...detail.product, deletable: true, version: 2 },
      offers: [activeOwnOffer, enabledOffer],
    }
    const recorded = recordingClient(afterRemoved)
    const merchantPanel = mount(OfferPanel, {
      props: { api: createCatalogApi(recordingClient().http), detail, merchant: true },
      global: { plugins: [ElementPlus] },
    })
    const opsPanel = mount(OfferPanel, {
      props: { api: createCatalogApi(recorded.http), detail, merchant: false },
      global: { plugins: [ElementPlus] },
    })
    try {
      await flushPromises()
      // 商家端即使本机构供给为停用也不显示供给删除按钮
      expect(merchantPanel.find('[data-testid="offer-remove-o1"]').exists()).toBe(false)
      // 运营端仅对停用供给（o1、o2）显示删除按钮，启用态（o3）不显示
      expect(opsPanel.find('[data-testid="offer-remove-o1"]').exists()).toBe(true)
      expect(opsPanel.find('[data-testid="offer-remove-o2"]').exists()).toBe(true)
      expect(opsPanel.find('[data-testid="offer-remove-o3"]').exists()).toBe(false)

      await opsPanel.get('[data-testid="offer-remove-o2"]').trigger('click')
      await flushPromises()
      expect(recorded.requests).toHaveLength(1)
      expect(recorded.requests[0]).toMatchObject({
        method: 'DELETE',
        url: '/api/v1/ops/catalog/products/p1/offers/o2?version=4',
      })
      expect(opsPanel.emitted('changed')?.[0]).toEqual([afterRemoved])
    } finally {
      merchantPanel.unmount()
      opsPanel.unmount()
    }
  })
})
