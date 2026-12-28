import { describe, expect, it, vi } from 'vitest'

import {
  checkPickedVideo,
  checkPublishForm,
  describePublishFailure,
  orientationOf,
  SUBMISSION_STATUS_LABEL,
  submissionNote,
  videoSubmissionLabel,
} from '../application/video-publish'
import { VideoPreparationSession } from '../application/video-preparation'
import { createVideoSubmissionApi } from '../data/video-submission-api'
import { contentAuthorHome, videoAuthorHome } from '../navigation/content-routes'
import { hasPicture } from '../presentation/publish/video-frame'
import { normalizeInspectionReturnUrl } from '../../inspection/navigation/inspection-routes'
import discoverSource from '../presentation/discover/ContentDiscoverPage.vue?raw'
import pagesJson from '../../../pages.json?raw'
import { getAllPagePaths, getAllPages } from '@/shared/test-utils/pages-config'

const VIDEO = { filePath: '/tmp/clip.mp4', durationSeconds: 42, sizeBytes: 8 * 1024 * 1024, width: 720, height: 1280 }
const TOKEN = 'token-1'
const KEY = 'b6a1c2d3-1111-4222-8333-444455556666'

describe('用户发布视频（contract 1.7.0，先审后发）', () => {
  it('跳过黑场、接近全黑的片头和小角标，保留暗景主体', () => {
    const pixels = new Uint8ClampedArray(100 * 4)
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
    expect(hasPicture(pixels)).toBe(false)
    for (let i = 0; i < pixels.length; i += 4) pixels[i] = 16
    pixels.fill(255, 0, 4 * 5)
    expect(hasPicture(pixels)).toBe(false)
    for (let i = 0; i < 4 * 40; i += 4) pixels[i + 1] = 48
    expect(hasPicture(pixels)).toBe(true)
  })

  it('checks the picked video the way the server does', () => {
    expect(checkPickedVideo(VIDEO)).toBeNull()
    expect(checkPickedVideo({ ...VIDEO, filePath: 'blob:http://localhost/1' })).toBeNull()
    expect(checkPickedVideo({ ...VIDEO, filePath: '/tmp/clip.MOV' })).toBeNull()
    expect(checkPickedVideo({ ...VIDEO, filePath: '/tmp/clip.avi' })).toContain('MP4 或 MOV')
    expect(checkPickedVideo({ ...VIDEO, durationSeconds: Number.NaN })).toContain('时长')
    expect(checkPickedVideo({ ...VIDEO, durationSeconds: 0 }, true)).toBeNull()
    expect(checkPickedVideo({ ...VIDEO, durationSeconds: 0 })).toContain('时长')
    expect(checkPickedVideo({ ...VIDEO, durationSeconds: 0, sizeBytes: 301 * 1024 * 1024 }, true)).toContain('300 MB')
    expect(checkPickedVideo({ ...VIDEO, durationSeconds: 2.95 })).toContain('至少 3 秒')
    expect(checkPickedVideo({ ...VIDEO, durationSeconds: 300.05 })).toContain('5 分钟')
    expect(checkPickedVideo({ ...VIDEO, durationSeconds: 2 })).toBe('视频太短了，至少 3 秒')
    expect(checkPickedVideo({ ...VIDEO, durationSeconds: 301 })).toBe('视频太长了，不能超过 5 分钟')
    expect(checkPickedVideo({ ...VIDEO, sizeBytes: 300 * 1024 * 1024 })).toBeNull()
    expect(checkPickedVideo({ ...VIDEO, sizeBytes: 300 * 1024 * 1024 + 1 })).toContain('300 MB')
    expect(describePublishFailure({ status: 413 })).toContain('300 MB')
    expect(describePublishFailure({ code: 'UPLOAD_TIMEOUT' })).toContain('超时')
  })

  it('forwards upload progress while keeping the submission behind the upload response', async () => {
    const progress = vi.fn()
    const api = createVideoSubmissionApi(vi.fn(), async input => {
      input.onProgress?.(38)
      return { url: 'https://media.example.com/ops-media/a.mov' }
    })
    await api.upload('/tmp/clip.mov', TOKEN, progress)
    expect(progress).toHaveBeenCalledWith(38)
  })

  it('needs a video and a title, and keeps title and caption in their limits', () => {
    expect(checkPublishForm({ video: null, title: '标题', caption: '' })).toBe('先选一个视频')
    expect(checkPublishForm({ video: VIDEO, title: '  ', caption: '' })).toBe('写个标题')
    expect(checkPublishForm({ video: VIDEO, title: '字'.repeat(41), caption: '' })).toBe('标题不能超过 40 个字')
    expect(checkPublishForm({ video: VIDEO, title: '字'.repeat(40), caption: '字'.repeat(201) })).toBe('简介不能超过 200 个字')
    expect(checkPublishForm({ video: VIDEO, title: '我家的扫地机器人', caption: '' })).toBeNull()
  })

  it('works out the shape and explains the results and failures in plain words', () => {
    expect(orientationOf(1920, 1080)).toBe('LANDSCAPE')
    expect(orientationOf(720, 1280)).toBe('PORTRAIT')
    expect(orientationOf(0, 0)).toBe('PORTRAIT')
    expect(SUBMISSION_STATUS_LABEL).toEqual({ PENDING: '审核中', APPROVED: '已发布', REJECTED: '未通过', REMOVED: '已下线' })
    expect(submissionNote('REJECTED', '画面里有车牌')).toBe('原因：画面里有车牌')
    expect(describePublishFailure({ code: 'CONTENT_SUBMISSION_TOO_MANY', status: 429 })).toBe('你有 5 条视频在等审核，等审核完再发')
    expect(describePublishFailure({ code: 'CONTENT_SUBMISSION_BLOCKED', status: 422 })).toContain('不允许发布')
    expect(describePublishFailure({ code: null, status: 401 })).toBe('登录已失效，请重新登录')
    expect(describePublishFailure(new Error('boom'))).toBe('没有发出去，请稍后再试')
  })

  it('提交和我的发布区分自动审核、转人工及已发布，兼容没有审核方式的历史视频', async () => {
    const pending = { submissionId: 'v1', status: 'PENDING', reviewMode: 'AUTO' }
    const request = vi.fn().mockResolvedValueOnce(pending).mockResolvedValueOnce({ items: [
      { ...pending, status: 'APPROVED' },
      { ...pending, reviewMode: 'MANUAL' },
      { ...pending, reviewMode: undefined },
      { ...pending, reviewMode: 'MANUAL', status: 'REJECTED' },
    ] })
    const api = createVideoSubmissionApi(request, vi.fn())
    const submission = await api.submit({
      cityCode: '370100', title: '课堂片段', caption: null, videoUrl: 'clip.mp4', coverUrl: null,
      durationSeconds: 42, orientation: 'PORTRAIT',
    }, KEY, TOKEN)
    expect(videoSubmissionLabel(submission)).toBe('自动审核中')
    const { items } = await api.mine(1, 20, TOKEN)
    expect(items.map(videoSubmissionLabel)).toEqual(['已发布', '人工复核中', '人工复核中', '未通过'])
    expect(items[2]?.reviewMode).toBe('MANUAL')
    expect(submissionNote('APPROVED', null, 'AUTO')).toContain('已自动发布')
    expect(submissionNote('PENDING', null)).toBe('审核通过后在同城展示')
  })

  it('uploads, submits with the idempotency key, lists and deletes with the login', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({
        submissionId: 's1', status: 'PENDING', cityCode: '370500', title: ' 我家的扫地机器人 ', caption: '',
        coverImage: null, durationSeconds: 42, orientation: 'PORTRAIT', rejectReason: null, videoId: null,
        submittedAt: '2026-12-15T02:00:00Z', reviewedAt: null,
      })
      .mockResolvedValueOnce({ total: 0, hasMore: false, items: [] })
      .mockResolvedValueOnce(undefined)
    const uploader = vi.fn().mockResolvedValue({ url: 'https://media.example.com/ops-media/a.mp4', kind: 'VIDEO', sizeBytes: 1 })
    const api = createVideoSubmissionApi(request, uploader)

    expect(await api.upload('/tmp/clip.mp4', TOKEN)).toBe('https://media.example.com/ops-media/a.mp4')
    expect(uploader).toHaveBeenCalledWith({
      url: '/api/v1/content/video-uploads', filePath: '/tmp/clip.mp4', headers: { Authorization: `Bearer ${TOKEN}` },
    })

    const draft = {
      cityCode: '370500', title: '我家的扫地机器人', caption: null, videoUrl: 'https://media.example.com/ops-media/a.mp4',
      coverUrl: null, durationSeconds: 42, orientation: 'PORTRAIT' as const,
    }
    const submitted = await api.submit(draft, KEY, TOKEN)
    expect(submitted.title).toBe('我家的扫地机器人')
    expect(submitted.caption).toBeNull()
    expect(request).toHaveBeenNthCalledWith(1, {
      method: 'POST', url: '/api/v1/content/video-submissions', data: draft,
      headers: { Authorization: `Bearer ${TOKEN}`, 'Idempotency-Key': KEY },
    })

    await api.mine(2, 20, TOKEN)
    expect(request).toHaveBeenNthCalledWith(2, expect.objectContaining({ url: '/api/v1/content/video-submissions/mine?page=2&size=20' }))
    await api.withdraw('s1', TOKEN)
    expect(request).toHaveBeenNthCalledWith(3, expect.objectContaining({ method: 'DELETE', url: '/api/v1/content/video-submissions/s1' }))
  })

  it('opens the public author page by video and city, never by masked name or account', () => {
    const author = { kind: 'USER' as const, organizationId: null, name: '夏**' }
    expect(videoAuthorHome({ author, videoId: KEY }, '370100')).toEqual({
      kind: 'PAGE', url: `/pages/content/author?videoId=${KEY}&cityCode=370100`,
    })
    expect(contentAuthorHome(author, '370100')).toEqual({ kind: 'NONE' })
    expect(getAllPagePaths(JSON.parse(pagesJson))).toContain('pages/content/author')
    for (const kind of ['PROVIDER', 'MERCHANT', 'PLATFORM'] as const) {
      const other = { kind, organizationId: kind === 'PLATFORM' ? null : 'org1', name: '示例' }
      expect(videoAuthorHome({ author: other, videoId: KEY }, '370100')).toEqual(contentAuthorHome(other, '370100'))
    }
  })

  it('wires the pages and the 发布 button', () => {
    expect(normalizeInspectionReturnUrl('/pages/content/publish')).toBe('/pages/content/publish')
    expect(normalizeInspectionReturnUrl('/pages/content/my-videos')).toBe('/pages/content/my-videos')
    expect(getAllPagePaths(JSON.parse(pagesJson))).toContain('pages/content/publish')
    expect(getAllPagePaths(JSON.parse(pagesJson))).toContain('pages/content/my-videos')
    expect(discoverSource).toContain('data-testid="discover-publish"')
  })
})

