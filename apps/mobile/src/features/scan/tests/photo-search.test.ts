import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'

import { usePhotoSearch } from '../application/use-photo-search'
import { productInterests } from '@/features/recommend/data/product-interests-client'
import { resolvePublicApiUrl } from '@/shared/http/public-api-request'

vi.mock('@/shared/http/public-api-request', () => ({
  resolvePublicApiUrl: vi.fn(async (path: string) => 'https://shop.test' + path),
}))

const product = {
  productId: 'c2000000-0000-4000-8000-000000000101', name: '机器人', category: 'ROBOT', saleMode: 'BUY',
  sellerCount: 1, price: { fromAmountMinor: 12000, unit: 'ITEM', multiplePrices: false },
  coverImage: { url: 'https://cdn.test/cover.jpg', alt: '概览' }, experienceBadge: null,
}

function setup() {
  const city = ref('370500')
  const scope = effectScope()
  const state = scope.run(() => usePhotoSearch(() => city.value))!
  return { ...state, city, dispose: () => scope.stop() }
}

const pick = vi.fn((_options: UniApp.ChooseImageOptions) => {})
const abort = vi.fn()
const upload = vi.fn((_options: UniApp.UploadFileOption) => ({ abort }))
const permission = vi.fn(() => ({ cameraAuthorized: 'authorized' }))
const select = (path = 'photo.jpg', size = 200) =>
  pick.mock.calls.at(-1)![0].success!({ tempFilePaths: [path], tempFiles: [{ path, size }] })
const reply = (statusCode: number, body: unknown, index = 0) =>
  upload.mock.calls[index][0].success!({ statusCode, data: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  permission.mockReturnValue({ cameraAuthorized: 'authorized' })
  vi.stubGlobal('uni', { chooseImage: pick, uploadFile: upload, getAppAuthorizeSetting: permission })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('拍照找商品', () => {
  it.each(['camera', 'album'] as const)('只从所选来源 %s 取一张照片，匿名上传，映射两组商品卡', async (source) => {
    const s = setup()
    s.choose(source)
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ count: 1, sourceType: [source] }))
    select()
    await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
    expect(upload.mock.calls[0][0]).toMatchObject({
      name: 'file', url: 'https://shop.test/api/v1/mall/image-search?cityCode=370500', filePath: 'photo.jpg',
    })
    expect(upload.mock.calls[0][0].header).toBeUndefined()
    reply(200, { same: [product], similar: [{ ...product, productId: 'other', coverImage: { url: 'file:///x' } }] })
    await vi.waitFor(() => expect(s.results.value?.same[0]).toEqual(product))
    expect(s.results.value?.similar[0].coverImage).toBeNull()
    s.dispose()
  })

  it('首次权限读数是 denied 也交给系统弹窗，实际拒绝后仍可选相册，取消或超限不上传', () => {
    const s = setup()
    permission.mockReturnValue({ cameraAuthorized: 'denied' })
    s.choose('camera')
    expect(pick).toHaveBeenCalledOnce()
    pick.mock.calls[0][0].fail!({ errMsg: 'chooseImage:fail permission denied' })
    expect(s.issue.value?.settings).toBe(true)
    s.choose('album')
    pick.mock.calls[1][0].fail!({ errMsg: 'chooseImage:fail cancel' })
    expect(s.issue.value).toBeNull()
    s.choose('album')
    select('large.jpg', 8 * 1024 * 1024 + 1)
    expect(s.issue.value?.message).toContain('8 MB')
    expect(resolvePublicApiUrl).not.toHaveBeenCalled()
    s.dispose()
  })

  it('Android 系统相机返回键是取消，相同错误码的其他失败仍然提示', () => {
    const s = setup()
    const cancelled = { code: 11, errMsg: 'chooseImage:fail resultCode is wrong' }
    s.choose('camera')
    pick.mock.calls[0][0].fail!(cancelled)
    expect(s.issue.value).toBeNull()
    expect(resolvePublicApiUrl).not.toHaveBeenCalled()
    s.choose('camera')
    const broken = { code: 11, errMsg: 'chooseImage:fail camera unavailable' }
    pick.mock.calls[1][0].fail!(broken)
    expect(s.issue.value?.message).toContain('无法打开相机')
    s.choose('album')
    pick.mock.calls[2][0].fail!(cancelled)
    expect(s.issue.value?.message).toContain('无法打开照片')
    s.dispose()
  })

  it('正在选图时退出，不会在页面关闭后上传', () => {
    const s = setup()
    s.choose('camera')
    s.dispose()
    select()
    expect(resolvePublicApiUrl).not.toHaveBeenCalled()
  })

  it('在解析接口地址时取消，不上传照片', async () => {
    const s = setup()
    s.choose('camera')
    select()
    s.reset()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(upload).not.toHaveBeenCalled()
    s.dispose()
  })

  it('切换城市后终止旧请求，旧结果不会覆盖新图片', async () => {
    const s = setup()
    s.choose('album')
    select()
    await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce())
    s.city.value = '370100'
    expect(abort).toHaveBeenCalledOnce()
    s.choose('camera')
    select('new.jpg')
    await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(2))
    expect(upload.mock.calls[1][0].url).toContain('cityCode=370100')
    reply(200, { same: [product], similar: [] })
    reply(200, { same: [], similar: [] }, 1)
    await vi.waitFor(() => expect(s.results.value).toEqual({ same: [], similar: [] }))
    expect(s.path.value).toBe('new.jpg')
    s.dispose()
  })

  it('服务异常和错误响应不能冒充无匹配，允许重新提交原图片', async () => {
    const s = setup()
    s.choose('camera')
    select()
    await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce())
    reply(503, {})
    await vi.waitFor(() => expect(s.issue.value?.retry).toBe(true))
    expect(s.results.value).toBeNull()
    s.retry()
    await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(2))
    expect(upload.mock.calls[1][0].filePath).toBe('photo.jpg')
    reply(200, { same: [] }, 1)
    await vi.waitFor(() => expect(s.issue.value?.retry).toBe(true))
    expect(s.results.value).toBeNull()
    s.dispose()
  })

  it('识别成功后将前3件同款和相似商品记入本机搜索兴趣', async () => {
    const recordSpy = vi.spyOn(productInterests, 'record').mockImplementation(() => {})
    vi.spyOn(productInterests, 'owner').mockReturnValue('customer-1')
    const p2 = { ...product, productId: 'c2000000-0000-4000-8000-000000000102' }
    const p3 = { ...product, productId: 'c2000000-0000-4000-8000-000000000103' }
    const p4 = { ...product, productId: 'c2000000-0000-4000-8000-000000000104' }
    const s = setup()
    s.choose('camera')
    select()
    await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce())
    reply(200, { same: [product, p2], similar: [p3, p4] })
    await vi.waitFor(() => expect(s.results.value?.same).toHaveLength(2))
    expect(recordSpy).toHaveBeenCalledWith('customer-1', 'searched', [product.productId, p2.productId, p3.productId])
    s.dispose()
    vi.restoreAllMocks()
  })
})
