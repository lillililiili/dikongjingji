import { isReadyVideo, type ReadyVideo, type VideoSubmissionApi } from '../data/video-submission-api'

export type PreparationPhase = 'upload' | 'process' | 'cover' | 'save'
export type PreparationProgress = (phase: PreparationPhase, progress?: number) => void
type SavedVideo = ReadyVideo & { videoUrl: string }

// 每次选片独立持有临时任务。只恢复同一任务的查询和保存，避免网络重试重复上传原片。
export class VideoPreparationSession {
  private id = ''
  private cancelled = false
  private abort?: () => void
  private saved?: SavedVideo
  private readonly assets = new Map<string, string>()

  constructor(
    private readonly api: VideoSubmissionApi,
    private readonly token: string,
    private readonly path: string,
  ) {}

  private check() {
    if (this.cancelled) throw new Error('已更换视频')
  }

  private readonly onAbort = (abort: () => void) => {
    if (this.cancelled) abort()
    else this.abort = abort
  }

  private discard() {
    const id = this.id
    this.id = ''
    if (id) void this.api.cancelPreparation(id, this.token).catch(() => { /* 服务端会自动清理 */ })
  }

  dispose() {
    this.cancelled = true
    this.abort?.()
    this.discard()
    this.assets.forEach(releasePreview)
    this.assets.clear()
  }

  private async waitForVideo(update: PreparationProgress): Promise<ReadyVideo> {
    this.check()
    if (!this.id) {
      update('upload', 0)
      this.id = await this.api.prepare(this.path, this.token, p => {
        if (!this.cancelled) update('upload', p)
      }, this.onAbort)
      if (this.cancelled) this.discard()
      this.check()
    }
    update('process')
    const until = Date.now() + 15 * 60 * 1000
    let delay = 500
    while (Date.now() < until) {
      this.check()
      const result = await this.api.preparation(this.id, this.token)
      this.check()
      if (result.jobId === this.id && isReadyVideo(result)) return result
      if (result.status !== 'PROCESSING') {
        this.discard()
        throw Object.assign(new Error('视频处理失败'), { code: result.errorCode || 'VIDEO_UNAVAILABLE' })
      }
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, delay)
        this.abort = () => { clearTimeout(timer); resolve() }
      })
      delay = Math.min(3000, delay + 500)
    }
    this.discard()
    throw Object.assign(new Error('视频处理超时'), { code: 'VIDEO_TIMEOUT' })
  }

  private async asset(name: 'cover.jpg' | 'preview.mp4') {
    const old = this.assets.get(name)
    if (old) return old
    const path = await this.api.preview(this.id, name, this.token, this.onAbort)
    if (this.cancelled) releasePreview(path)
    this.check()
    this.assets.set(name, path)
    return path
  }

  async preview(update: PreparationProgress) {
    const video = await this.waitForVideo(update)
    update('cover')
    const poster = video.hasCover ? await this.asset('cover.jpg') : ''
    return { video, poster }
  }

  invalidatePlayback() {
    const file = this.assets.get('preview.mp4')
    if (file) releasePreview(file)
    this.assets.delete('preview.mp4')
  }

  async playback() {
    this.check()
    return this.asset('preview.mp4')
  }

  async save(update: PreparationProgress, includeCover = true) {
    if (this.saved && (!includeCover || !this.saved.hasCover || this.saved.coverUrl)) return this.saved
    await this.waitForVideo(update)
    this.check()
    update('save')
    this.saved = await this.api.savePreparation(this.id, this.token, includeCover)
    this.check()
    return this.saved
  }
}

function releasePreview(path: string) {
  // #ifdef H5
  if (path.startsWith('blob:')) URL.revokeObjectURL(path)
  // #endif
  // #ifdef APP-PLUS
  plus.io.resolveLocalFileSystemURL(path, file => file.remove())
  // #endif
}
