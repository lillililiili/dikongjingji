export interface MpPickedPdfDocument {
  filePath: string
  originalName: string
  contentType: 'application/pdf'
  sizeBytes: number
}

export interface PickMpPdfOptions {
  count: number
}

type ChooseMessageFileTempFile = {
  path?: string
  name?: string
  size?: number
}

type ChooseMessageFileApi = {
  chooseMessageFile?: (options: {
    count: number
    type: 'file'
    extension?: string[]
    success?: (res: { tempFiles?: ChooseMessageFileTempFile[] }) => void
    fail?: (err: { errMsg?: string }) => void
  }) => void
}

function getMessageFileApi(): ChooseMessageFileApi | null {
  const g = globalThis as unknown as { wx?: ChooseMessageFileApi }
  if (g.wx && typeof g.wx.chooseMessageFile === 'function') return g.wx
  if (typeof uni !== 'undefined') {
    const u = uni as unknown as ChooseMessageFileApi
    if (typeof u.chooseMessageFile === 'function') return u
  }
  return null
}

/**
 * Picks PDF documents from WeChat chat history (replacement for Android/iOS UTS document picker).
 */
export function pickMpPdfDocuments(options: PickMpPdfOptions): Promise<MpPickedPdfDocument[]> {
  const api = getMessageFileApi()
  if (!api || typeof api.chooseMessageFile !== 'function') {
    return Promise.reject(new Error('当前微信版本暂不支持从聊天选择 PDF 文件'))
  }
  return new Promise((resolve, reject) => {
    api.chooseMessageFile?.({
      count: options.count,
      type: 'file',
      extension: ['pdf'],
      success: (res) => {
        const files = (res.tempFiles ?? [])
          .filter((item) => typeof item.path === 'string' && item.path.length > 0)
          .map((item) => ({
            filePath: item.path as string,
            originalName: item.name?.trim() || 'document.pdf',
            contentType: 'application/pdf' as const,
            sizeBytes: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
          }))
        resolve(files)
      },
      fail: (err) => {
        const msg = err?.errMsg ?? ''
        if (/cancel/i.test(msg)) {
          resolve([])
          return
        }
        reject(new Error(msg || '选择文件失败'))
      },
    })
  })
}

export interface OpenMpDeliveryFileOptions {
  contentType?: string
  fileName?: string
}

export type OpenMpDeliveryOutcome = 'PREVIEWED_IMAGE' | 'OPENED_DOCUMENT' | 'FAILED'

function isImageContentType(contentType: string | undefined, fileName: string | undefined): boolean {
  if (contentType && /^image\//i.test(contentType)) return true
  if (fileName && /\.(png|jpe?g|webp|gif|bmp)$/i.test(fileName)) return true
  return false
}

/**
 * Previews or opens delivery files on MP-WEIXIN using native previewImage / downloadFile + openDocument.
 */
export function downloadAndOpenMpDeliveryFile(
  url: string,
  options: OpenMpDeliveryFileOptions = {},
): Promise<OpenMpDeliveryOutcome> {
  if (typeof uni === 'undefined') return Promise.resolve('FAILED')
  if (isImageContentType(options.contentType, options.fileName) && typeof uni.previewImage === 'function') {
    return new Promise((resolve) => {
      uni.previewImage({
        urls: [url],
        success: () => resolve('PREVIEWED_IMAGE'),
        fail: () => resolve('FAILED'),
      })
    })
  }

  if (typeof uni.downloadFile !== 'function' || typeof uni.openDocument !== 'function') {
    return Promise.resolve('FAILED')
  }

  return new Promise((resolve) => {
    uni.downloadFile({
      url,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.tempFilePath) {
          uni.openDocument({
            filePath: res.tempFilePath,
            showMenu: true,
            success: () => resolve('OPENED_DOCUMENT'),
            fail: () => resolve('FAILED'),
          })
        } else {
          resolve('FAILED')
        }
      },
      fail: () => resolve('FAILED'),
    })
  })
}
