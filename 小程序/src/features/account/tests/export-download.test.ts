import { afterEach, expect, it, vi } from 'vitest'
import { downloadExport } from '../application/export-download'

vi.mock('@/shared/http/public-api-request', () => ({ resolvePublicApiUrl: async (path: string) => path }))
afterEach(() => { vi.unstubAllGlobals() })

it('refuses an expired export and permits saving a freshly requested file', async () => {
  const saveFile = vi.fn(({ success }) => success())
  const downloadFile = vi.fn()
    .mockImplementationOnce(({ success }) => success({ statusCode: 410 }))
    .mockImplementationOnce(({ success }) => success({ statusCode: 200, tempFilePath: '/tmp/export' }))
    .mockImplementationOnce(({ fail }) => fail())
  vi.stubGlobal('uni', { downloadFile, saveFile })
  await expect(downloadExport('/expired', 'data')).rejects.toThrow('下载链接已失效')
  expect(saveFile).not.toHaveBeenCalled()
  await expect(downloadExport('/fresh', 'data')).resolves.toBe('已保存到本机')
  expect(saveFile).toHaveBeenCalledOnce()
  await expect(downloadExport('/offline', 'data')).rejects.toThrow('下载失败')
})
