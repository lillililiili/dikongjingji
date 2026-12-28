import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseScanText } from '../../features/scan/application/scan-target'
import { promotionPages, promotionPath, promotionPayload } from '../../../../../packages/promotion-qr'
import { CANVAS_ID, drawPoster, HEIGHT, nativePoster, posterLines, saveNativePoster } from './product-poster'
import { describeShareSubtitle, type ShareTarget } from './share-link'

const id = 'c2000000-0000-4000-8000-000000000101'
const target: ShareTarget = {
  path: promotionPath('PRODUCT', id, '370100'), subject: '商品', productMode: '租赁',
  title: '智能四足机器人', owner: '测试店铺', imageUrl: null, subtitle: '¥100 /天 起',
}

describe('商品海报', () => {
  it('工作台的四类二维码均能通过首页扫码打开，其他域名不放行', () => {
    for (const kind of ['PRODUCT', 'MERCHANT', 'ACTIVITY', 'VENUE'] as const) {
      const path = promotionPath(kind, id, '370100')
      const expected = { kind: 'PAGE', url: path, subject: promotionPages[kind].subject }
      expect(parseScanText(promotionPayload(path), [])).toEqual(expected)
      const link = promotionPayload(path, 'https://h5.example.test/app/')
      expect(parseScanText(link, ['https://h5.example.test'])).toEqual(expected)
      expect(parseScanText(link, [])).toEqual({ kind: 'UNKNOWN' })
    }
  })

  it('保留租金单位、起价和正确城市，不把其他城市写在图里', () => {
    expect(describeShareSubtitle(target, { code: '370100', name: '济南市' })).toBe('¥100 /天 起 · 济南可租')
    expect(describeShareSubtitle(target, { code: '370500', name: '东营市' })).toBe('¥100 /天 起')
  })

  it('适配长标题、图片与纯文字，不能把额外参数画进码里', () => {
    const ctx = { fillStyle: '', font: '', fillRect: vi.fn(), fillText: vi.fn() }
    const draw = vi.fn()
    expect(posterLines('测试'.repeat(80), 15, 2)).toEqual(['测试'.repeat(7) + '测', '试测'.repeat(7) + '…'])
    expect(drawPoster(ctx, target, target.subtitle)).toBeLessThan(HEIGHT)
    expect(drawPoster(ctx, target, target.subtitle, { draw, width: 600, height: 600 })).toBe(HEIGHT)
    expect(draw).toHaveBeenCalledWith(48, 112, 804, 804)
    expect(ctx.fillText.mock.calls.map(call => call[0])).toEqual(
      expect.arrayContaining(['人人低空', '打开人人低空 App', target.title]),
    )
    expect(() => drawPoster(ctx, { ...target, path: target.path + '&token=abc' }, null)).toThrow()
  })
})

describe('App 原生海报', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  type Callbacks<T> = { success: (result: T) => void; fail: (error: Error) => void }

  function mockApp() {
    const ctx = { fillRect: vi.fn(), fillText: vi.fn(), drawImage: vi.fn(), draw: (_reserve: boolean, done: () => void) => done() }
    const api = {
      createCanvasContext: vi.fn(() => ctx),
      getImageInfo: vi.fn(({ success }: Callbacks<{ width: number; height: number; path: string }>) => success({ width: 800, height: 400, path: '_doc/cover.jpg' })),
      canvasToTempFilePath: vi.fn(({ success }: Callbacks<{ tempFilePath: string }>) => success({ tempFilePath: '_doc/poster.png' })),
      saveImageToPhotosAlbum: vi.fn(({ success }: Callbacks<void>) => success()),
    }
    vi.stubGlobal('uni', api)
    return { api, ctx }
  }

  it('从商品图生成 PNG，点击保存才调用相册', async () => {
    const { api, ctx } = mockApp()
    const component = {}
    const poster = await nativePoster({ ...target, imageUrl: 'https://test.example/cover.jpg' }, target.subtitle, component)
    expect(api.createCanvasContext).toHaveBeenCalledWith(CANVAS_ID, component)
    expect(ctx.drawImage).toHaveBeenCalledWith('_doc/cover.jpg', 48, 112, 804, 402)
    expect(poster).toEqual({ src: '_doc/poster.png', height: 1110, hasCover: true })
    expect(api.canvasToTempFilePath).toHaveBeenCalledWith(expect.objectContaining({
      fileType: 'png', width: 900, height: 1110, destWidth: 900, destHeight: 1110,
    }), component)
    expect(api.saveImageToPhotosAlbum).not.toHaveBeenCalled()
    await saveNativePoster(poster.src)
    expect(api.saveImageToPhotosAlbum).toHaveBeenCalledWith(expect.objectContaining({ filePath: poster.src }))
  })

  it('图片失败生成文字版，拒绝相册权限与导出失败都交给页面提示', async () => {
    const { api, ctx } = mockApp()
    api.getImageInfo.mockImplementationOnce(({ fail }) => fail(new Error('不可访问')))
    const poster = await nativePoster({ ...target, imageUrl: '/cover.jpg' }, null, {})
    expect(poster).toMatchObject({ hasCover: false, height: 708 })
    expect(ctx.drawImage).not.toHaveBeenCalled()
    api.saveImageToPhotosAlbum.mockImplementationOnce(({ fail }) => fail(new Error('拒绝访问')))
    await expect(saveNativePoster(poster.src)).rejects.toThrow('拒绝访问')
    api.canvasToTempFilePath.mockImplementationOnce(({ fail }) => fail(new Error('导出失败')))
    await expect(nativePoster(target, null, {})).rejects.toThrow('导出失败')
  })
})
