import { publicRequest } from '@/shared/http/public-api-request'
import { toImage } from './content-api'
import type { SubmissionVisibility, VideoSubmissionStatus } from './video-submission-api'

// contracts/openapi-knowledge-submission.yaml
export interface KnowledgeDraft {
  cityCode: string
  title: string
  coverUrl: string
  body: string
  imageUrls: string[]
  visibility?: SubmissionVisibility
}

interface SubmissionDto extends KnowledgeDraft {
  submissionId: string
  status: VideoSubmissionStatus
  authorName: string
  rejectReason: string | null
  articleId: string | null
  submittedAt: string
  reviewedAt: string | null
}

export type KnowledgeSubmission = ReturnType<typeof toSubmission>

function toSubmission(item: SubmissionDto) {
  return {
    submissionId: item.submissionId,
    title: item.title,
    status: item.status,
    cityCode: item.cityCode,
    articleId: item.articleId,
    // Public media is available only after approval. Never request a private cover anonymously.
    coverImage: item.status === 'APPROVED' ? toImage({ url: item.coverUrl, alt: item.title }) : null,
    rejectReason: item.rejectReason,
    submittedAt: item.submittedAt,
    visibility: (item.visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC') as SubmissionVisibility,
  }
}

const base = '/api/v1/content/knowledge-submissions'
const auth = (token: string) => ({ Authorization: 'Bearer ' + token })

export const knowledgeSubmissionApi = {
  async submit(draft: KnowledgeDraft, key: string, token: string) {
    const dto = await publicRequest<SubmissionDto>({
      method: 'POST', url: base, data: draft, headers: { ...auth(token), 'Idempotency-Key': key },
    })
    return toSubmission(dto)
  },

  async mine(page: number, size: number, token: string) {
    const dto = await publicRequest<{ items: SubmissionDto[]; hasMore: boolean }>({
      method: 'GET', url: base + '/mine?page=' + page + '&size=' + size, headers: auth(token),
    })
    return { items: dto.items.map(toSubmission), hasMore: dto.hasMore }
  },

  async setVisibility(id: string, visibility: SubmissionVisibility, token: string) {
    const dto = await publicRequest<SubmissionDto>({
      method: 'PUT',
      url: base + '/' + encodeURIComponent(id) + '/visibility',
      data: { visibility },
      headers: auth(token),
    })
    return toSubmission(dto)
  },

  async withdraw(id: string, token: string) {
    await publicRequest({ method: 'DELETE', url: base + '/' + encodeURIComponent(id), headers: auth(token) })
  },
}