describe('视频转码', () => {
  it('只上传一次，等待服务端完成后才保存，不将本地预览地址当作投稿地址', async () => {
    const ready = {
      jobId: 'job', status: 'READY', hasCover: true, durationSeconds: 14, orientation: 'PORTRAIT',
      videoUrl: null, coverUrl: null, errorCode: null,
    }
    const request = vi.fn().mockResolvedValueOnce({ ...ready, status: 'PROCESSING' })
      .mockResolvedValueOnce(ready).mockResolvedValueOnce({ ...ready, videoUrl: 'https://example.org/out.mp4' })
    const uploader = vi.fn().mockResolvedValue({ jobId: 'job', kind: 'VIDEO', url: null })
    const api = createVideoSubmissionApi(request, uploader)
    const id = await api.prepare('blob:video', TOKEN)
    expect(uploader.mock.calls[0][0].url).toBe('/api/v1/content/video-uploads?prepare=true')
    expect(await api.preparation(id, TOKEN)).toMatchObject({ status: 'PROCESSING' })
    expect(await api.preparation(id, TOKEN)).toMatchObject(ready)
    expect(await api.savePreparation(id, TOKEN)).toMatchObject({ videoUrl: 'https://example.org/out.mp4' })
    await api.cancelPreparation(id, TOKEN)
    expect(request.mock.calls.map(([input]) => input.method)).toEqual(['GET', 'GET', 'POST', 'DELETE'])
    expect(request.mock.calls.every(([input]) => input.headers.Authorization === 'Bearer ' + TOKEN)).toBe(true)
    expect(uploader).toHaveBeenCalledTimes(1)
  })

  it('给出可操作的提示，处理未完成或失败时不使用原片', async () => {
    expect(describePublishFailure({ code: 'VIDEO_DURATION' })).toContain('5 分钟')
    expect(describePublishFailure({ code: 'VIDEO_INVALID' })).toContain('更换')
    expect(describePublishFailure({ code: 'VIDEO_BUSY' })).toContain('稍后')
    const api = createVideoSubmissionApi(vi.fn().mockResolvedValue({ status: 'PROCESSING' }), vi.fn())
    await expect(api.savePreparation('job', TOKEN)).rejects.toThrow()
  })
})

