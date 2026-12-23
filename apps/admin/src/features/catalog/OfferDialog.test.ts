import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it, vi } from 'vitest'

import { ApiRequestError } from '@/core/http/api-error'
import { recordingClient } from '@/core/http/recording-client'
import { createCatalogApi, type OpsOffer, type OpsProductDetail } from './catalog-api'

const confirmAction = vi.fn()
vi.mock('@/core/ui/feedback', () => ({ confirmAction, notifyRecorded: vi.fn(), showError: vi.fn() }))
const { default: OfferDialog } = await import('./OfferDialog.vue')

function testOffer() {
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
  return { offer, detail }
}

describe('可售库存编辑', () => {
  it('旧版本被拒后禁止再次保存，点击重新加载才读回当前库存及版本', async () => {
    confirmAction.mockResolvedValue(true)
    const { offer, detail } = testOffer()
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

  it('运营端在商家自建商品上新建供给时锁定创建商家，禁止选择其他商家合售', async () => {
    confirmAction.mockClear()
    confirmAction.mockResolvedValue(true)
    const detail: OpsProductDetail = {
      product: {
        productId: 'p-owned', category: 'ROBOT', name: '商家自建机器人', saleMode: 'BUY', status: 'DRAFT',
        summary: '测试商品', coverUrl: null, experienceBadge: null, sortOrder: 1,
        createdAt: '2026-12-09T00:00:00Z', updatedAt: '2026-12-09T00:00:00Z', version: 0,
        ownerOrganizationId: 'm-owner', ownerName: '示例机器人商家', deletable: true,
      },
      sellingPoints: [], specs: [], packItems: [], gallery: [], introBlocks: [], publishBlockers: [],
      skus: [{ skuId: 's1', name: '标准版', sortOrder: 1, status: 'ACTIVE', version: 0 }],
      offers: [],
    }
    const createOffer = vi.fn().mockResolvedValue(detail)
    const page = mount(OfferDialog, {
      props: {
        api: { ...createCatalogApi(recordingClient().http), createOffer },
        detail,
        target: 'new',
        merchant: false,
      },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    try {
      await vi.waitFor(() => expect(document.body.querySelector('[data-testid="offer-owner-locked"]')).toBeTruthy())
      await flushPromises()
      const locked = document.body.querySelector('[data-testid="offer-owner-locked"]')!
      expect(locked.textContent).toContain('示例机器人商家')
      expect(locked.textContent).toContain('不允许其他商家合售')
      expect(document.body.querySelector('input[placeholder="输入机构名称或编码搜索"]')).toBeNull()

      const priceInput = document.querySelector<HTMLInputElement>('input[placeholder="启用前必填"]')!
      priceInput.value = '99'
      priceInput.dispatchEvent(new Event('input', { bubbles: true }))
      priceInput.dispatchEvent(new Event('change', { bubbles: true }))
      await flushPromises()

      const save = [...document.body.querySelectorAll<HTMLButtonElement>('.el-dialog__footer button')]
        .find(button => button.textContent?.trim() === '保存')!
      save.click()
      await vi.waitFor(() => expect(createOffer).toHaveBeenCalledWith(
        'p-owned', 's1', 'm-owner', expect.objectContaining({ priceAmountMinor: 9900 }), expect.any(String),
      ))
    } finally {
      page.unmount()
    }
  })

  it('商家切换为直接租赁时保留押金，拒绝多余小数位，免押不影响日租金与交接费', async () => {
    confirmAction.mockResolvedValue(true)
    const { offer, detail } = testOffer()
    detail.product.saleMode = 'RENT'
    offer.priceUnit = 'DAY'
    offer.shippingFeeMinor = 100
    offer.rentalDepositMinor = 50007
    const updateOffer = vi.fn().mockResolvedValue(detail)
    const page = mount(OfferDialog, {
      props: { api: { ...createCatalogApi(recordingClient().http), updateOffer }, detail, target: offer, merchant: true },
      global: { plugins: [ElementPlus] }, attachTo: document.body,
    })
    try {
      const mode = '[data-testid="offer-rental-mode"]'
      await vi.waitFor(() => expect(document.querySelector(mode)).toBeTruthy())
      expect(document.querySelector(mode + ' .is-active')?.textContent).toContain('询价租赁')
      document.querySelector<HTMLInputElement>(mode + ' input[value="DIRECT"]')!.click()
      await flushPromises()
      expect(document.body.textContent).toContain('可租总台数')
      expect(document.body.textContent).toContain('日租金（元）')
      expect(document.body.textContent).not.toContain('运费（元）')
      const save = [...document.querySelectorAll<HTMLButtonElement>('.el-dialog__footer button')]
        .find(button => button.textContent?.trim() === '保存')!
      const deposit = document.querySelector<HTMLInputElement>('input[placeholder="未约定"]')!
      expect(deposit.value).toBe('500.07')
      deposit.value = '1.234'
      deposit.dispatchEvent(new Event('input', { bubbles: true }))
      await flushPromises()
      save.click()
      await vi.waitFor(() => expect(document.body.textContent).toContain('押金须为非负金额，最多两位小数'))
      expect(updateOffer).not.toHaveBeenCalled()
      deposit.value = '0'
      deposit.dispatchEvent(new Event('input', { bubbles: true }))
      await flushPromises()
      save.click()
      await vi.waitFor(() => expect(updateOffer).toHaveBeenCalledWith('p1', 'o1', expect.objectContaining({
        rentalMode: 'DIRECT', rentalDepositMinor: 0, priceUnit: 'DAY', priceAmountMinor: 100, stockQuantity: 2, shippingFeeMinor: 0,
      }), 3))
    } finally {
      page.unmount()
    }
  })
})
