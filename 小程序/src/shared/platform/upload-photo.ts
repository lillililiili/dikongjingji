import type { PickedImageFile } from './media'

type Callbacks<T> = { success: (result: T) => void; fail: () => void }
type PhotoApi = {
  getFileSystemManager(): { getFileInfo(options: { filePath: string } & Callbacks<{ size: number }>): void }
  getImageInfo(options: { src: string } & Callbacks<{ width: number; height: number; type: string }>): void
  compressImage(options: {
    src: string; quality: number; compressedWidth?: number; compressedHeight?: number
  } & Callbacks<{ tempFilePath: string }>): void
}

declare const wx: PhotoApi

const presets = {
  avatar: { edge: 512, threshold: 80 * 1024 },
  cover: { edge: 1280, threshold: 256 * 1024 },
  article: { edge: 1920, threshold: 384 * 1024 },
}
export type PhotoUsage = keyof typeof presets

// Failure (including an older client) keeps the original and its existing size validation.
function call<T>(start: (callbacks: Callbacks<T>) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(reject, 5000)
    try {
      start({
        success(value) { clearTimeout(timer); resolve(value) },
        fail() { clearTimeout(timer); reject() },
      })
    } catch (error) {
      clearTimeout(timer)
      reject(error)
    }
  })
}

// Only remember our own generated temporary paths. Upload retries must not re-encode them.
const prepared = new Set<string>()

export async function prepareUploadPhoto(file: PickedImageFile, usage: PhotoUsage = 'article'): Promise<PickedImageFile> {
  // #ifdef MP-WEIXIN
  if (typeof wx === 'undefined' || !file.path || !wx.compressImage || prepared.has(file.path)) return file
  const { edge, threshold } = presets[usage]
  if (file.size > 0 && file.size <= threshold) return file
  let original = file
  try {
    const fs = wx.getFileSystemManager()
    const stat = (filePath: string) => call<{ size: number }>(cb => fs.getFileInfo({ filePath, ...cb }))
    if (!file.size) original = { ...file, size: (await stat(file.path)).size }
    if (!(original.size > threshold)) return original
    const { width, height, type } = await call<{ width: number; height: number; type: string }>(
      cb => wx.getImageInfo({ src: file.path, ...cb }),
    )
    const png = /^png$/i.test(type)
    // Avoid flattening animation or converting a transparent PNG to JPEG.
    if ((!png && !/^jpe?g$/i.test(type)) || !(width > 0 && height > 0)) return original
    if (png && Math.max(width, height) <= edge) return original
    const resize = Math.max(width, height) <= edge ? {}
      : width >= height ? { compressedWidth: edge } : { compressedHeight: edge }
    const { tempFilePath } = await call<{ tempFilePath: string }>(
      cb => wx.compressImage({ src: file.path, quality: 80, ...resize, ...cb }),
    )
    if (!tempFilePath || tempFilePath === file.path) return original
    const { size } = await stat(tempFilePath)
    if (!(size > 0 && size < original.size)) return original
    if (png) {
      const output = await call<{ width: number; height: number; type: string }>(
        cb => wx.getImageInfo({ src: tempFilePath, ...cb }),
      )
      if (!/^png$/i.test(output.type) || Math.max(output.width, output.height) > edge) return original
    }
    if (prepared.size >= 128) prepared.delete(prepared.values().next().value!)
    prepared.add(tempFilePath)
    return { ...file, path: tempFilePath, size }
  } catch { /* Preserve the picker result when a device cannot compress the image. */ }
  return original
  // #endif
  // #ifndef MP-WEIXIN
  return file
  // #endif
}
