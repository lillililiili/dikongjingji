import { expect, it, vi } from 'vitest'

import { publicRequest } from '@/shared/http/public-api-request'
import { knowledgeSubmissionApi } from '../data/knowledge-submission-api'
import { toImage } from '../data/content-api'

vi.mock('@/shared/http/public-api-request', () => ({ publicRequest: vi.fn() }))
vi.mock('../data/video-submission-api-client', () => ({ uploader: vi.fn() }))
vi.mock('../data/content-api', () => ({ toImage: vi.fn() }))

it('keeps only the owner’s pending text and attribution without media links or authorization material', async () => {
  const preview = {
    title: '云台校准说明', body: '相机准备\n固定云台', cityCode: 'ALL', category: 'TECHNOLOGY',
    authorName: '投稿人', source: 'LICENSED', originalAuthor: '作者', aiGenerated: true,
  }
  const item = {
    ...preview, submissionId: 'private', articleId: null, status: 'PENDING', rejectReason: null,
    submittedAt: '2026-12-28T15:00:00Z', coverUrl: 'private-cover', imageUrls: ['private-image'],
    hasProof: true, proofId: 'private-proof', sourceUrl: 'private-link',
  }
  vi.mocked(publicRequest).mockResolvedValueOnce({
    items: [item, { ...item, source: 'ORIGINAL' }, { ...item, status: 'REMOVED', rejectReason: '授权到期' }], hasMore: false,
  })
  const { items } = await knowledgeSubmissionApi.mine(1, 20, 'test-account')
  expect(publicRequest).toHaveBeenCalledTimes(1)
  expect(publicRequest).toHaveBeenCalledWith({
    method: 'GET', url: '/api/v1/content/knowledge-submissions/mine?page=1&size=20',
    headers: { Authorization: 'Bearer test-account' },
  })
  expect(items[0]?.preview).toEqual(preview)
  expect(items[1]?.preview?.originalAuthor).toBeNull()
  expect(items[2]).toMatchObject({ preview: null, rejectReason: '授权到期' })
  expect(JSON.stringify(items)).not.toContain('private-')
  expect(toImage).not.toHaveBeenCalled()
})
