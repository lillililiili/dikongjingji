import { afterEach, describe, expect, it, vi } from 'vitest'
import { chooseMpImages } from './media'
import { prepareUploadPhoto } from './upload-photo'

const file = { path: 'wxfile://source.jpg', size: 4_000_000 }

function install(type = 'jpeg', output = 120_000, landscape = false, outputType = type) {
  const compressImage = vi.fn(({ success, src }) => success({ tempFilePath: src + '.compressed.jpg' }))
  vi.stubGlobal('wx', {
    getFileSystemManager: () => ({
      getFileInfo: ({ filePath, success }: { filePath: string; success: (f: { size: number }) => void }) =>
        success({ size: filePath === file.path ? file.size : output }),
    }),
    getImageInfo: vi.fn(({ success, src }) => success(src.endsWith('.compressed.jpg')
      ? { type: outputType, width: 1280, height: 720 }
      : { type, width: landscape ? 3600 : 2400, height: landscape ? 2400 : 3600 })),
    compressImage,
  })
  return compressImage
}

afterEach(() => { vi.unstubAllGlobals() })

describe('public upload photos', () => {
  it.each([['avatar', 512], ['cover', 1280], ['article', 1920]] as const)(
    'compresses a portrait %s once and returns the actual new size', async (usage, edge) => {
      const compress = install()
      const result = await prepareUploadPhoto({ ...file, size: 0 }, usage)
      expect(compress).toHaveBeenCalledWith(expect.objectContaining({ compressedHeight: edge, quality: 80 }))
      expect(compress.mock.calls[0][0]).not.toHaveProperty('compressedWidth')
      expect(result).toEqual({ path: file.path + '.compressed.jpg', size: 120_000 })
    },
  )

  it('preserves multi-select order, compresses landscape and leaves evidence alone', async () => {
    const compress = install('jpg', 98_000, true)
    vi.stubGlobal('uni', { chooseMedia: vi.fn(({ success }) => success({
      tempFiles: [file.path, 'b.jpg'].map(tempFilePath => ({ tempFilePath, size: file.size })),
    })) })
    expect((await chooseMpImages({ count: 2, photoUsage: 'original' }))[0]).toEqual(file)
    expect(compress).not.toHaveBeenCalled()
    const files = await chooseMpImages({ count: 2, photoUsage: 'cover' })
    expect(compress.mock.calls[0][0]).toHaveProperty('compressedWidth', 1280)
    expect(files.map(item => item.path)).toEqual([file.path + '.compressed.jpg', 'b.jpg.compressed.jpg'])
  })

  it('defaults future pickers to article size and does not compress the generated path twice', async () => {
    const compress = install()
    vi.stubGlobal('uni', { chooseMedia: vi.fn(({ success }) => success({
      tempFiles: [{ tempFilePath: file.path, size: file.size }],
    })) })
    const [picked] = await chooseMpImages({ count: 1 })
    expect(compress.mock.calls[0][0]).toHaveProperty('compressedHeight', 1920)
    expect(picked.path).toBe(file.path + '.compressed.jpg')
    await prepareUploadPhoto({ path: picked.path, size: 0 })
    expect(compress).toHaveBeenCalledTimes(1)
  })

  it('keeps PNG transparency by rejecting a JPEG replacement and accepts a resized PNG', async () => {
    install('png', 120_000, true, 'jpeg')
    expect(await prepareUploadPhoto(file, 'cover')).toBe(file)
    install('png', 120_000, true)
    expect((await prepareUploadPhoto(file, 'cover')).size).toBe(120_000)
  })

  it('skips small files and never substitutes larger or failed output', async () => {
    const compress = install('jpeg', file.size + 1)
    await prepareUploadPhoto({ ...file, size: 30_000 }, 'avatar')
    expect(compress).not.toHaveBeenCalled()
    expect(await prepareUploadPhoto(file, 'article')).toBe(file)
    compress.mockImplementationOnce(({ fail }) => fail())
    expect(await prepareUploadPhoto(file, 'article')).toBe(file)
  })
})
