import { prepareUploadPhoto, type PhotoUsage } from './upload-photo'

export interface PickedImageFile {
  path: string
  size: number
  type?: string
}

export interface ChooseMpImagesOptions {
  count: number
  /** Public photos are optimized by default. Keep private evidence or deferred avatar saves intact. */
  photoUsage?: PhotoUsage | 'original'
  sourceType?: Array<'album' | 'camera'>
}

export interface PickedVideoFile {
  path: string
  size: number
  duration: number
  width: number
  height: number
  thumbTempFilePath?: string
}

export interface ChooseMpVideoOptions {
  maxDuration?: number
  sourceType?: Array<'album' | 'camera'>
}

export const MP_CHOOSE_MEDIA_MIN_DURATION = 3
export const MP_CHOOSE_MEDIA_MAX_DURATION = 60
export const MP_MEDIA_PERMISSION_DENIED = 'MP_MEDIA_PERMISSION_DENIED'
export const MP_MEDIA_PRIVACY_DENIED = 'MP_MEDIA_PRIVACY_DENIED'
export const MP_MEDIA_PRIVACY_UNDECLARED = 'MP_MEDIA_PRIVACY_UNDECLARED'

/**
 * WeChat's `wx.chooseMedia` / `wx.chooseVideo` only accept camera recording durations in [3, 60]s.
 * Long videos chosen from the album are not limited by `maxDuration` and should be validated after picking.
 */
export function clampMpRecordDuration(seconds?: number): number | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return undefined
  return Math.max(MP_CHOOSE_MEDIA_MIN_DURATION, Math.min(MP_CHOOSE_MEDIA_MAX_DURATION, Math.round(seconds)))
}

export type MpMediaErrorCode =
  | typeof MP_MEDIA_PERMISSION_DENIED
  | typeof MP_MEDIA_PRIVACY_DENIED
  | typeof MP_MEDIA_PRIVACY_UNDECLARED
  | 'MP_MEDIA_FAILED'

export class MpMediaError extends Error {
  readonly code: MpMediaErrorCode
  readonly rawErrMsg: string

  constructor(code: MpMediaErrorCode, message: string, rawErrMsg: string) {
    super(message)
    this.name = 'MpMediaError'
    this.code = code
    this.rawErrMsg = rawErrMsg
  }
}

export type MpMediaApiError = { errMsg?: string; errno?: number }

export function classifyMpMediaError(err: MpMediaApiError | undefined, fallbackMessage: string): MpMediaError {
  if (typeof console !== 'undefined') {
    console.warn('[media] choose failed', err)
  }
  const errMsg = typeof err?.errMsg === 'string' ? err.errMsg : ''
  if (err?.errno === 112 || /not declared|scope is not declared/i.test(errMsg)) {
    return new MpMediaError(MP_MEDIA_PRIVACY_UNDECLARED, '当前暂不支持选择媒体，请稍后再试', errMsg)
  }
  if (err?.errno === 104 || /privacy/i.test(errMsg)) {
    return new MpMediaError(MP_MEDIA_PRIVACY_DENIED, '请在隐私提示中同意后再试', errMsg)
  }
  if (/auth deny|auth denied|user deny|permission|authorize/i.test(errMsg)) {
    return new MpMediaError(MP_MEDIA_PERMISSION_DENIED, '未开启相册或相机权限', errMsg)
  }
  return new MpMediaError('MP_MEDIA_FAILED', errMsg || fallbackMessage, errMsg)
}

export function formatMpMediaErrorMessage(err: unknown, mediaLabel: string): string {
  if (err instanceof MpMediaError) {
    if (err.code === MP_MEDIA_PRIVACY_UNDECLARED) {
      return `当前暂不支持选择${mediaLabel}，请稍后再试`
    }
    if (err.code === MP_MEDIA_PRIVACY_DENIED) {
      return `请在隐私提示中允许后再选择${mediaLabel}`
    }
    if (err.code === MP_MEDIA_PERMISSION_DENIED) {
      return `未开启相册或相机权限，请在设置中开启后再选择${mediaLabel}`
    }
  }
  return `无法读取${mediaLabel}，请检查相册权限或更换${mediaLabel}`
}

