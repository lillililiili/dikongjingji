import { ApiRequestError, publicRequest, resolvePublicApiUrl } from '@/shared/http/public-api-request'
import { prepareUploadPhoto } from '@/shared/platform/upload-photo'

import { createVideoSubmissionApi, type MediaUploader, type PreviewDownloader } from './video-submission-api'

function parseError(raw: unknown, status: number): ApiRequestError {
  let payload: { message?: unknown; code?: unknown } | null = null
  try {
    payload = typeof raw === 'string' ? JSON.parse(raw) : raw as typeof payload
  } catch {
    payload = null
  }
  return new ApiRequestError(
    typeof payload?.message === 'string' ? payload.message : `上传失败（${status}）`,
    status,
    typeof payload?.code === 'string' ? payload.code : null,
  )
}

const uploader: MediaUploader = async (input) => {
  const url = await resolvePublicApiUrl(input.url)
  // Video preparation streams the original. Direct image uploads may bypass the photo picker.
  const filePath = input.url.endsWith('?prepare=true') ? input.filePath
    : (await prepareUploadPhoto({ path: input.filePath, size: 0 })).path
  return new Promise((resolve, reject) => {
    const task = uni.uploadFile({
      url,
      filePath,
      name: 'file',
      header: input.headers,
      timeout: 20 * 60 * 1000,
      success: (response) => {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          try {
            resolve(typeof response.data === 'string' ? JSON.parse(response.data) : response.data)
          } catch {
            reject(new ApiRequestError('上传结果无法识别', response.statusCode, null))
          }
          return
        }
        reject(parseError(response.data, response.statusCode))
      },
      fail: (failure) => {
        const timeout = /time(?:d\s*)?\s*out|超时/i.test(failure.errMsg)
        reject(new ApiRequestError(timeout ? '上传超时' : '网络连接失败', 0, timeout ? 'UPLOAD_TIMEOUT' : 'NETWORK_ERROR'))
      },
    })
    input.onAbort?.(() => task.abort())
    task.onProgressUpdate(({ progress }) => {
      if (Number.isFinite(progress)) input.onProgress?.(Math.max(0, Math.min(100, Math.floor(progress))))
    })
  })
}

// 预览只带本人令牌读取。原生播放器和 H5 均使用临时路径，令牌不进链接。
const download: PreviewDownloader = async (path, token, onAbort) => {
  const url = await resolvePublicApiUrl(path)
  return new Promise((resolve, reject) => {
    const task = uni.downloadFile({
      url,
      header: { Authorization: 'Bearer ' + token },
      timeout: 20 * 60 * 1000,
      success(response) {
        if (response.statusCode === 200 && response.tempFilePath) resolve(response.tempFilePath)
        else reject(new ApiRequestError('预览文件读取失败', response.statusCode, null))
      },
      fail: () => reject(new ApiRequestError('预览文件读取失败', 0, 'NETWORK_ERROR')),
    })
    onAbort(() => task.abort())
  })
}

export const videoSubmissionApi = createVideoSubmissionApi(publicRequest, uploader, download)
