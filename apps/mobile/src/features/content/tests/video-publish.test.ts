import { describe, expect, it, vi } from 'vitest'

import {
  checkPickedVideo,
  checkPublishForm,
  describePublishFailure,
  orientationOf,
  SUBMISSION_STATUS_LABEL,
  submissionNote,
} from '../application/video-publish'
import { createVideoSubmissionApi } from '../data/video-submission-api'
import { contentAuthorHome } from '../navigation/content-routes'
import { hasPicture } from '../presentation/publish/video-frame'
import { normalizeInspectionReturnUrl } from '../../inspection/navigation/inspection-routes'
import discoverSource from '../presentation/discover/ContentDiscoverPage.vue?raw'
import pagesJson from '../../../pages.json?raw'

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

  it('treats user authors as having no page, and wires the pages and the 发布 button', () => {
    expect(contentAuthorHome({ kind: 'USER', organizationId: null, name: '王**' }, '370500')).toEqual({ kind: 'NONE' })
    expect(normalizeInspectionReturnUrl('/pages/content/publish')).toBe('/pages/content/publish')
    expect(normalizeInspectionReturnUrl('/pages/content/my-videos')).toBe('/pages/content/my-videos')
    expect(pagesJson).toContain('"path": "pages/content/publish"')
    expect(pagesJson).toContain('"path": "pages/content/my-videos"')
    expect(discoverSource).toContain('data-testid="discover-publish"')
  })
})