type UniChooseMediaTempFile = {
  tempFilePath?: string
  size?: number
  duration?: number
  width?: number
  height?: number
  thumbTempFilePath?: string
}

type UniChooseMediaApi = {
  chooseMedia?: (options: {
    count: number
    mediaType: Array<'image' | 'video'>
    sourceType?: Array<'album' | 'camera'>
    sizeType?: Array<'original' | 'compressed'>
    maxDuration?: number
    success?: (res: { tempFiles?: UniChooseMediaTempFile[] }) => void
    fail?: (err: MpMediaApiError) => void
  }) => void
  chooseImage?: (options: {
    count: number
    sourceType?: Array<'album' | 'camera'>
    sizeType?: Array<'original' | 'compressed'>
    success?: (res: {
      tempFilePaths?: string | string[]
      tempFiles?: { path?: string; size?: number; type?: string } | Array<{ path?: string; size?: number; type?: string }>
    }) => void
    fail?: (err: MpMediaApiError) => void
  }) => void
  chooseVideo?: (options: {
    sourceType?: Array<'album' | 'camera'>
    maxDuration?: number
    success?: (res: {
      tempFilePath?: string
      size?: number
      duration?: number
      width?: number
      height?: number
      thumbTempFilePath?: string
    }) => void
    fail?: (err: MpMediaApiError) => void
  }) => void
}

function getMediaApi(): UniChooseMediaApi | null {
  return typeof uni !== 'undefined' ? (uni as unknown as UniChooseMediaApi) : null
}

function isCancelError(err: { errMsg?: string } | undefined): boolean {
  return /cancel/i.test(err?.errMsg ?? '')
}

/**
 * Picks images via WeChat's recommended uni.chooseMedia on MP-WEIXIN, falling back to uni.chooseImage elsewhere.
 */
export function chooseMpImages(options: ChooseMpImagesOptions): Promise<PickedImageFile[]> {
  const { photoUsage = 'article' } = options
  const picked = pickImages(options)
  if (photoUsage === 'original') return picked
  return picked.then(async files => {
    // Process one photo at a time so multi-select does not decode a whole album at once.
    const result: PickedImageFile[] = []
    for (const file of files) result.push(await prepareUploadPhoto(file, photoUsage))
    return result
  })
}

function pickImages(options: ChooseMpImagesOptions): Promise<PickedImageFile[]> {
  const api = getMediaApi()
  if (!api) return Promise.reject(new Error('当前环境不支持选择图片'))
  const sourceType = options.sourceType ?? ['album', 'camera']

  if (typeof api.chooseMedia === 'function') {
    return new Promise((resolve, reject) => {
      api.chooseMedia?.({
        count: options.count,
        mediaType: ['image'],
        sourceType,
        sizeType: ['compressed', 'original'],
        success: (res) => {
          const files = (res.tempFiles ?? [])
            .filter((item) => typeof item.tempFilePath === 'string' && item.tempFilePath.length > 0)
            .map((item) => ({
              path: item.tempFilePath as string,
              size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
            }))
          resolve(files)
        },
        fail: (err) => {
          if (isCancelError(err)) {
            resolve([])
            return
          }
          reject(classifyMpMediaError(err, '选择图片失败'))
        },
      })
    })
  }

  if (typeof api.chooseImage !== 'function') {
    return Promise.reject(new Error('当前环境不支持选择图片'))
  }

  return new Promise((resolve, reject) => {
    api.chooseImage?.({
      count: options.count,
      sourceType,
      sizeType: ['compressed', 'original'],
      success: (res) => {
        const tempFiles = Array.isArray(res.tempFiles)
          ? res.tempFiles
          : res.tempFiles
            ? [res.tempFiles]
            : []
        const paths = Array.isArray(res.tempFilePaths)
          ? res.tempFilePaths
          : typeof res.tempFilePaths === 'string'
            ? [res.tempFilePaths]
            : []
        if (tempFiles.length > 0 && tempFiles.some((f) => typeof f.path === 'string' && f.path.length > 0)) {
          resolve(
            tempFiles
              .filter((item) => typeof item.path === 'string' && item.path.length > 0)
              .map((item) => ({
                path: item.path as string,
                size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
                ...(item.type ? { type: item.type } : {}),
              })),
          )
          return
        }
        resolve(
          paths.filter(Boolean).map((p, index) => {
            const meta = tempFiles[index]
            return {
              path: p,
              size: typeof meta?.size === 'number' && Number.isFinite(meta.size) ? meta.size : 0,
              ...(meta?.type ? { type: meta.type } : {}),
            }
          }),
        )
      },
      fail: (err) => {
        if (isCancelError(err)) {
          resolve([])
          return
        }
        reject(classifyMpMediaError(err, '选择图片失败'))
      },
    })
  })
}

