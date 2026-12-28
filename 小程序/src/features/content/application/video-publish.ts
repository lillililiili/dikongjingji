// 用户发布视频，先审后发（contracts/openapi-content.yaml 1.7.0）：发布页的校验、状态文字和失败提示。只有规则，不碰 uni。

import type { ContentVideoOrientation } from '../domain/content'
import type { VideoSubmission, VideoSubmissionStatus } from '../data/video-submission-api'

export const PUBLISH_TITLE_MAX = 40
export const PUBLISH_CAPTION_MAX = 200
export const PUBLISH_MIN_SECONDS = 3
export const PUBLISH_MAX_SECONDS = 300
export const PUBLISH_MAX_VIDEO_BYTES = 300 * 1024 * 1024
export const PUBLISH_MAX_COVER_BYTES = 5 * 1024 * 1024

export type ContentVisibility = 'PUBLIC' | 'PRIVATE'

export interface VisibilityOption {
  value: ContentVisibility
  label: string
  description: string
}

export const CONTENT_VISIBILITY_OPTIONS: readonly VisibilityOption[] = [
  { value: 'PUBLIC', label: '同城公开', description: '审核通过后在所选城市发现页公开展示' },
  { value: 'PRIVATE', label: '仅自己可见', description: '审核通过后仅在“我的发布”中自己可见' },
]

export function visibilityLabel(visibility: ContentVisibility | undefined): string {
  return visibility === 'PRIVATE' ? '仅自己可见' : '同城公开'
}

/** 选好的视频（uni.chooseVideo 给的）。 */
export interface PickedVideo {
  filePath: string
  durationSeconds: number
  sizeBytes: number
  width: number
  height: number
}

export interface PublishForm {
  video: PickedVideo | null
  title: string
  caption: string
}

const chars = (text: string): number => Array.from(text).length

/** 选的视频能不能用；不能用时给一句提示。 */
export function checkPickedVideo(video: PickedVideo, allowUnknownDuration = false): string | null {
  // H5 的 blob 地址和 Android 的相册 URI 可能没有扩展名，上传时由后端核对文件头。
  if (!/\.(?:mp4|mov)(?:[?#].*)?$/i.test(video.filePath) && !/^(blob:|content:\/\/)/i.test(video.filePath)) {
    return '请选择 MP4 或 MOV 格式的视频'
  }
  if (video.sizeBytes > PUBLISH_MAX_VIDEO_BYTES) return '视频不能超过 300 MB，请压缩或剪短后重试'
  // 相册或浏览器无法解码时，先交给服务端探测。提交前仍检查真实时长。
  if (allowUnknownDuration && (!Number.isFinite(video.durationSeconds) || video.durationSeconds === 0)) return null
  if (!Number.isFinite(video.durationSeconds) || video.durationSeconds <= 0) return '无法读取视频时长，请换一个视频'
  if (video.durationSeconds < PUBLISH_MIN_SECONDS) return '视频太短了，至少 3 秒'
  if (video.durationSeconds > PUBLISH_MAX_SECONDS) return '视频太长了，不能超过 5 分钟'
  return null
}

/** 提交前还差什么；都齐了是 null。 */
export function checkPublishForm(form: PublishForm): string | null {
  if (!form.video) return '先选一个视频'
  const title = form.title.trim()
  if (!title) return '写个标题'
  if (chars(title) > PUBLISH_TITLE_MAX) return `标题不能超过 ${PUBLISH_TITLE_MAX} 个字`
  if (chars(form.caption.trim()) > PUBLISH_CAPTION_MAX) return `简介不能超过 ${PUBLISH_CAPTION_MAX} 个字`
  return checkPickedVideo(form.video)
}

/** 宽比高大是横屏，其余（含不知道宽高的）按竖屏。 */
export function orientationOf(width: number, height: number): ContentVideoOrientation {
  return width > 0 && height > 0 && width > height ? 'LANDSCAPE' : 'PORTRAIT'
}

export function wholeSeconds(seconds: number): number {
  return Math.max(0, Math.round(seconds || 0))
}

export const SUBMISSION_STATUS_LABEL: Record<VideoSubmissionStatus, string> = {
  PENDING: '审核中',
  APPROVED: '已发布',
  REJECTED: '未通过',
  REMOVED: '已下线',
}

export const SUBMISSION_STATUS_TONE: Record<VideoSubmissionStatus, 'waiting' | 'ok' | 'bad' | 'muted'> = {
  PENDING: 'waiting',
  APPROVED: 'ok',
  REJECTED: 'bad',
  REMOVED: 'muted',
}

export function videoSubmissionLabel(item: Pick<VideoSubmission, 'status' | 'reviewMode'>): string {
  if (item.status !== 'PENDING') return SUBMISSION_STATUS_LABEL[item.status]
  return item.reviewMode === 'AUTO' ? '自动审核中' : '人工复核中'
}

/** 知识沿用原有审核提示。 */
export function submissionNote(
  status: VideoSubmissionStatus,
  rejectReason: string | null,
  mode?: VideoSubmission['reviewMode'],
  visibility: ContentVisibility = 'PUBLIC',
): string {
  switch (status) {
    case 'PENDING':
      if (visibility === 'PRIVATE') return '审核通过后仅自己可见'
      if (mode === 'AUTO') return '通过后自动发布，无需等待'
      if (mode === 'MANUAL') return '复核通过后自动发布，无需重投'
      return '审核通过后在同城展示'
    case 'APPROVED':
      if (visibility === 'PRIVATE') return '已设为仅自己可见，不会在发现页公开'
      return mode === 'AUTO' ? '已自动发布到同城发现页' : '已在发布城市的发现页展示'
    case 'REJECTED': return rejectReason ? `原因：${rejectReason}` : '没有通过审核'
    case 'REMOVED': return '平台已下线这条视频'
  }
}

/** 提交、上传失败时给人看的话（按服务端的错误码）。 */
export function describePublishFailure(error: unknown): string {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : null
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : null
  if (status === 413) return '文件过大，视频最多 300 MB，封面最多 5 MB'
  if (status === 504 || status === 408 || code === 'UPLOAD_TIMEOUT') return '上传超时，请检查网络后重试'
  switch (code) {
    case 'VIDEO_INVALID': return '无法读取视频，请更换视频'
    case 'VIDEO_DURATION': return '请选择 3 秒到 5 分钟的视频'
    case 'VIDEO_BUSY': return '视频处理繁忙，请稍后重试'
    case 'VIDEO_NOT_READY': return '视频还在处理中，请稍后重试'
    case 'VIDEO_TIMEOUT': return '视频处理超时，请重试'
    case 'VIDEO_UNAVAILABLE': return '视频处理暂不可用，请稍后重试'
    case 'CONTENT_SUBMISSION_BLOCKED': return '标题或简介里有不允许发布的内容，改一下再发'
    case 'CONTENT_SUBMISSION_TOO_MANY': return '你有 5 条视频在等审核，等审核完再发'
    case 'OPS_MEDIA_TOO_LARGE': return '视频最多 300 MB，封面最多 5 MB'
    case 'OPS_MEDIA_TYPE_UNSUPPORTED': return '视频请选择 MP4 或 MOV，封面请选择 JPG、PNG 或 WebP'
    case 'OPS_MEDIA_STORE_UNAVAILABLE': return '视频存储暂时不可用，请稍后再试'
    case 'NETWORK_ERROR': return '网络连接失败，请稍后再试'
  }
  if (status === 404) return '临时视频已过期，请重新处理'
  if (status === 401) return '登录已失效，请重新登录'
  return '没有发出去，请稍后再试'
}