describe('本次选片的临时预览', () => {
  const ready = {
    jobId: 'clip-a', status: 'READY', hasCover: true, durationSeconds: 14,
    orientation: 'PORTRAIT', videoUrl: null, coverUrl: null, errorCode: null,
  }
  it('换片会终止上传，即使上传响应晚到也会释放旧任务', async () => {
    const cancel = vi.fn()
    const request = vi.fn()
    const session = new VideoPreparationSession(createVideoSubmissionApi(request, async input => {
      input.onAbort?.(cancel)
      return { jobId: 'old' }
    }), TOKEN, 'blob:old')
    const pending = session.preview(vi.fn())
    session.dispose()
    await expect(pending).rejects.toThrow('已更换视频')
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'DELETE', url: '/api/v1/content/video-uploads/old',
    }))
  })
  it('断网恢复查询和再次发布都复用原任务，点击播放时才读取完整视频', async () => {
    const request = vi.fn().mockRejectedValueOnce({ code: 'NETWORK_ERROR' })
      .mockResolvedValueOnce(ready).mockResolvedValueOnce(ready)
      .mockResolvedValueOnce({
        ...ready, videoUrl: 'https://media.example.com/movie.mp4', coverUrl: 'https://media.example.com/cover.jpg',
      })
    const download = vi.fn().mockResolvedValueOnce('cover').mockResolvedValueOnce('clip')
    const upload = vi.fn().mockResolvedValue({ jobId: 'clip-a' })
    const session = new VideoPreparationSession(createVideoSubmissionApi(request, upload, download), TOKEN, 'blob:a')
    await expect(session.preview(vi.fn())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect((await session.preview(vi.fn())).poster).toBe('cover')
    expect(download).toHaveBeenCalledTimes(1)
    expect(await session.playback()).toBe('clip')
    expect(await session.playback()).toBe('clip')
    expect(download).toHaveBeenCalledTimes(2)
    expect(await session.save(vi.fn())).toEqual(await session.save(vi.fn()))
    expect(upload).toHaveBeenCalledTimes(1)
    expect(request.mock.calls.filter(([input]) => input.method === 'POST')).toHaveLength(1)
  })
  it('手选后恢复自动封面，补存封面仍然复用原任务', async () => {
    const videoUrl = 'https://media.example.com/movie.mp4'
    const coverUrl = 'https://media.example.com/cover.jpg'
    const request = vi.fn().mockResolvedValueOnce(ready).mockResolvedValueOnce({ ...ready, videoUrl })
      .mockResolvedValueOnce({ ...ready, videoUrl }).mockResolvedValueOnce({ ...ready, videoUrl, coverUrl })
    const upload = vi.fn().mockResolvedValue({ jobId: 'clip-a' })
    const session = new VideoPreparationSession(createVideoSubmissionApi(request, upload), TOKEN, 'blob:a')
    expect((await session.save(vi.fn(), false)).coverUrl).toBeNull()
    expect((await session.save(vi.fn(), true)).coverUrl).toBe(coverUrl)
    expect(upload).toHaveBeenCalledTimes(1)
    expect(request.mock.calls.filter(([input]) => input.method === 'POST').map(([input]) => input.url)).toEqual([
      '/api/v1/content/video-uploads/clip-a/save?includeCover=false', '/api/v1/content/video-uploads/clip-a/save',
    ])
  })

  it('服务端拒绝原片时不生成投稿，重试时申请新任务', async () => {
    const request = vi.fn().mockResolvedValueOnce({ status: 'FAILED', errorCode: 'VIDEO_INVALID' })
      .mockResolvedValueOnce({ status: 'CANCELLED' }).mockResolvedValueOnce({ ...ready, hasCover: false })
    const upload = vi.fn().mockResolvedValue({ jobId: 'clip-a' })
    const session = new VideoPreparationSession(createVideoSubmissionApi(request, upload), TOKEN, 'blob:a')
    await expect(session.save(vi.fn())).rejects.toMatchObject({ code: 'VIDEO_INVALID' })
    expect((await session.preview(vi.fn())).poster).toBe('')
    expect(upload).toHaveBeenCalledTimes(2)
    expect(request.mock.calls.map(([input]) => input.method)).toEqual(['GET', 'DELETE', 'GET'])
  })

  it('支持提交与切换可见范围（默认 PUBLIC，私有文案准确）', async () => {
    const request = vi.fn().mockResolvedValueOnce({
      submissionId: 'v1', status: 'APPROVED', cityCode: '370500', title: '测试', caption: null,
      coverImage: null, durationSeconds: 12, orientation: 'PORTRAIT', rejectReason: null,
      videoId: 'vid-1', submittedAt: '2026-12-28T00:00:00Z', reviewedAt: '2026-12-28T00:01:00Z',
      visibility: 'PRIVATE',
    })
    const api = createVideoSubmissionApi(request, vi.fn())
    const updated = await api.setVisibility('v1', 'PRIVATE', TOKEN)
    expect(updated.visibility).toBe('PRIVATE')
    expect(request).toHaveBeenCalledWith({
      method: 'PUT',
      url: '/api/v1/content/video-submissions/v1/visibility',
      data: { visibility: 'PRIVATE' },
      headers: { Authorization: `Bearer ${TOKEN}` },
    })
    expect(submissionNote('PENDING', null, 'MANUAL', 'PRIVATE')).toBe('审核通过后仅自己可见')
    expect(submissionNote('APPROVED', null, 'MANUAL', 'PRIVATE')).toBe('已设为仅自己可见，不会在发现页公开')
  })
})