/**
 * Picks a single video via uni.chooseMedia on MP-WEIXIN, falling back to uni.chooseVideo elsewhere.
 */
export function chooseMpVideo(options: ChooseMpVideoOptions = {}): Promise<PickedVideoFile | null> {
  const api = getMediaApi()
  if (!api) return Promise.reject(new Error('当前环境不支持选择视频'))
  const sourceType = options.sourceType ?? ['album', 'camera']
  const maxDuration = clampMpRecordDuration(options.maxDuration)

  if (typeof api.chooseMedia === 'function') {
    return new Promise((resolve, reject) => {
      api.chooseMedia?.({
        count: 1,
        mediaType: ['video'],
        sourceType,
        ...(maxDuration !== undefined ? { maxDuration } : {}),
        success: (res) => {
          const item = res.tempFiles?.[0]
          if (!item || typeof item.tempFilePath !== 'string' || !item.tempFilePath) {
            resolve(null)
            return
          }
          resolve({
            path: item.tempFilePath,
            size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
            duration: typeof item.duration === 'number' && Number.isFinite(item.duration) ? item.duration : 0,
            width: typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 0,
            height: typeof item.height === 'number' && Number.isFinite(item.height) ? item.height : 0,
            ...(item.thumbTempFilePath ? { thumbTempFilePath: item.thumbTempFilePath } : {}),
          })
        },
        fail: (err) => {
          if (isCancelError(err)) {
            resolve(null)
            return
          }
          reject(classifyMpMediaError(err, '选择视频失败'))
        },
      })
    })
  }

  if (typeof api.chooseVideo !== 'function') {
    return Promise.reject(new Error('当前环境不支持选择视频'))
  }

  return new Promise((resolve, reject) => {
    api.chooseVideo?.({
      sourceType,
      ...(maxDuration !== undefined ? { maxDuration } : {}),
      success: (res) => {
        if (!res.tempFilePath) {
          resolve(null)
          return
        }
        resolve({
          path: res.tempFilePath,
          size: typeof res.size === 'number' && Number.isFinite(res.size) ? res.size : 0,
          duration: typeof res.duration === 'number' && Number.isFinite(res.duration) ? res.duration : 0,
          width: typeof res.width === 'number' && Number.isFinite(res.width) ? res.width : 0,
          height: typeof res.height === 'number' && Number.isFinite(res.height) ? res.height : 0,
          ...(res.thumbTempFilePath ? { thumbTempFilePath: res.thumbTempFilePath } : {}),
        })
      },
      fail: (err) => {
        if (isCancelError(err)) {
          resolve(null)
          return
        }
        reject(classifyMpMediaError(err, '选择视频失败'))
      },
    })
  })
}
