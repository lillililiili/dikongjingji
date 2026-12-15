import { getActivePinia } from 'pinia'

import { useSessionStore } from '@/core/auth/session'
import type { ApiClient } from '@/core/http/api-client'

// 契约 contracts/openapi-ops-media.yaml 1.1.0 & openapi-provider-supply.yaml 1.0.0：运营端与商家工作台素材上传与预览。

export type OpsMediaKind = 'IMAGE' | 'VIDEO'

export interface OpsMedia {
  url: string
  fileName: string
  kind: OpsMediaKind
  contentType: string
  sizeBytes: number
}

export interface ProbedVideoMeta {
  /** 浏览器读取到的视频原始时长（秒，正有限数）。 */
  duration: number
  /** 视频像素宽（未知时为 0）。 */
  width: number
  /** 视频像素高（未知时为 0）。 */
  height: number
}

export const MEDIA_LIMITS = {
  imageBytes: 5 * 1024 * 1024,
  videoBytes: 50 * 1024 * 1024,
  imageTypes: ['image/jpeg', 'image/png', 'image/webp'],
  videoTypes: ['video/mp4'],
} as const

/** 上传前先在页面上挡一次（后端按文件头再判断一次）：返回问题说明，没问题返回 null。 */
export function mediaProblem(file: { type: string, size: number }, kind: OpsMediaKind): string | null {
  const types: readonly string[] = kind === 'IMAGE' ? MEDIA_LIMITS.imageTypes : MEDIA_LIMITS.videoTypes
  if (!types.includes(file.type)) return kind === 'IMAGE' ? '只能上传 JPEG、PNG、WebP 图片' : '只能上传 MP4 视频'
  const max = kind === 'IMAGE' ? MEDIA_LIMITS.imageBytes : MEDIA_LIMITS.videoBytes
  if (file.size <= 0) return '文件是空的'
  if (file.size > max) return kind === 'IMAGE' ? '图片不能超过 5 MB' : '视频不能超过 50 MB'
  return null
}

/** 本平台上传的素材地址末尾是 /ops-media/<uuid>.<扩展名>：按这个文件名带登录预览（开发环境的地址打不开）。 */
const UPLOADED = /\/ops-media\/([0-9a-f-]{36}\.(?:jpg|png|webp|mp4|mov))$/

export function uploadedFileName(url: string): string | null {
  return UPLOADED.exec(url.trim())?.[1] ?? null
}

const DEVELOPMENT_MEDIA = /^\/api\/v1\/dev-media\/(?:images\/(?:home|preview|inspection)\/[a-z0-9-]+\.(?:jpg|png|webp)|videos\/preview\/[a-z0-9-]+\.mp4)$/

/** 运营可以保留当前字段从后端读到的开发素材。 */
export function isRetainedMediaUrl(value: string, existing?: string | null): boolean {
  return isHttpsUrl(value) || (value === existing && DEVELOPMENT_MEDIA.test(value))
}

export function isHttpsUrl(value: string): boolean {
  const text = value.trim()
  if (text.length === 0 || text.length > 500 || /\s/.test(text)) return false
  try {
    const url = new URL(text)
    return url.protocol === 'https:' && url.hostname !== '' && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

export const OPS_MEDIA_BASE = '/api/v1/ops/media'
export const PROVIDER_MEDIA_BASE = '/api/v1/provider/media'

export function defaultMediaBase(): string {
  if (!getActivePinia()) return OPS_MEDIA_BASE
  const roles = useSessionStore().roles
  if (roles.includes('PROVIDER_OPERATOR') && !roles.includes('PLATFORM_OPERATOR')) {
    return PROVIDER_MEDIA_BASE
  }
  return OPS_MEDIA_BASE
}

export function createMediaApi(http: ApiClient, base?: string) {
  const resolveBase = () => base ?? defaultMediaBase()
  return {
    upload(file: Blob, fileName: string): Promise<OpsMedia> {
      const form = new FormData()
      form.append('file', file, fileName)
      return http.request<OpsMedia>('POST', resolveBase(), { form })
    },
    preview(fileName: string): Promise<{ blob: Blob, fileName: string | null }> {
      return http.download(`${resolveBase()}/${encodeURIComponent(fileName)}`)
    },
  }
}

export type MediaApi = ReturnType<typeof createMediaApi>

/** 浏览器端读取本地视频文件或受控 https 视频地址的时长与宽高；读不到或超时静默返回 null，不阻断保存。 */
export function probeVideoMeta(
  source: Blob | string,
  options?: { timeoutMs?: number, createVideo?: () => HTMLVideoElement },
): Promise<ProbedVideoMeta | null> {
  if (typeof document === 'undefined' && !options?.createVideo) return Promise.resolve(null)
  let objectUrl: string | null = null
  let src = ''
  if (typeof source === 'string') {
    src = source.trim()
    if (!src) return Promise.resolve(null)
  } else {
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return Promise.resolve(null)
    objectUrl = URL.createObjectURL(source)
    src = objectUrl
  }
  return new Promise((resolve) => {
    const video = (options?.createVideo ?? (() => document.createElement('video')))()
    let settled = false
    const finish = (result: ProbedVideoMeta | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.onloadedmetadata = null
      video.onerror = null
      try {
        video.removeAttribute('src')
        video.load()
      } catch {
        // 测试桩或脱离文档的节点忽略清理异常
      }
      if (objectUrl && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(objectUrl)
      resolve(result)
    }
    const timer = setTimeout(() => finish(null), options?.timeoutMs ?? 8000)
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = () => {
      const duration = video.duration
      if (!Number.isFinite(duration) || duration <= 0) {
        finish(null)
        return
      }
      const width = Number.isFinite(video.videoWidth) && video.videoWidth > 0 ? video.videoWidth : 0
      const height = Number.isFinite(video.videoHeight) && video.videoHeight > 0 ? video.videoHeight : 0
      finish({ duration, width, height })
    }
    video.onerror = () => finish(null)
    video.src = src
  })
}
