import type { ContentImage, ContentVideoOrientation } from '../domain/content'
import { toImage } from './content-api'

// contracts/openapi-content.yaml 2.1.0: a signed-in user uploads an MP4 or MOV (and maybe a cover),
// submits it for review, follows it in 我的发布 and can delete it. Every call needs a login.

export type VideoSubmissionStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REMOVED'
export type SubmissionVisibility = 'PUBLIC' | 'PRIVATE'

export interface VideoSubmission {
  submissionId: string
  status: VideoSubmissionStatus
  reviewMode?: 'AUTO' | 'MANUAL'
  cityCode: string
  title: string
  caption: string | null
  coverImage: ContentImage | null
  durationSeconds: number
  orientation: ContentVideoOrientation
  rejectReason: string | null
  videoId: string | null
  submittedAt: string
  reviewedAt: string | null
  visibility?: SubmissionVisibility
}

export interface VideoSubmissionPage {
  total: number
  hasMore: boolean
  items: VideoSubmission[]
}

export interface VideoSubmissionDraft {
  cityCode: string
  title: string
  caption: string | null
  videoUrl: string
  coverUrl: string | null
  durationSeconds: number
  orientation: ContentVideoOrientation
  visibility?: SubmissionVisibility
}

type JsonRequest = <T>(input: {
  url: string
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  data?: unknown
  headers?: Record<string, string>
}) => Promise<T>

// uni.uploadFile: the file goes in the multipart "file" field.
export type OnAbort = (cancel: () => void) => void
type ProgressListener = (percent: number) => void
export type MediaUploader = (input: {
  url: string
  filePath: string
  headers: Record<string, string>
  onProgress?: ProgressListener
  onAbort?: OnAbort
}) => Promise<unknown>

interface SubmissionDto {
  submissionId: string
  status: VideoSubmissionStatus
  reviewMode?: VideoSubmission['reviewMode']
  cityCode: string
  title: string
  caption: string | null
  coverImage: { url: string; alt: string } | null
  durationSeconds: number
  orientation: ContentVideoOrientation
  rejectReason: string | null
  videoId: string | null
  submittedAt: string
  reviewedAt: string | null
  visibility?: SubmissionVisibility
}

const STATUSES: readonly VideoSubmissionStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'REMOVED']

export function toVideoSubmission(dto: SubmissionDto): VideoSubmission {
  return {
    submissionId: dto.submissionId,
    status: STATUSES.includes(dto.status) ? dto.status : 'PENDING',
    reviewMode: dto.reviewMode === 'AUTO' ? 'AUTO' : 'MANUAL',
    cityCode: dto.cityCode,
    title: dto.title?.trim() || '视频',
    caption: dto.caption?.trim() || null,
    coverImage: toImage(dto.coverImage),
    durationSeconds: Math.max(0, Math.floor(dto.durationSeconds || 0)),
    orientation: dto.orientation === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
    rejectReason: dto.rejectReason?.trim() || null,
    videoId: dto.videoId || null,
    submittedAt: dto.submittedAt,
    reviewedAt: dto.reviewedAt || null,
    visibility: dto.visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC',
  }
}

export interface VideoPreparation {
  jobId: string
  status: 'PROCESSING' | 'READY' | 'FAILED' | 'CANCELLED'
  errorCode: string | null
  durationSeconds: number | null
  orientation: ContentVideoOrientation | null
  hasCover: boolean
  videoUrl: string | null
  coverUrl: string | null
}

export type ReadyVideo = VideoPreparation & {
  status: 'READY'
  durationSeconds: number
  orientation: ContentVideoOrientation
}

type Asset = 'preview.mp4' | 'cover.jpg'
export type PreviewDownloader = (url: string, token: string, onAbort: OnAbort) => Promise<string>

export function isReadyVideo(value: VideoPreparation): value is ReadyVideo {
  return value.status === 'READY' && Number.isInteger(value.durationSeconds)
    && (value.durationSeconds ?? 0) >= 3 && (value.durationSeconds ?? 0) <= 300
    && (value.orientation === 'PORTRAIT' || value.orientation === 'LANDSCAPE')
}

