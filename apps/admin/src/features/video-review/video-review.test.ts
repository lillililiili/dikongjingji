import { describe, expect, it } from 'vitest'

import { jsonBody, recordingClient } from '@/core/http/recording-client'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'
import { ADMIN_MODULES } from '@/modules'

import {
  createKnowledgeReviewApi,
  createVideoReviewApi,
  formatDuration,
  previewFileName,
  reasonProblem,
  reviewIsStale,
  VIDEO_REVIEW_STATUS_OPTIONS,
} from './video-review-api'
import pageSource from './VideoReviewPage.vue?raw'

const ID = 'a1000000-0000-4000-8000-000000000001'

describe('视频审核（openapi-ops-video-review.yaml 1.0.0）', () => {
  it('lists, approves, rejects with the reason and takes videos offline', async () => {
    const { http, requests } = recordingClient({ page: 1, size: 20, total: 0, hasMore: false, pendingCount: 0, items: [] })
    const api = createVideoReviewApi(http)

    await api.list({ status: '' }, 1, 20)
    await api.list({ status: 'PENDING' }, 2, 20)
    await api.approve(ID)
    await api.reject(ID, '  画面里有车牌  ')
    await api.remove(ID)

    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET /api/v1/ops/content/video-submissions?page=1&size=20',
      'GET /api/v1/ops/content/video-submissions?status=PENDING&page=2&size=20',
      `POST /api/v1/ops/content/video-submissions/${ID}/approve`,
      `POST /api/v1/ops/content/video-submissions/${ID}/reject`,
      `POST /api/v1/ops/content/video-submissions/${ID}/remove`,
    ])
    expect(jsonBody(requests[3])).toEqual({ reason: '画面里有车牌' })
  })

  it('keeps the knowledge queue and its actions separate from videos', async () => {
    const { http, requests } = recordingClient({ items: [] })
    const api = createKnowledgeReviewApi(http)
    await api.list({ status: 'PENDING' }, 1, 20)
    await api.approve(ID)
    await api.reject(ID, '  需要说明来源  ')
    await api.remove(ID)
    const path = '/api/v1/ops/content/knowledge-submissions'
    expect(requests.map(({ url }) => url)).toEqual([
      path + '?status=PENDING&page=1&size=20',
      path + '/' + ID + '/approve', path + '/' + ID + '/reject', path + '/' + ID + '/remove',
    ])
    expect(jsonBody(requests[2])).toEqual({ reason: '需要说明来源' })
    expect(reviewIsStale(new ApiRequestError(409, 'OPS_KNOWLEDGE_SUBMISSION_STATUS_CONFLICT', '', 't'))).toBe(true)
  })

  it('needs a reason within 200 characters and explains a stale review', () => {
    expect(reasonProblem('  ')).toBe('写一下退回原因，投稿人会看到')
    expect(reasonProblem('字'.repeat(201))).toBe('退回原因不能超过 200 个字')
    expect(reasonProblem('有广告')).toBeNull()
    const conflict = new ApiRequestError(409, 'OPS_VIDEO_SUBMISSION_STATUS_CONFLICT', '', 't')
    expect(reviewIsStale(conflict)).toBe(true)
    expect(errorMessage(conflict)).toBe('这条投稿刚被处理过，已刷新列表')
    expect(VIDEO_REVIEW_STATUS_OPTIONS.map((option) => option.label)).toEqual(['待审核', '已发布', '已退回', '已下线'])
  })

  it('previews uploaded media with the login and shows the duration as m:ss', () => {
    expect(previewFileName('https://media.example.com/ops-media/0b7c1c2e-1111-4a3b-9c1d-000000000001.mp4'))
      .toBe('0b7c1c2e-1111-4a3b-9c1d-000000000001.mp4')
    expect(previewFileName('https://media.example.com/ops-media/0b7c1c2e-1111-4a3b-9c1d-000000000001.mov'))
      .toBe('0b7c1c2e-1111-4a3b-9c1d-000000000001.mov')
    expect(previewFileName(null)).toBeNull()
    expect(formatDuration(42)).toBe('0:42')
    expect(formatDuration(300)).toBe('5:00')
  })

  it('sits under 发现内容 for platform operators, with approve, reject and remove only where they apply', () => {
    const module = ADMIN_MODULES.find((entry) => entry.key === 'video-review')
    expect(module?.menu).toEqual([expect.objectContaining({
      path: '/video-reviews', title: '内容审核', group: 'OPS_CONTENT', roles: ['PLATFORM_OPERATOR'],
    })])
    expect(pageSource).toContain("v-if=\"row(item).status === 'PENDING'\"")
    expect(pageSource).toContain("v-else-if=\"row(item).status === 'APPROVED'\"")
  })
})