export interface VideoSubmissionApi {
  prepare(path: string, token: string, onProgress?: ProgressListener, onAbort?: OnAbort): Promise<string>
  preparation(jobId: string, token: string): Promise<VideoPreparation>
  preview(jobId: string, asset: Asset, token: string, onAbort: OnAbort): Promise<string>
  savePreparation(jobId: string, token: string, includeCover?: boolean): Promise<ReadyVideo & { videoUrl: string }>
  cancelPreparation(jobId: string, token: string): Promise<void>
  upload(filePath: string, accessToken: string, onProgress?: ProgressListener): Promise<string>
  submit(draft: VideoSubmissionDraft, idempotencyKey: string, accessToken: string): Promise<VideoSubmission>
  mine(page: number, size: number, accessToken: string): Promise<VideoSubmissionPage>
  setVisibility(submissionId: string, visibility: SubmissionVisibility, accessToken: string): Promise<VideoSubmission>
  withdraw(submissionId: string, accessToken: string): Promise<void>
}

export function createVideoSubmissionApi(
  request: JsonRequest, uploader: MediaUploader, download?: PreviewDownloader,
): VideoSubmissionApi {
  const uploads = '/api/v1/content/video-uploads'
  const job = (id: string) => uploads + '/' + encodeURIComponent(id)
  const auth = (accessToken: string) => ({ Authorization: `Bearer ${accessToken}` })
  return {
    async prepare(filePath, token, onProgress, onAbort) {
      const result = await uploader({
        url: uploads + '?prepare=true', filePath, headers: auth(token), onProgress, onAbort,
      }) as { jobId?: unknown }
      if (typeof result?.jobId !== 'string' || !result.jobId) throw new Error('视频处理任务创建失败')
      return result.jobId
    },
    preparation(id, token) {
      return request<VideoPreparation>({ method: 'GET', url: job(id), headers: auth(token) })
    },
    async preview(id, asset, token, onAbort) {
      if (!download) throw new Error('无法预览视频')
      return download(job(id) + '/' + asset, token, onAbort)
    },
    async savePreparation(id, token, includeCover = true) {
      const url = job(id) + (includeCover ? '/save' : '/save?includeCover=false')
      const result = await request<VideoPreparation>({ method: 'POST', url, headers: auth(token) })
      if (!isReadyVideo(result) || !result.videoUrl) throw new Error('视频尚未处理完成')
      return { ...result, videoUrl: result.videoUrl }
    },
    async cancelPreparation(id, token) {
      await request({ method: 'DELETE', url: job(id), headers: auth(token) })
    },
    async upload(filePath, accessToken, onProgress) {
      const dto = await uploader({
        url: uploads, filePath, headers: auth(accessToken), onProgress,
      }) as { url?: unknown }
      if (typeof dto?.url !== 'string' || !dto.url) throw new Error('上传结果无法识别')
      return dto.url
    },

    async submit(draft, idempotencyKey, accessToken) {
      return toVideoSubmission(await request<SubmissionDto>({
        method: 'POST',
        url: '/api/v1/content/video-submissions',
        data: draft,
        headers: { ...auth(accessToken), 'Idempotency-Key': idempotencyKey },
      }))
    },

    async mine(page, size, accessToken) {
      const dto = await request<{ total?: number; hasMore?: boolean; items?: SubmissionDto[] }>({
        method: 'GET',
        url: `/api/v1/content/video-submissions/mine?page=${page}&size=${size}`,
        headers: auth(accessToken),
      })
      return {
        total: typeof dto.total === 'number' ? dto.total : 0,
        hasMore: dto.hasMore === true,
        items: (dto.items ?? []).map(toVideoSubmission),
      }
    },

    async setVisibility(submissionId, visibility, accessToken) {
      return toVideoSubmission(await request<SubmissionDto>({
        method: 'PUT',
        url: `/api/v1/content/video-submissions/${encodeURIComponent(submissionId)}/visibility`,
        data: { visibility },
        headers: auth(accessToken),
      }))
    },

    async withdraw(submissionId, accessToken) {
      await request({
        method: 'DELETE',
        url: `/api/v1/content/video-submissions/${encodeURIComponent(submissionId)}`,
        headers: auth(accessToken),
      })
    },
  }
}
